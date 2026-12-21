import { useEffect, useState } from 'react';
import {
  fetchActionRequiredData,
  parseAction,
} from '@rabby-wallet/rabby-action';
import type {
  ActionRequireData,
  ParsedTextActionData,
  ParsedTransactionActionData,
  ParsedTypedDataActionData,
} from '@rabby-wallet/rabby-action';
import type {
  BalanceChange,
  ParseCommonResponse,
  TypeDataActionItem,
} from '@rabby-wallet/rabby-api/dist/types';
import { ALIAS_ADDRESS } from '@/constant';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import { findChain, findChainByID, getEthChain } from '@/utils/chain';
import { useWallet } from '@/ui/utils/WalletContext';
import {
  getNormalizeTypeDataVersion,
  normalizeTypeData,
} from '@/ui/views/Approval/components/TypedDataActions/utils';

export type ParsedSigningState =
  | {
      status: 'loading';
    }
  | {
      status: 'typed_data';
      actions: Array<{
        data: ParsedTypedDataActionData;
        requireData: ActionRequireData;
      }>;
      balanceChange?: BalanceChange | null;
      rawJson: string;
      chainId: number;
    }
  | {
      status: 'transaction';
      actions: Array<{
        data: ParsedTransactionActionData;
        requireData: ActionRequireData;
      }>;
      balanceChange?: BalanceChange | null;
      rawJson: string;
      chainId: number;
    }
  | {
      status: 'text';
      data: ParsedTextActionData | null;
      requireData: ActionRequireData | null;
      message: string;
      chainId: number;
    }
  | {
      status: 'fallback';
    };

const MAX_CACHE = 50;
const parsedCache = new Map<string, ParsedSigningState>();

function cacheResult(requestId: string, state: ParsedSigningState) {
  if (parsedCache.size >= MAX_CACHE) {
    const oldest = parsedCache.keys().next().value;
    if (oldest !== undefined) parsedCache.delete(oldest);
  }
  parsedCache.set(requestId, state);
}

export function useParsedSigningAction(
  request: TerminalSigningRequestView
): ParsedSigningState {
  const wallet = useWallet();
  const [state, setState] = useState<ParsedSigningState>(
    () => parsedCache.get(request.requestId) ?? { status: 'loading' }
  );

  useEffect(() => {
    const cached = parsedCache.get(request.requestId);
    if (cached) {
      setState(cached);
      return;
    }
    let active = true;
    setState({ status: 'loading' });

    const run = async () => {
      try {
        const display = await wallet.getTerminalSigningDisplayPayload(
          request.requestId
        );
        if (!active) return;
        if (!display) {
          setState({ status: 'fallback' });
          return;
        }

        const chain = findChainByID(request.chainId) || getEthChain();
        const walletProvider = {
          ethRpc: wallet.requestETHRpc,
          hasPrivateKeyInWallet: wallet.hasPrivateKeyInWallet,
          hasAddress: wallet.hasAddress,
          getWhitelist: wallet.getWhitelist,
          isWhitelistEnabled: wallet.isWhitelistEnabled,
          getPendingTxsByNonce: wallet.getPendingTxsByNonce,
          findChain,
          ALIAS_ADDRESS,
        };
        const apiProvider = chain.isTestnet
          ? (wallet.fakeTestnetOpenapi as any)
          : wallet.openapi;

        if (display.kind === 'eth_signTypedData_v4') {
          let typedDataObj: Record<string, any>;
          try {
            typedDataObj = JSON.parse(display.typedDataJson);
          } catch {
            setState({ status: 'fallback' });
            return;
          }
          const { typedData: normalizedTypedData } = normalizeTypeData(
            typedDataObj as any,
            getNormalizeTypeDataVersion(request.operation)
          );
          const prettyRaw = JSON.stringify(typedDataObj, null, 2);
          const response: ParseCommonResponse = await apiProvider.parseCommon({
            typed_data: normalizedTypedData,
            user_addr: request.accountRef,
            origin: request.origin,
          });
          if (!active || !response) return;

          const multi = response.action?.type === 'multi_actions';
          const actionItems: TypeDataActionItem[] = multi
            ? ((response.action?.data as unknown) as TypeDataActionItem[]) ?? []
            : response.action
            ? [response.action as TypeDataActionItem]
            : [];

          if (actionItems.length === 0) {
            setState({ status: 'fallback' });
            return;
          }

          const parsedList = await Promise.all(
            actionItems.map(async (item) => {
              const parsed = parseAction({
                type: 'typed_data',
                data: item,
                typedData: normalizedTypedData,
                sender: request.accountRef,
                balanceChange: response.pre_exec_result?.balance_change,
                preExecVersion: response.pre_exec_result?.pre_exec_version,
                gasUsed: response.pre_exec_result?.gas?.gas_used,
              });
              const resolvedChainServerId =
                (parsed.chainId
                  ? findChain({ id: Number(parsed.chainId) })?.serverId
                  : undefined) || chain.serverId;
              const requireData = await fetchActionRequiredData({
                type: 'typed_data',
                actionData: parsed,
                sender: request.accountRef,
                chainId: resolvedChainServerId,
                walletProvider,
                apiProvider,
              }).catch(() => ({} as ActionRequireData));
              return { data: parsed, requireData };
            })
          );
          if (!active) return;

          const nextState: ParsedSigningState = {
            status: 'typed_data',
            actions: parsedList,
            balanceChange: response.pre_exec_result?.balance_change ?? null,
            rawJson: prettyRaw,
            chainId: request.chainId,
          };
          cacheResult(request.requestId, nextState);
          setState(nextState);
          return;
        }

        if (display.kind === 'personal_sign') {
          const response = await apiProvider
            .parseText({
              text: display.message,
              user_addr: request.accountRef,
              origin: request.origin,
            })
            .catch(() => null);
          if (!active) return;

          let parsed: ParsedTextActionData | null = null;
          let requireData: ActionRequireData | null = null;
          if (response?.action) {
            parsed = parseAction({
              type: 'text',
              data: response.action,
              text: display.message,
              sender: request.accountRef,
            });
            requireData = await fetchActionRequiredData({
              type: 'text',
              actionData: parsed,
              sender: request.accountRef,
              chainId: chain.serverId,
              walletProvider,
              apiProvider,
            }).catch(() => ({} as ActionRequireData));
          }
          if (!active) return;

          const nextState: ParsedSigningState = {
            status: 'text',
            data: parsed,
            requireData,
            message: display.message,
            chainId: request.chainId,
          };
          cacheResult(request.requestId, nextState);
          setState(nextState);
          return;
        }

        if (display.kind === 'eth_sendTransaction') {
          const baseTx = {
            chainId: request.chainId,
            from: display.tx.from,
            to: display.tx.to || '',
            value: display.tx.value || '0x0',
            data: display.tx.data || '0x',
            nonce: display.tx.nonce || '0x0',
            gas: display.tx.gas || '',
            ...(display.tx.gasPrice ? { gasPrice: display.tx.gasPrice } : {}),
            ...(display.tx.maxFeePerGas
              ? { maxFeePerGas: display.tx.maxFeePerGas }
              : {}),
            ...(display.tx.maxPriorityFeePerGas
              ? { maxPriorityFeePerGas: display.tx.maxPriorityFeePerGas }
              : {}),
          };
          const prettyRaw = JSON.stringify(baseTx, null, 2);
          const isSettled = request.settledAt !== undefined;
          const [preExec, parseTxRes] = await Promise.all([
            isSettled
              ? Promise.resolve(null)
              : apiProvider
                  .preExecTx({
                    tx: baseTx,
                    origin: request.origin,
                    address: request.accountRef,
                    updateNonce: !display.tx.nonce,
                    pending_tx_list: [],
                  })
                  .catch(() => null),
            apiProvider
              .parseTx({
                chainId: chain.serverId,
                tx: { ...baseTx, gas: '0x0' },
                origin: request.origin,
                addr: request.accountRef,
              })
              .catch(() => null),
          ]);
          if (!active) return;
          if (!preExec && !parseTxRes) {
            setState({ status: 'fallback' });
            return;
          }

          const rawActions =
            parseTxRes?.action?.type === 'multi_actions'
              ? (parseTxRes.action.data as any[]) ?? []
              : parseTxRes?.action
              ? [parseTxRes.action]
              : [];

          const parsedList = await Promise.all(
            rawActions.map(async (item: any) => {
              const parsed = parseAction({
                type: 'transaction',
                data: item,
                balanceChange: preExec?.balance_change,
                tx: { ...baseTx, gas: baseTx.gas || '0x0' },
                preExecVersion: preExec?.pre_exec_version ?? 'v0',
                gasUsed: preExec?.gas?.gas_used ?? 0,
                sender: request.accountRef,
              });
              const requireData = await fetchActionRequiredData({
                type: 'transaction',
                actionData: parsed,
                contractCall: parseTxRes?.contract_call,
                chainId: chain.serverId,
                sender: request.accountRef,
                walletProvider,
                tx: { ...baseTx, gas: baseTx.gas || '0x0' },
                apiProvider,
              }).catch(() => ({} as ActionRequireData));
              return { data: parsed, requireData };
            })
          );
          if (!active) return;

          const nextState: ParsedSigningState = {
            status: 'transaction',
            actions: parsedList,
            balanceChange: preExec?.balance_change ?? null,
            rawJson: prettyRaw,
            chainId: request.chainId,
          };
          cacheResult(request.requestId, nextState);
          setState(nextState);
        }
      } catch {
        if (active) setState({ status: 'fallback' });
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [
    wallet,
    request.requestId,
    request.accountRef,
    request.chainId,
    request.origin,
    request.signingKind,
    request.settledAt,
  ]);

  return state;
}
