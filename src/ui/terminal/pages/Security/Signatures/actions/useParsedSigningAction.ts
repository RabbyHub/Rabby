import { useEffect, useState } from 'react';
import {
  fetchActionRequiredData,
  parseAction,
  type ActionRequireData,
  type ParsedTextActionData,
  type ParsedTransactionActionData,
  type ParsedTypedDataActionData,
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

export function useParsedSigningAction(
  request: TerminalSigningRequestView
): ParsedSigningState {
  const wallet = useWallet();
  const [state, setState] = useState<ParsedSigningState>({
    status: 'loading',
  });

  useEffect(() => {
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
          const prettyRaw = JSON.stringify(typedDataObj, null, 2);
          const response: ParseCommonResponse = await apiProvider.parseCommon({
            typed_data: typedDataObj,
            user_addr: request.accountRef,
            origin: request.origin,
          });
          if (!active || !response) return;

          const multi = response.action?.type === 'multi_actions';
          const actionItems: TypeDataActionItem[] = multi
            ? ((response.action?.data as unknown as TypeDataActionItem[]) ?? [])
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
                typedData: typedDataObj,
                sender: request.accountRef,
                balanceChange: response.pre_exec_result?.balance_change,
                preExecVersion: response.pre_exec_result?.pre_exec_version,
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

          setState({
            status: 'typed_data',
            actions: parsedList,
            balanceChange: response.pre_exec_result?.balance_change ?? null,
            rawJson: prettyRaw,
            chainId: request.chainId,
          });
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

          setState({
            status: 'text',
            data: parsed,
            requireData,
            message: display.message,
            chainId: request.chainId,
          });
          return;
        }

        if (display.kind === 'eth_sendTransaction') {
          const tx = {
            chainId: request.chainId,
            from: display.tx.from,
            to: display.tx.to || '',
            value: display.tx.value || '0x0',
            data: display.tx.data || '0x',
            nonce: display.tx.nonce || '0x0',
            gas: display.tx.gas || '0x0',
            ...(display.tx.gasPrice ? { gasPrice: display.tx.gasPrice } : {}),
            ...(display.tx.maxFeePerGas
              ? { maxFeePerGas: display.tx.maxFeePerGas }
              : {}),
            ...(display.tx.maxPriorityFeePerGas
              ? { maxPriorityFeePerGas: display.tx.maxPriorityFeePerGas }
              : {}),
          };
          const prettyRaw = JSON.stringify(tx, null, 2);
          const preExec = await apiProvider.preExecTx({
            tx,
            origin: request.origin,
            address: request.accountRef,
            updateNonce: false,
            pending_tx_list: [],
          });
          if (!active || !preExec) return;

          const parseTxRes = await apiProvider
            .parseTx({
              chainId: chain.serverId,
              tx,
              origin: request.origin,
              addr: request.accountRef,
            })
            .catch(() => null);
          if (!active) return;

          const rawActions =
            parseTxRes?.actions && parseTxRes.actions.length > 0
              ? parseTxRes.actions
              : parseTxRes?.action
              ? [parseTxRes.action]
              : [];

          const parsedList = await Promise.all(
            rawActions.map(async (item: any) => {
              const parsed = parseAction({
                type: 'transaction',
                data: item,
                balanceChange: preExec.balance_change,
                tx,
                preExecVersion: preExec.pre_exec_version,
                gasUsed: preExec.gas?.gas_used ?? 0,
                sender: request.accountRef,
              });
              const requireData = await fetchActionRequiredData({
                type: 'transaction',
                actionData: parsed,
                contractCall: item,
                chainId: chain.serverId,
                sender: request.accountRef,
                walletProvider,
                tx,
                apiProvider,
              }).catch(() => ({} as ActionRequireData));
              return { data: parsed, requireData };
            })
          );
          if (!active) return;

          setState({
            status: 'transaction',
            actions: parsedList,
            balanceChange: preExec.balance_change ?? null,
            rawJson: prettyRaw,
            chainId: request.chainId,
          });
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
  ]);

  return state;
}
