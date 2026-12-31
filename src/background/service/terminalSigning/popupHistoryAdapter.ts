import type { SignTextHistoryItem } from '../signTextHistory';
import type { TransactionGroup } from '../transactionHistory';
import type { TerminalDisplayPayload } from './displayPayloadStore';
import { resolvePopupTxTitle } from './txTitle';
import type { TerminalSigningRequestView } from './types';

export const POPUP_HISTORY_ID_PREFIX = 'popup:';

const INTERNAL_ORIGIN = 'https://rabby.io';
const TERMINAL_INTERNAL_ORIGIN_PREFIX = 'rabby://terminal/';
const EXTENSION_ORIGIN_PREFIXES = ['chrome-extension://', 'moz-extension://'];
const DEDUP_WINDOW_WITH_PAYLOAD_MS = 15_000;
const DEDUP_WINDOW_FALLBACK_MS = 5_000;

function isPopupInternalOrigin(origin?: string): boolean {
  const trimmed = origin?.trim();
  if (!trimmed || trimmed === INTERNAL_ORIGIN) return true;
  if (trimmed.startsWith(TERMINAL_INTERNAL_ORIGIN_PREFIX)) return true;
  return EXTENSION_ORIGIN_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

function normalizePopupOrigin(
  origin?: string
): {
  origin: string;
  scope: 'internal' | 'external';
} {
  if (isPopupInternalOrigin(origin)) {
    return { origin: INTERNAL_ORIGIN, scope: 'internal' };
  }
  return { origin: origin!.trim(), scope: 'external' };
}

function isSameOriginForDedup(
  terminalOrigin: string,
  popupOrigin: string
): boolean {
  if (terminalOrigin === popupOrigin) return true;
  return (
    terminalOrigin.startsWith(TERMINAL_INTERNAL_ORIGIN_PREFIX) &&
    isPopupInternalOrigin(popupOrigin)
  );
}

export interface PopupHistorySources {
  readonly terminalRequests: readonly TerminalSigningRequestView[];
  readonly getTerminalDisplayPayload: (
    requestId: string
  ) => TerminalDisplayPayload | undefined;
  readonly signTextHistory?: Record<string, SignTextHistoryItem[]>;
  readonly transactions?: Record<string, Record<string, TransactionGroup>>;
  readonly resolveChainId?: (chainEnum?: string) => number | undefined;
}

export interface PopupHistoryEntry {
  readonly view: TerminalSigningRequestView;
  readonly displayPayload?: TerminalDisplayPayload;
}

function stableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function normalizeHex(value?: string): string {
  if (!value) return '';
  return value.trim().toLowerCase();
}

function normalizeQuantity(value?: string): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === '0x' || trimmed === '0X') return '0';
  try {
    return BigInt(trimmed).toString(10);
  } catch {
    return trimmed.toLowerCase();
  }
}

function parseTypedDataSummary(
  text: string
): {
  primaryType?: string;
  domainName?: string;
  chainId?: number;
  validEip712: boolean;
} {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { validEip712: false };
    }
    const primaryType =
      typeof parsed.primaryType === 'string' && parsed.primaryType.trim()
        ? parsed.primaryType.trim()
        : undefined;
    const domain =
      parsed.domain && typeof parsed.domain === 'object'
        ? parsed.domain
        : undefined;
    const domainName =
      typeof domain?.name === 'string' && domain.name.trim()
        ? domain.name.trim()
        : undefined;
    const rawChainId = domain?.chainId;
    const numericChainId =
      rawChainId != null && rawChainId !== '' ? Number(rawChainId) : undefined;
    const chainId =
      numericChainId !== undefined &&
      Number.isSafeInteger(numericChainId) &&
      numericChainId > 0
        ? numericChainId
        : undefined;
    const validEip712 = Boolean(
      primaryType &&
        parsed.types &&
        typeof parsed.types === 'object' &&
        parsed.message &&
        typeof parsed.message === 'object'
    );
    return { primaryType, domainName, chainId, validEip712 };
  } catch {
    return { validEip712: false };
  }
}

function truncateText(text: string, max = 200): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function isDuplicateText(
  accountRef: string,
  origin: string,
  signingKind:
    | 'personal_sign'
    | 'eth_signTypedData_v1'
    | 'eth_signTypedData_v3'
    | 'eth_signTypedData_v4'
    | undefined,
  text: string,
  createAt: number,
  terminalRequests: readonly TerminalSigningRequestView[],
  getPayload: (requestId: string) => TerminalDisplayPayload | undefined
): boolean {
  if (!signingKind) return false;
  for (const req of terminalRequests) {
    if (
      req.status !== 'signed' ||
      req.signingKind !== signingKind ||
      req.accountRef.toLowerCase() !== accountRef ||
      !isSameOriginForDedup(req.origin, origin)
    ) {
      continue;
    }
    const delta = Math.abs((req.settledAt ?? req.updatedAt) - createAt);
    if (delta > DEDUP_WINDOW_WITH_PAYLOAD_MS) continue;
    const payload = getPayload(req.requestId);
    if (
      signingKind === 'personal_sign' &&
      payload?.kind === 'personal_sign' &&
      payload.message === text
    ) {
      return true;
    }
    if (
      (signingKind === 'eth_signTypedData_v1' ||
        signingKind === 'eth_signTypedData_v3' ||
        signingKind === 'eth_signTypedData_v4') &&
      payload?.kind === signingKind &&
      payload.typedDataJson === text
    ) {
      return true;
    }
    if (!payload && delta <= DEDUP_WINDOW_FALLBACK_MS) {
      return true;
    }
  }
  return false;
}

function isDuplicateTx(
  accountRef: string,
  chainId: number,
  origin: string,
  rawTx: { to?: string; value?: string; data?: string },
  createdAt: number,
  terminalRequests: readonly TerminalSigningRequestView[],
  getPayload: (requestId: string) => TerminalDisplayPayload | undefined
): boolean {
  for (const req of terminalRequests) {
    if (
      req.status !== 'signed' ||
      req.signingKind !== 'eth_sendTransaction' ||
      req.accountRef.toLowerCase() !== accountRef ||
      req.chainId !== chainId ||
      !isSameOriginForDedup(req.origin, origin)
    ) {
      continue;
    }
    const delta = Math.abs((req.settledAt ?? req.updatedAt) - createdAt);
    if (delta > DEDUP_WINDOW_WITH_PAYLOAD_MS) continue;
    const payload = getPayload(req.requestId);
    if (payload?.kind === 'eth_sendTransaction') {
      const sameTo = normalizeHex(payload.tx.to) === normalizeHex(rawTx.to);
      const sameValue =
        normalizeQuantity(payload.tx.value) === normalizeQuantity(rawTx.value);
      const sameData =
        normalizeHex(payload.tx.data || '0x') ===
        normalizeHex(rawTx.data || '0x');
      if (sameTo && sameValue && sameData) return true;
    } else if (delta <= DEDUP_WINDOW_FALLBACK_MS) {
      return true;
    }
  }
  return false;
}

function buildPopupTextEntries(
  sources: PopupHistorySources
): PopupHistoryEntry[] {
  const historyByAddr = sources.signTextHistory;
  if (!historyByAddr || typeof historyByAddr !== 'object') return [];

  const entries: PopupHistoryEntry[] = [];
  for (const [rawAddress, list] of Object.entries(historyByAddr)) {
    if (!Array.isArray(list)) continue;
    const accountRef = rawAddress.trim().toLowerCase();
    if (!accountRef) continue;

    for (const item of list) {
      if (!item || typeof item.createAt !== 'number' || item.createAt <= 0) {
        continue;
      }
      const { origin, scope } = normalizePopupOrigin(item.site?.origin);
      const text = typeof item.text === 'string' ? item.text : '';
      const isPersonal = item.type === 'personalSign';
      const isV1 =
        item.type === 'ethSignTypedData' || item.type === 'ethSignTypedDataV1';
      const isV3 = item.type === 'ethSignTypedDataV3';
      const isV4 = item.type === 'ethSignTypedDataV4';
      const signingKind = isPersonal
        ? 'personal_sign'
        : isV1
        ? 'eth_signTypedData_v1'
        : isV3
        ? 'eth_signTypedData_v3'
        : isV4
        ? 'eth_signTypedData_v4'
        : undefined;

      if (
        isDuplicateText(
          accountRef,
          origin,
          signingKind,
          text,
          item.createAt,
          sources.terminalRequests,
          sources.getTerminalDisplayPayload
        )
      ) {
        continue;
      }

      const typedMeta =
        isPersonal || isV1 ? undefined : parseTypedDataSummary(text);
      const chainId =
        typedMeta?.chainId ?? sources.resolveChainId?.(item.site?.chain) ?? 1;

      const title = isPersonal
        ? 'Sign message'
        : isV1
        ? 'Sign typed data (V1)'
        : typedMeta?.primaryType
        ? `Sign ${typedMeta.primaryType}`
        : 'Sign typed data';
      const description =
        isPersonal || isV1
          ? truncateText(text) || undefined
          : typedMeta?.domainName || truncateText(text) || undefined;

      const requestId = `${POPUP_HISTORY_ID_PREFIX}text:${accountRef}:${
        item.createAt
      }:${item.type}:${stableHash(text)}`;

      const displayPayload: TerminalDisplayPayload | undefined = isPersonal
        ? { kind: 'personal_sign', message: text }
        : isV1 && text
        ? { kind: 'eth_signTypedData_v1', typedDataJson: text }
        : isV3
        ? { kind: 'eth_signTypedData_v3', typedDataJson: text }
        : isV4 || typedMeta?.validEip712
        ? { kind: 'eth_signTypedData_v4', typedDataJson: text }
        : undefined;

      entries.push({
        view: {
          origin,
          scope,
          ...(scope === 'external'
            ? { callerSurface: 'browserDapp' as const }
            : {}),
          operation: signingKind ?? item.type,
          accountRef,
          chainId,
          signerKind: 'software',
          summary: {
            title,
            ...(description ? { description } : {}),
          },
          signingKind,
          policyVersion: 1,
          allowlistMatch: 'not_applicable',
          requestId,
          stepId: requestId,
          status: 'signed',
          revision: 1,
          riskLevel: 'low',
          policyDecision: 'eligible',
          policyReasons: [],
          aiReview: { status: 'placeholder', redacted: true },
          createdAt: item.createAt,
          updatedAt: item.createAt,
          settledAt: item.createAt,
          executionMode: 'live',
        },
        displayPayload,
      });
    }
  }
  return entries;
}

function buildPopupTxEntries(
  sources: PopupHistorySources
): PopupHistoryEntry[] {
  const txByAddr = sources.transactions;
  if (!txByAddr || typeof txByAddr !== 'object') return [];

  const entries: PopupHistoryEntry[] = [];
  for (const [rawAddress, groupsMap] of Object.entries(txByAddr)) {
    if (!groupsMap || typeof groupsMap !== 'object') continue;
    const fallbackAddr = rawAddress.trim().toLowerCase();
    if (!fallbackAddr) continue;

    for (const group of Object.values(groupsMap)) {
      if (!group || !Array.isArray(group.txs)) continue;
      for (const tx of group.txs) {
        if (!tx || !tx.rawTx || tx.isSubmitFailed) continue;
        const accountRef = tx.rawTx.from?.trim().toLowerCase() || fallbackAddr;
        const chainId =
          Number.isSafeInteger(group.chainId) && group.chainId > 0
            ? group.chainId
            : Number.isSafeInteger(Number(tx.rawTx.chainId)) &&
              Number(tx.rawTx.chainId) > 0
            ? Number(tx.rawTx.chainId)
            : 1;
        const { origin, scope } = normalizePopupOrigin(tx.site?.origin);
        const createdAt = tx.createdAt || group.createdAt;
        if (typeof createdAt !== 'number' || createdAt <= 0) continue;

        if (
          isDuplicateTx(
            accountRef,
            chainId,
            origin,
            tx.rawTx,
            createdAt,
            sources.terminalRequests,
            sources.getTerminalDisplayPayload
          )
        ) {
          continue;
        }

        const updatedAt = tx.completedAt || createdAt;
        const txIdentity = tx.hash
          ? tx.hash.toLowerCase()
          : `${group.nonce}:${createdAt}`;
        const requestId = `${POPUP_HISTORY_ID_PREFIX}tx:${accountRef}:${chainId}:${txIdentity}`;

        const to = tx.rawTx.to;
        const value = tx.rawTx.value || '0x0';
        const descriptionParts: string[] = [];
        if (to) descriptionParts.push(`${value} wei to ${to}`);
        else descriptionParts.push(`${value} wei contract creation`);
        if (tx.hash) descriptionParts.push(`tx ${tx.hash}`);

        const displayPayload: TerminalDisplayPayload = {
          kind: 'eth_sendTransaction',
          tx: {
            from: accountRef,
            ...(to ? { to } : {}),
            ...(tx.rawTx.value !== undefined ? { value: tx.rawTx.value } : {}),
            ...(tx.rawTx.data !== undefined ? { data: tx.rawTx.data } : {}),
            nonce:
              tx.rawTx.nonce !== undefined
                ? String(tx.rawTx.nonce)
                : String(group.nonce),
            ...(tx.rawTx.gas !== undefined ? { gas: tx.rawTx.gas } : {}),
            ...(tx.rawTx.gasPrice !== undefined
              ? { gasPrice: tx.rawTx.gasPrice }
              : {}),
            ...(tx.rawTx.maxFeePerGas !== undefined
              ? { maxFeePerGas: tx.rawTx.maxFeePerGas }
              : {}),
            ...(tx.rawTx.maxPriorityFeePerGas !== undefined
              ? { maxPriorityFeePerGas: tx.rawTx.maxPriorityFeePerGas }
              : {}),
          },
        };

        const title = resolvePopupTxTitle(tx, group);

        entries.push({
          view: {
            origin,
            scope,
            ...(scope === 'external'
              ? { callerSurface: 'browserDapp' as const }
              : {}),
            operation: 'eth_sendTransaction',
            accountRef,
            chainId,
            signerKind: 'software',
            summary: {
              title,
              description: descriptionParts.join(' · '),
            },
            signingKind: 'eth_sendTransaction',
            policyVersion: 1,
            allowlistMatch: 'not_applicable',
            requestId,
            stepId: requestId,
            status: 'signed',
            revision: 1,
            riskLevel: 'low',
            policyDecision: 'eligible',
            policyReasons: [],
            aiReview: { status: 'placeholder', redacted: true },
            createdAt,
            updatedAt,
            settledAt: createdAt,
            executionMode: 'live',
          },
          displayPayload,
        });
      }
    }
  }
  return entries;
}

export function listPopupSignedEntries(
  sources: PopupHistorySources
): PopupHistoryEntry[] {
  const seen = new Set<string>();
  const combined: PopupHistoryEntry[] = [];
  for (const entry of [
    ...buildPopupTextEntries(sources),
    ...buildPopupTxEntries(sources),
  ]) {
    if (seen.has(entry.view.requestId)) continue;
    seen.add(entry.view.requestId);
    combined.push(entry);
  }
  return combined;
}

export function mergeTerminalAndPopupRequests(
  sources: PopupHistorySources
): TerminalSigningRequestView[] {
  const popupViews = listPopupSignedEntries(sources).map((entry) => entry.view);
  return [...sources.terminalRequests, ...popupViews];
}

export function findPopupSignedEntry(
  requestId: string,
  sources: PopupHistorySources
): PopupHistoryEntry | undefined {
  if (!requestId.startsWith(POPUP_HISTORY_ID_PREFIX)) return undefined;
  return listPopupSignedEntries(sources).find(
    (entry) => entry.view.requestId === requestId
  );
}
