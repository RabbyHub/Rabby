import { useEffect, useRef, useState } from 'react';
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
import type { TerminalDisplayPayload } from '@/background/service/terminalSigning/displayPayloadStore';
import {
  extractTitleFromActionData,
  inferTxTitleFromCalldata,
} from '@/background/service/terminalSigning/txTitle';
import { findChain, findChainByID, getEthChain } from '@/utils/chain';
import { useWallet } from '@/ui/utils/WalletContext';
import { getActionTypeText as getTxActionTypeText } from '@/ui/views/Approval/components/Actions/utils';
import {
  getActionTypeText as getTypedDataActionTypeText,
  getNormalizeTypeDataVersion,
  normalizeTypeData,
} from '@/ui/views/Approval/components/TypedDataActions/utils';

export interface TerminalPreExecGas {
  readonly gasUsed?: number;
  readonly gasLimit?: number;
  readonly gasRatio?: number;
  readonly gasSuccess?: boolean;
  readonly preExecSuccess?: boolean;
}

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
      preExecGas?: TerminalPreExecGas;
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
      /** What was asked to be signed, when it is known but could not be read. */
      payload?: TerminalDisplayPayload;
    };

/**
 * The extension's history keeps some numbers of a transaction as decimals.
 * The API is given hex for all of them, as the approval window does.
 */
function toQuantity(value?: string): string | undefined {
  if (!value || value === '0x') return undefined;
  try {
    return `0x${BigInt(value).toString(16)}`;
  } catch {
    return value;
  }
}

const MAX_CACHE = 50;
const MAX_TITLE_CACHE = 200;
const TITLE_CACHE_STORAGE_KEY = 'terminal_signing_action_titles_v1';
const GENERIC_LIST_TITLES = new Set([
  'Send transaction',
  'Contract Interaction',
  'Unknown Signature Type',
]);
const IGNORED_RESOLVED_TITLES = new Set([
  '',
  'Unknown Signature Type',
  'Contract Interaction',
  'Unknown',
]);

const parsedCache = new Map<string, ParsedSigningState>();
const resolvedTitleCache = new Map<string, string>();
const inFlightTitleRequests = new Set<string>();
const titleListeners = new Set<() => void>();
let titleCacheHydrated = false;

function hydrateResolvedTitleCache() {
  if (titleCacheHydrated) return;
  titleCacheHydrated = true;
  try {
    const raw = window.localStorage?.getItem(TITLE_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    for (const [id, title] of Object.entries(parsed)) {
      if (typeof title === 'string' && title.trim()) {
        resolvedTitleCache.set(id, title.trim());
      }
    }
  } catch {
    // Ignore storage unavailability or corrupt cache.
  }
}

function persistResolvedTitleCache() {
  try {
    const entries = Array.from(resolvedTitleCache.entries()).slice(
      -MAX_TITLE_CACHE
    );
    window.localStorage?.setItem(
      TITLE_CACHE_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage quota/availability errors.
  }
}

function notifyTitleListeners() {
  for (const listener of Array.from(titleListeners)) {
    listener();
  }
}

export function setResolvedActionTitle(requestId: string, title?: string) {
  hydrateResolvedTitleCache();
  const normalized = title?.trim();
  if (!normalized || IGNORED_RESOLVED_TITLES.has(normalized)) return;
  if (resolvedTitleCache.get(requestId) === normalized) return;
  if (resolvedTitleCache.size >= MAX_TITLE_CACHE) {
    const oldest = resolvedTitleCache.keys().next().value;
    if (oldest !== undefined) resolvedTitleCache.delete(oldest);
  }
  resolvedTitleCache.set(requestId, normalized);
  persistResolvedTitleCache();
  notifyTitleListeners();
}

export function getResolvedActionTitle(requestId: string): string | undefined {
  hydrateResolvedTitleCache();
  return resolvedTitleCache.get(requestId);
}

export function clearResolvedActionTitleCacheForTesting() {
  resolvedTitleCache.clear();
  inFlightTitleRequests.clear();
  titleCacheHydrated = true;
  try {
    window.localStorage?.removeItem(TITLE_CACHE_STORAGE_KEY);
  } catch {
    // Ignore in environments without localStorage.
  }
}

function resolveTxParsedTitle(
  data: ParsedTransactionActionData
): string | undefined {
  try {
    const localized = getTxActionTypeText(data);
    if (
      localized &&
      !IGNORED_RESOLVED_TITLES.has(localized) &&
      !localized.startsWith('page.')
    ) {
      return localized;
    }
  } catch {
    // Fall back to static action mapping when i18n is unavailable.
  }
  return extractTitleFromActionData(
    (data as unknown) as Record<string, unknown>
  );
}

function extractTitleFromParsedState(
  state: ParsedSigningState
): string | undefined {
  if (state.status === 'transaction' && state.actions[0]) {
    return resolveTxParsedTitle(state.actions[0].data);
  }
  if (state.status === 'typed_data' && state.actions[0]) {
    try {
      return getTypedDataActionTypeText(state.actions[0].data);
    } catch {
      return undefined;
    }
  }
  if (state.status === 'text' && state.data) {
    if (state.data.common?.title) return state.data.common.title;
    if (state.data.verifyAddress) return 'Verify Address';
    if (state.data.createKey) return 'Create Key';
  }
  return undefined;
}

function cacheResult(requestId: string, state: ParsedSigningState) {
  if (parsedCache.size >= MAX_CACHE) {
    const oldest = parsedCache.keys().next().value;
    if (oldest !== undefined) parsedCache.delete(oldest);
  }
  parsedCache.set(requestId, state);
  setResolvedActionTitle(requestId, extractTitleFromParsedState(state));
}

function isGenericTxTitle(title: string): boolean {
  return GENERIC_LIST_TITLES.has(title.trim());
}

/**
 * Resolves semantic titles for visible Signature Request rows whose stored
 * `summary.title` is still generic (e.g. legacy `'Send transaction'` entries).
 * Uses offline calldata inference first, then lightweight `openapi.parseTx`
 * (without `preExecTx`) and caches results by `requestId`.
 */
export function useResolvedActionTitles(
  requests: readonly TerminalSigningRequestView[]
): Readonly<Record<string, string>> {
  const wallet = useWallet();
  const [, setVersion] = useState(0);

  useEffect(() => {
    hydrateResolvedTitleCache();
    const onUpdate = () => setVersion((v) => v + 1);
    titleListeners.add(onUpdate);
    return () => {
      titleListeners.delete(onUpdate);
    };
  }, []);

  const requestsRef = useRef(requests);
  requestsRef.current = requests;
  const requestKey = requests
    .map((r) => `${r.requestId}:${r.actionLabel ?? ''}:${r.summary.title}`)
    .join('|');

  useEffect(() => {
    hydrateResolvedTitleCache();
    let active = true;
    const candidates = requestsRef.current.filter(
      (req) =>
        !req.actionLabel &&
        req.signingKind === 'eth_sendTransaction' &&
        isGenericTxTitle(req.summary.title) &&
        !resolvedTitleCache.has(req.requestId) &&
        !inFlightTitleRequests.has(req.requestId)
    );
    if (candidates.length === 0) return;
    if (typeof wallet.getTerminalSigningDisplayPayload !== 'function') return;

    for (const req of candidates) {
      inFlightTitleRequests.add(req.requestId);
      void (async () => {
        try {
          const display = await wallet.getTerminalSigningDisplayPayload(
            req.requestId
          );
          if (!active || display?.kind !== 'eth_sendTransaction') return;

          const offlineTitle = inferTxTitleFromCalldata(display.tx);
          if (offlineTitle) {
            setResolvedActionTitle(req.requestId, offlineTitle);
          }

          const chain = findChainByID(req.chainId) || getEthChain();
          const apiProvider = chain?.isTestnet
            ? (wallet.fakeTestnetOpenapi as any)
            : wallet.openapi;
          if (typeof apiProvider?.parseTx !== 'function') return;

          const baseTx = {
            chainId: req.chainId,
            from: display.tx.from,
            to: display.tx.to || '',
            value: toQuantity(display.tx.value) ?? '0x0',
            data: display.tx.data || '0x',
            nonce: toQuantity(display.tx.nonce) ?? '0x0',
            gas: '0x0',
          };
          const parseTxRes = await apiProvider
            .parseTx({
              chainId: chain.serverId,
              tx: baseTx,
              origin: req.origin,
              addr: req.accountRef,
            })
            .catch(() => null);
          if (!active || !parseTxRes?.action) return;

          const firstAction =
            parseTxRes.action.type === 'multi_actions'
              ? (parseTxRes.action.data as any[])?.[0]
              : parseTxRes.action;
          if (!firstAction) return;

          const parsed = parseAction({
            type: 'transaction',
            data: firstAction,
            balanceChange: ({} as unknown) as BalanceChange,
            tx: baseTx,
            preExecVersion: 'v0',
            gasUsed: 0,
            sender: req.accountRef,
          });
          const resolvedTitle = resolveTxParsedTitle(parsed);
          if (resolvedTitle) {
            setResolvedActionTitle(req.requestId, resolvedTitle);
          }
        } catch {
          // Best-effort title enrichment must never break list rendering.
        } finally {
          inFlightTitleRequests.delete(req.requestId);
        }
      })();
    }

    return () => {
      active = false;
    };
  }, [wallet, requestKey]);

  hydrateResolvedTitleCache();
  const result: Record<string, string> = {};
  for (const req of requests) {
    const resolved = resolvedTitleCache.get(req.requestId);
    if (resolved) {
      result[req.requestId] = resolved;
    }
  }
  return result;
}

export function useParsedSigningAction(
  request: TerminalSigningRequestView,
  retryNonce = 0
): ParsedSigningState {
  const wallet = useWallet();
  const [state, setState] = useState<ParsedSigningState>(
    () => parsedCache.get(request.requestId) ?? { status: 'loading' }
  );

  useEffect(() => {
    const cached =
      retryNonce === 0 ? parsedCache.get(request.requestId) : undefined;
    if (cached) {
      setState(cached);
      return;
    }
    let active = true;
    setState({ status: 'loading' });

    const run = async () => {
      let payload: TerminalDisplayPayload | undefined;
      const fallBack = () => {
        if (active) setState({ status: 'fallback', payload });
      };
      try {
        const display = await wallet.getTerminalSigningDisplayPayload(
          request.requestId
        );
        if (!active) return;
        if (!display) {
          fallBack();
          return;
        }
        payload = display;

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

        if (display.kind === 'eth_signTypedData_v1') {
          fallBack();
          return;
        }

        if (
          display.kind === 'eth_signTypedData_v3' ||
          display.kind === 'eth_signTypedData_v4'
        ) {
          let typedDataObj: Record<string, any>;
          try {
            typedDataObj = JSON.parse(display.typedDataJson);
          } catch {
            fallBack();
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
          if (!active) return;
          if (!response) {
            fallBack();
            return;
          }

          const multi = response.action?.type === 'multi_actions';
          const actionItems: TypeDataActionItem[] = multi
            ? ((response.action?.data as unknown) as TypeDataActionItem[]) ?? []
            : response.action
            ? [response.action as TypeDataActionItem]
            : [];

          if (actionItems.length === 0) {
            fallBack();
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
              if (
                !parsed.contractId &&
                response.contract_call_data?.contract?.id
              ) {
                parsed.contractId = response.contract_call_data.contract.id;
              }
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
          const gasPrice = toQuantity(display.tx.gasPrice);
          const maxFeePerGas = toQuantity(display.tx.maxFeePerGas);
          const maxPriorityFeePerGas = toQuantity(
            display.tx.maxPriorityFeePerGas
          );
          const baseTx = {
            chainId: request.chainId,
            from: display.tx.from,
            to: display.tx.to || '',
            value: toQuantity(display.tx.value) ?? '0x0',
            data: display.tx.data || '0x',
            nonce: toQuantity(display.tx.nonce) ?? '0x0',
            gas: toQuantity(display.tx.gas) ?? '',
            ...(gasPrice ? { gasPrice } : {}),
            ...(maxFeePerGas ? { maxFeePerGas } : {}),
            ...(maxPriorityFeePerGas ? { maxPriorityFeePerGas } : {}),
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
            fallBack();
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
            preExecGas: preExec
              ? {
                  gasUsed: preExec.gas?.gas_used,
                  gasLimit: preExec.gas?.gas_limit,
                  gasRatio: preExec.gas?.gas_ratio,
                  gasSuccess: preExec.gas?.success,
                  preExecSuccess: preExec.pre_exec?.success,
                }
              : undefined,
            rawJson: prettyRaw,
            chainId: request.chainId,
          };
          cacheResult(request.requestId, nextState);
          setState(nextState);
        }
      } catch {
        fallBack();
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
    request.operation,
    request.signingKind,
    request.settledAt,
    retryNonce,
  ]);

  return state;
}
