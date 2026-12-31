import { parseTypedDataJson } from '@/background/utils/typedDataTypes';
import type { Account } from '../preference';
import { saveTerminalDisplayPayload } from './displayPayloadStore';
import { SUPPORTED_HARDWARE_KEYRINGS } from './hardwareExecutor';
import { evaluateSigningPolicy } from './policy';
import { terminalSigningService } from './service';
import type { TerminalSigningService } from './service';
import { parseTerminalTx } from './txExecutor';
import {
  hasTypedDataV1AgentGrant,
  parseTypedDataV1Fields,
} from './typedDataV1';
import type {
  TerminalCallerSurface,
  TerminalSigningInput,
  TerminalSigningRequestView,
} from './types';

export interface SenderLike {
  url?: string;
  frameId?: number;
  tab?: {
    url?: string;
  };
}

// In-memory binding from approvalData object identity -> browser-verified caller surface.
// Never stored in approvalData.params so DApps or UI messages cannot forge it.
const approvalCallerSurfaces = new WeakMap<object, TerminalCallerSurface>();

export function bindApprovalCallerSurface(
  approvalData: object,
  callerSurface: TerminalCallerSurface
) {
  approvalCallerSurfaces.set(approvalData, callerSurface);
}

export function getApprovalCallerSurface(
  approvalData: object | null | undefined
): TerminalCallerSurface | undefined {
  return approvalData ? approvalCallerSurfaces.get(approvalData) : undefined;
}

/**
 * Verifies from Chrome's trusted MessageSender that an RPC originated from an
 * embedded http(s) iframe hosted inside Rabby's own `terminal.html` page
 * (Websites Guard Mode), never from a normal browser tab or top-level extension page.
 */
export function isTerminalWebsiteSender(
  sender: SenderLike | null | undefined,
  terminalPageUrl: string
): boolean {
  if (!sender?.url || !sender.tab?.url) return false;
  if (
    typeof sender.frameId !== 'number' ||
    !Number.isInteger(sender.frameId) ||
    sender.frameId <= 0
  ) {
    return false;
  }
  try {
    const expected = new URL(terminalPageUrl);
    const tabUrl = new URL(sender.tab.url);
    const frameUrl = new URL(sender.url);
    // Note: `new URL('chrome-extension://...').origin` is opaque `'null'` in
    // WHATWG URL, so compare protocol + host + pathname explicitly.
    return (
      Boolean(expected.host) &&
      (expected.protocol === 'chrome-extension:' ||
        expected.protocol === 'moz-extension:') &&
      tabUrl.protocol === expected.protocol &&
      tabUrl.host.toLowerCase() === expected.host.toLowerCase() &&
      tabUrl.pathname === expected.pathname &&
      (frameUrl.protocol === 'https:' || frameUrl.protocol === 'http:')
    );
  } catch {
    return false;
  }
}

export interface PrePopupGuardInput {
  approvalType: string;
  method: string;
  params: unknown;
  origin: string;
  account?: Pick<Account, 'address' | 'type' | 'brandName'> | null;
  chainId?: number;
  callerSurface: TerminalCallerSurface;
}

export interface PrePopupGuardResult {
  blocked: boolean;
  reason?: string;
  request?: TerminalSigningRequestView;
}

function buildPrePopupCandidate(
  input: PrePopupGuardInput
):
  | (TerminalSigningInput & {
      tx?: ReturnType<typeof parseTerminalTx>;
      typedDataJson?: string;
    })
  | undefined {
  const {
    approvalType,
    method,
    params,
    origin,
    account,
    callerSurface,
  } = input;
  if (!origin || !account?.address || !Array.isArray(params)) return;
  const accountRef = account.address.toLowerCase();
  const hardware = SUPPORTED_HARDWARE_KEYRINGS.some(
    (type) => type === account.type
  );
  const signerKind = hardware ? ('hardware' as const) : ('software' as const);
  const baseChainId =
    typeof input.chainId === 'number' &&
    Number.isInteger(input.chainId) &&
    input.chainId > 0
      ? input.chainId
      : 1;
  const context = {
    origin,
    accountRef,
    scope: 'external' as const,
    callerSurface,
    signerKind,
    approvalComponent: 'DappPopup' as const,
    ...(hardware
      ? {
          hardwareDevice: {
            keyringType: account.type,
            ...(account.brandName ? { brandName: account.brandName } : {}),
          },
        }
      : {}),
  };

  if (approvalType === 'SignText' && method === 'personal_sign') {
    const [message] = params;
    if (typeof message !== 'string') return;
    return {
      ...context,
      chainId: baseChainId,
      signingKind: 'personal_sign',
      payload: { chainId: baseChainId, message },
    };
  }

  if (approvalType === 'SignTx' && method === 'eth_sendTransaction') {
    const [rawTx] = params;
    if (!rawTx || typeof rawTx !== 'object') return;
    const txChainId = Number((rawTx as { chainId?: unknown }).chainId);
    const resolvedChainId =
      Number.isInteger(txChainId) && txChainId > 0 ? txChainId : baseChainId;
    try {
      const tx = parseTerminalTx(rawTx, resolvedChainId);
      return {
        ...context,
        chainId: resolvedChainId,
        signingKind: 'eth_sendTransaction',
        payload: tx.payload,
        tx,
      };
    } catch {
      return;
    }
  }

  if (
    approvalType === 'SignTypedData' &&
    (method === 'eth_signTypedData' || method === 'eth_signTypedData_v1')
  ) {
    const [first] = params;
    const fields = parseTypedDataV1Fields(first);
    if (!fields) return;
    const serialized = JSON.stringify(fields);
    return {
      ...context,
      chainId: baseChainId,
      signingKind: 'eth_signTypedData_v1',
      action: hasTypedDataV1AgentGrant(fields) ? 'approveAgent' : undefined,
      payload: {
        chainId: baseChainId,
        messageSummary: serialized,
      },
      typedDataJson: serialized,
    };
  }

  if (
    approvalType === 'SignTypedData' &&
    (method === 'eth_signTypedData_v3' || method === 'eth_signTypedData_v4')
  ) {
    const [, second] = params;
    if (typeof second !== 'string') return;
    try {
      const { json, hasProtoKey } = parseTypedDataJson(second);
      const { primaryType, domain, message } = json;
      if (
        hasProtoKey ||
        typeof primaryType !== 'string' ||
        !primaryType ||
        !message
      )
        return;
      const domainChainId =
        domain?.chainId != null ? Number(domain.chainId) : undefined;
      const resolvedChainId =
        domainChainId != null &&
        Number.isInteger(domainChainId) &&
        domainChainId > 0
          ? domainChainId
          : baseChainId;
      const domainName =
        typeof domain?.name === 'string' && domain.name.trim()
          ? domain.name.trim()
          : undefined;
      const verifyingContract =
        typeof domain?.verifyingContract === 'string' &&
        /^0x[0-9a-fA-F]{40}$/.test(domain.verifyingContract)
          ? domain.verifyingContract.toLowerCase()
          : undefined;
      const actions = [primaryType, message.action, message.type, message.op];
      if (method === 'eth_signTypedData_v3') {
        return {
          ...context,
          chainId: resolvedChainId,
          signingKind: 'eth_signTypedData_v3',
          action: actions.some(
            (a) => typeof a === 'string' && /approve_?agent$/i.test(a)
          )
            ? 'approveAgent'
            : undefined,
          payload: {
            chainId: resolvedChainId,
            primaryType,
            ...(domainName ? { domainName } : {}),
            ...(verifyingContract ? { verifyingContract } : {}),
            messageSummary: JSON.stringify(message),
          },
          typedDataJson: second,
        };
      }
      return {
        ...context,
        chainId: resolvedChainId,
        signingKind: 'eth_signTypedData_v4',
        action: actions.some(
          (a) => typeof a === 'string' && /approve_?agent$/i.test(a)
        )
          ? 'approveAgent'
          : undefined,
        payload: {
          chainId: resolvedChainId,
          primaryType,
          domainName: domainName ?? origin,
          ...(verifyingContract ? { verifyingContract } : {}),
          messageSummary: JSON.stringify(message),
        },
        typedDataJson: second,
      };
    } catch {
      return;
    }
  }

  return;
}

/**
 * Evaluates Guard Mode & universal blocklist rules BEFORE opening any signing
 * popup. Only hard `deny` policy decisions block here; all other decisions
 * continue to the normal popup/terminal review flow untouched.
 */
export function enforceTerminalPrePopupGuard(
  input: PrePopupGuardInput,
  deps: {
    service?: Pick<TerminalSigningService, 'getAllowlist' | 'submitRequest'>;
    saveDisplayPayload?: typeof saveTerminalDisplayPayload;
  } = {}
): PrePopupGuardResult {
  const service = deps.service ?? terminalSigningService;
  const persistPayload = deps.saveDisplayPayload ?? saveTerminalDisplayPayload;
  const candidate = buildPrePopupCandidate(input);
  if (!candidate) return { blocked: false };

  const { tx, typedDataJson, ...signingInput } = candidate;
  const allowlist = service.getAllowlist();
  const evaluation = evaluateSigningPolicy(signingInput, allowlist);
  if (evaluation.decision !== 'deny') {
    return { blocked: false };
  }

  // `submitRequest` settles `deny` entries immediately as `status: 'blocked'`
  // without activating them or disturbing any active/queued approval.
  const recorded = service.submitRequest(signingInput);
  if (
    (signingInput.signingKind === 'eth_signTypedData_v1' ||
      signingInput.signingKind === 'eth_signTypedData_v3' ||
      signingInput.signingKind === 'eth_signTypedData_v4') &&
    typeof typedDataJson === 'string'
  ) {
    persistPayload(recorded.requestId, {
      kind: signingInput.signingKind,
      typedDataJson,
    });
  } else if (signingInput.signingKind === 'personal_sign') {
    persistPayload(recorded.requestId, {
      kind: 'personal_sign',
      message: signingInput.payload.message,
    });
  } else if (tx) {
    persistPayload(recorded.requestId, {
      kind: 'eth_sendTransaction',
      tx: {
        from: tx.from,
        to: tx.payload.to,
        value: tx.payload.value,
        data: tx.payload.data,
        nonce: tx.payload.nonce?.toString(),
        gas: tx.gas,
        gasPrice: tx.gasPrice,
        maxFeePerGas: tx.payload.maxFeePerGas,
        maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
      },
    });
  }

  return {
    blocked: true,
    reason: evaluation.reasons[0],
    request: recorded,
  };
}
