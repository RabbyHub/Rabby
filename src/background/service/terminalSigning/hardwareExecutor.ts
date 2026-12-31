import { isHexString } from '@ethereumjs/util';
import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
  TypedDataUtils,
} from '@metamask/eth-sig-util';
import { KEYRING_CLASS } from 'consts';
import { stringToHex } from 'viem';
import { z } from 'zod';
import {
  findInvalidTypedDataValue,
  findShadowedBuiltinType,
  isTypeGraphTooLarge,
  parseTypedDataJson,
} from '@/background/utils/typedDataTypes';
import {
  LEDGER_BLIND_SIGNING_DISABLED_ERROR,
  LEDGER_CLEAR_SIGNING_OFF_HINT,
} from '@/constant/ledger';
import { SIGNING_REGISTRY, signingOperation } from './registry';
import type {
  TerminalHardwareErrorCode,
  TerminalSignerExecutor,
  TerminalSigningRequestView,
} from './types';

type ExecutionOptions = Parameters<TerminalSignerExecutor['execute']>[1];
const hardware = KEYRING_CLASS.HARDWARE;
export const SUPPORTED_HARDWARE_KEYRINGS = Object.freeze([
  hardware.LEDGER,
  hardware.TREZOR,
  hardware.ONEKEY,
  hardware.GRIDPLUS,
  hardware.BITBOX02,
  hardware.IMKEY,
  hardware.KEYSTONE, // Also the QR keyring used by NGRAVEZERO.
]);
// Ledger and BitBox02 reject EIP-712 V3 in their keyrings; no hardware device supports V1.
export const HARDWARE_TYPED_DATA_V3_KEYRINGS = Object.freeze([
  hardware.TREZOR,
  hardware.ONEKEY,
  hardware.GRIDPLUS,
  hardware.IMKEY,
  hardware.KEYSTONE,
]);

const binding = {
  requestId: z.string().min(1),
  revision: z.int().positive(),
  accountRef: z.string().regex(/^0x[0-9a-f]{40}$/),
  keyringType: z.enum(SUPPORTED_HARDWARE_KEYRINGS),
};
const boundPayload = z.discriminatedUnion('signingKind', [
  z.strictObject({
    ...binding,
    signingKind: z.literal('personal_sign'),
    payload: SIGNING_REGISTRY.personal_sign.schema,
  }),
  z.strictObject({
    ...binding,
    keyringType: z.enum(HARDWARE_TYPED_DATA_V3_KEYRINGS),
    signingKind: z.literal('eth_signTypedData_v3'),
    payload: SIGNING_REGISTRY.eth_signTypedData_v3.schema,
    typedDataJson: z.string(),
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('eth_signTypedData_v4'),
    payload: SIGNING_REGISTRY.eth_signTypedData_v4.schema,
    typedDataJson: z.string(),
  }),
  z.strictObject({
    ...binding,
    signingKind: z.literal('eth_sendTransaction'),
    payload: SIGNING_REGISTRY.eth_sendTransaction.schema,
  }),
]);
export type HardwareSigningPayload = z.input<typeof boundPayload>;
export type HardwareSigningResult = { signature: string } | { txHash: string };

// The account-bound adapter owns transport timeouts and must check the signal
// again before broadcasting a transaction returned by the device.
export interface TerminalHardwareKeyring {
  readonly type: string;
  signPersonalMessage(
    from: string,
    data: string,
    signal: AbortSignal
  ): Promise<unknown>;
  signTypedData(
    from: string,
    data: Parameters<typeof TypedDataUtils.eip712Hash>[0],
    version: SignTypedDataVersion.V3 | SignTypedDataVersion.V4,
    signal: AbortSignal
  ): Promise<unknown>;
  signAndBroadcastTransaction(
    from: string,
    tx: z.output<typeof SIGNING_REGISTRY.eth_sendTransaction.schema>,
    signal: AbortSignal,
    options?: ExecutionOptions
  ): Promise<unknown>;
  cancel?(): void | Promise<void>;
  cancelPendingWork?(): void | Promise<void>;
}

interface Dependencies {
  isUnlocked(): boolean;
  getKeyringForAccount(
    from: string,
    type: string,
    signal: AbortSignal
  ): Promise<TerminalHardwareKeyring | undefined>;
  // Return the same immutable background record only while this revision is signing.
  resolvePayload(requestId: string): HardwareSigningPayload | undefined;
  // Stage a receipt for this request until the coordinator accepts the result.
  onVerifiedResult(result: HardwareSigningResult): void;
  // Optional wait timeout (ms) before sealing/aborting an abandoned device wait.
  waitTimeoutMs?: number;
}

function isReviewedExternalAgentGrant(
  request: TerminalSigningRequestView,
  signingKind: HardwareSigningPayload['signingKind']
) {
  return (
    (signingKind === 'eth_signTypedData_v3' ||
      signingKind === 'eth_signTypedData_v4') &&
    request.scope === 'external' &&
    request.riskLevel === 'high' &&
    request.policyDecision === 'review' &&
    request.policyReasons.includes('agentGrant')
  );
}

function matchesReview(
  request: TerminalSigningRequestView,
  input: HardwareSigningPayload
) {
  const { signingKind, payload } = input;
  const summary = SIGNING_REGISTRY[signingKind].inspect(payload)?.summary;
  return (
    input.requestId === request.requestId &&
    input.revision === request.revision &&
    input.accountRef === request.accountRef &&
    payload.chainId === request.chainId &&
    signingKind === request.signingKind &&
    request.operation === signingOperation(signingKind) &&
    request.action === signingKind &&
    summary &&
    summary.title === request.summary.title &&
    summary.description === request.summary.description
  );
}

function matchesFields(fields: unknown, value: unknown, allowMissing = false) {
  if (
    !Array.isArray(fields) ||
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  )
    return false;
  const names = new Set(fields.map((field) => field.name));
  const keys = Object.keys(value);
  return (
    names.size === fields.length &&
    (allowMissing ? keys.length <= names.size : keys.length === names.size) &&
    keys.every((key) => names.has(key))
  );
}

const v3 = SignTypedDataVersion.V3;
const v4 = SignTypedDataVersion.V4;
const signatureHex = /^0x[0-9a-fA-F]{128}(?:1[bBcC]|0[01])$/;

function normalizeSignatureV(signature: string): string | undefined {
  if (!signatureHex.test(signature)) return undefined;
  const tail = signature.slice(-2).toLowerCase();
  if (tail === '00') return `${signature.slice(0, -2)}1b`;
  if (tail === '01') return `${signature.slice(0, -2)}1c`;
  return signature;
}

function prepare(
  input: HardwareSigningPayload,
  signal: AbortSignal,
  options?: ExecutionOptions,
  reviewedAgentGrant = false
) {
  const { accountRef: from } = input;
  if (input.signingKind === 'eth_sendTransaction') {
    const txOptions =
      options &&
      (options.gasOverride !== undefined ||
        options.payment !== undefined ||
        options.approvalId !== undefined)
        ? {
            ...(options.gasOverride !== undefined
              ? { gasOverride: options.gasOverride }
              : {}),
            ...(options.payment !== undefined
              ? { payment: options.payment }
              : {}),
            ...(options.approvalId !== undefined
              ? { approvalId: options.approvalId }
              : {}),
          }
        : undefined;
    return {
      sign: (device: TerminalHardwareKeyring) =>
        device.signAndBroadcastTransaction(
          from,
          input.payload,
          signal,
          ...(txOptions ? [txOptions] : [])
        ),
      verify: (txHash: string) =>
        /^0x[0-9a-fA-F]{64}$/.test(txHash) ? { txHash } : undefined,
    };
  }
  if (input.signingKind === 'personal_sign') {
    const { message } = input.payload;
    const data = isHexString(message) ? message : stringToHex(message);
    if (!/^0x(?:[0-9a-fA-F]{2})+$/.test(data)) return;
    return {
      sign: (device: TerminalHardwareKeyring) =>
        device.signPersonalMessage(from, data, signal),
      verify: (signature: string) => {
        const normalized = normalizeSignatureV(signature);
        return normalized &&
          recoverPersonalSignature({ data, signature: normalized }) === from
          ? { signature: normalized }
          : undefined;
      },
    };
  }

  const isV3 = input.signingKind === 'eth_signTypedData_v3';
  const version = isV3 ? v3 : v4;
  const { json: data, hasProtoKey } = parseTypedDataJson(input.typedDataJson);
  const {
    primaryType,
    domainName,
    verifyingContract,
    messageSummary,
    chainId,
  } = input.payload;
  if (
    hasProtoKey ||
    data.primaryType !== primaryType ||
    primaryType === 'EIP712Domain' ||
    !matchesFields(data.types[primaryType], data.message, isV3) ||
    !matchesFields(data.types.EIP712Domain, data.domain, isV3) ||
    data.domain.name !== domainName ||
    !['number', 'string'].includes(typeof data.domain.chainId) ||
    Number(data.domain.chainId) !== chainId ||
    data.domain.verifyingContract?.toLowerCase() !== verifyingContract ||
    JSON.stringify(data.message) !== messageSummary ||
    findShadowedBuiltinType(data.types) ||
    isTypeGraphTooLarge(primaryType, data.types) ||
    isTypeGraphTooLarge('EIP712Domain', data.types) ||
    findInvalidTypedDataValue(data)
  )
    return;
  const actions = [
    primaryType,
    data.message.action,
    data.message.type,
    data.message.op,
  ];
  if (
    actions.some(
      (action) =>
        typeof action === 'string' && /agentSelfSigning$/i.test(action)
    )
  )
    return;
  const isAgentGrant = actions.some(
    (action) => typeof action === 'string' && /approve_?agent$/i.test(action)
  );
  if (isAgentGrant !== reviewedAgentGrant) return;
  TypedDataUtils.eip712Hash(data, version);
  return {
    // Keep the verified data independent of any SDK normalization.
    sign: (device: TerminalHardwareKeyring) =>
      device.signTypedData(
        from,
        JSON.parse(input.typedDataJson),
        version,
        signal
      ),
    verify: (signature: string) => {
      const normalized = normalizeSignatureV(signature);
      return normalized &&
        recoverTypedSignature({ data, signature: normalized, version }) === from
        ? { signature: normalized }
        : undefined;
    },
  };
}

const DEFAULT_HARDWARE_WAIT_TIMEOUT_MS = 5 * 60_000;
const LEDGER_LOCK_CODES = ['0x5515', '0x6b0c', '0x650f'];

function collectErrorMessages(error: unknown, depth = 0): string[] {
  if (!error || depth > 6) return [];
  if (typeof error === 'string') return [error];
  if (typeof error === 'number') return [String(error)];
  if (typeof error !== 'object') return [];
  const obj = error as Record<string, unknown>;
  const parts: string[] = [];
  for (const field of ['message', 'statusText', 'reason', '_tag']) {
    if (typeof obj[field] === 'string' && obj[field]) {
      parts.push(obj[field] as string);
    }
  }
  if (typeof obj.code === 'string' || typeof obj.code === 'number') {
    parts.push(String(obj.code));
  }
  if ('cause' in obj && obj.cause !== error) {
    parts.push(...collectErrorMessages(obj.cause, depth + 1));
  }
  return parts;
}

function extractHardwareErrorMessage(error: unknown): string | undefined {
  let raw: unknown;
  if (typeof error === 'string') {
    raw = error;
  } else if (error instanceof Error) {
    raw = error.message || error.name;
  } else if (error && typeof error === 'object') {
    const obj = error as Record<string, unknown>;
    raw = obj.message ?? obj.statusText ?? obj.reason ?? obj._tag ?? obj.code;
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  const cleaned = String(raw)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > 256 ? `${cleaned.slice(0, 253)}...` : cleaned;
}

export function classifyHardwareFailure(
  error: unknown,
  keyringType: string
): { code: TerminalHardwareErrorCode; retryable: boolean } {
  if (error && typeof error === 'object') {
    const obj = error as Record<string, unknown>;
    if (obj.terminalHardwareCode === 'preparation_failed') {
      return { code: 'preparation_failed', retryable: true };
    }
    if (obj.code === 901 || obj.errorCode === 901) {
      return { code: 'onekey_permission', retryable: true };
    }
  }
  const combined = collectErrorMessages(error).join(' ');
  const lower = combined.toLowerCase();
  if (keyringType === hardware.LEDGER) {
    if (
      LEDGER_LOCK_CODES.some((c) => lower.includes(c)) ||
      lower.includes('devicelockederror') ||
      lower.includes('device is locked')
    ) {
      return { code: 'ledger_locked', retryable: true };
    }
    if (combined.includes(LEDGER_BLIND_SIGNING_DISABLED_ERROR)) {
      return {
        code: combined.includes(LEDGER_CLEAR_SIGNING_OFF_HINT)
          ? 'ledger_blind_signing_or_clear_signing'
          : 'ledger_blind_signing',
        retryable: true,
      };
    }
    if (lower.includes('0x6e00') || lower.includes('0x6b00')) {
      return { code: 'ledger_firmware', retryable: true };
    }
    // Real Ledger DMK rejection during signing (pre-broadcast) throws
    // EthAppCommandError Condition not satisfied 6985 0x6985. Keep a bare
    // { statusCode: 0x6985 } object uncertain (no EthAppCommandError context).
    if (
      (lower.includes('ethappcommanderror') ||
        lower.includes('condition not satisfied')) &&
      (lower.includes('0x6985') || /\b6985\b/.test(lower))
    ) {
      return { code: 'device_rejected', retryable: true };
    }
  }
  if (keyringType === hardware.ONEKEY) {
    if (
      /\b901\b/.test(lower) ||
      lower.includes('webdevicenotfoundorneedspermission') ||
      lower.includes('no onekey device found')
    ) {
      return { code: 'onekey_permission', retryable: true };
    }
  }
  // Definite pre-sending disconnect / open errors prove no APDU was sent yet.
  if (
    lower.includes('no connected ledger device found') ||
    lower.includes('failed to open the device') ||
    lower.includes('connectionopeningerror') ||
    lower.includes('devicedisconnectedbeforesendingapdu') ||
    lower.includes('disconnecteddeviceduringoperation')
  ) {
    return { code: 'device_disconnected', retryable: true };
  }
  if (
    lower.includes('disconnected') ||
    lower.includes('cannot be found') ||
    lower.includes('no device selected')
  ) {
    return { code: 'device_disconnected', retryable: false };
  }
  return { code: 'unknown', retryable: false };
}

// Only explicit refusals from the signing operation establish non-execution.
// A transport abort, a bare Ledger status word or a timeout is ambiguous.
const confirmedRejection = z.strictObject({
  code: z.literal('DEVICE_REJECTED'),
  confirmedNotExecuted: z.literal(true),
});

function hasRefusedCause(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 6) return false;
  const obj = error as Record<string, unknown>;
  if (obj._tag === 'RefusedByUserDAError') return true;
  if ('cause' in obj && obj.cause !== error) {
    return hasRefusedCause(obj.cause, depth + 1);
  }
  return false;
}

function deviceRejected(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  if ('signature' in error || 'txHash' in error) return false;
  if ('confirmedNotExecuted' in error && error.confirmedNotExecuted !== true)
    return false;
  if ('code' in error) {
    return (
      error.code === 4001 ||
      error.code === 'USER_REJECTED' ||
      error.code === 'ACTION_REJECTED' ||
      error.code === 'Failure_ActionCancelled' ||
      error.code === 'Failure_PinCancelled' ||
      confirmedRejection.safeParse(error).success
    );
  }
  if ('_tag' in error) return error._tag === 'RefusedByUserDAError';
  if (error instanceof Error && hasRefusedCause(error)) return true;
  return (
    error instanceof Error &&
    /^(Action cancelled by user|User rejected the request|User cancelled)$/i.test(
      error.message
    )
  );
}

interface Pending {
  controller: AbortController;
  device?: TerminalHardwareKeyring;
}

export function createHardwareTerminalExecutor(
  deps: Dependencies
): TerminalSignerExecutor & { cancelPending(): void } {
  // The coordinator consumes one approval at a time.
  let pending: Pending | undefined;
  return {
    cancelPending() {
      if (!pending) return;
      const { controller, device } = pending;
      pending = undefined;
      controller.abort();
      try {
        const cancel = device?.cancelPendingWork ?? device?.cancel;
        void Promise.resolve(cancel?.call(device)).catch(() => undefined);
      } catch {
        // The signal seals the operation even if device cleanup fails.
      }
    },
    async execute(request, options) {
      if (
        pending ||
        request.signerKind !== 'hardware' ||
        request.scope !== 'external' ||
        request.status !== 'signing' ||
        request.activeApproval ||
        (request.policyDecision !== 'review' &&
          request.policyDecision !== 'eligible')
      )
        return 'uncertain';

      const work: Pending = { controller: new AbortController() };
      pending = work;
      const { signal } = work.controller;
      let timedOut = false;
      const timeoutMs = deps.waitTimeoutMs ?? DEFAULT_HARDWARE_WAIT_TIMEOUT_MS;
      const timeoutHandle =
        timeoutMs > 0
          ? setTimeout(() => {
              if (pending !== work) return;
              timedOut = true;
              work.controller.abort();
              try {
                const cancel =
                  work.device?.cancelPendingWork ?? work.device?.cancel;
                void Promise.resolve(cancel?.call(work.device)).catch(
                  () => undefined
                );
              } catch {
                // Ignore device cancel failure on timeout.
              }
            }, timeoutMs)
          : undefined;
      // Release the coordinator even when an SDK ignores abort indefinitely.
      const aborted = new Promise<undefined>((resolve) =>
        signal.addEventListener('abort', () => resolve(undefined), {
          once: true,
        })
      );
      try {
        const { requestId } = request;
        const record = deps.resolvePayload(requestId);
        const input = boundPayload.parse(record);
        if (!matchesReview(request, input) || deps.isUnlocked() !== true)
          return 'uncertain';
        const operation = prepare(
          input,
          signal,
          options,
          isReviewedExternalAgentGrant(request, input.signingKind)
        );
        if (!operation || signal.aborted) return 'uncertain';
        options?.onHardwareStage?.('connecting');
        const device = await Promise.race([
          deps.getKeyringForAccount(
            input.accountRef,
            input.keyringType,
            signal
          ),
          aborted,
        ]);
        const current = () =>
          device?.type === input.keyringType &&
          deps.isUnlocked() === true &&
          deps.resolvePayload(requestId) === record &&
          !signal.aborted;
        if (timedOut) {
          options?.onHardwareErrorCode?.('timeout');
          return 'uncertain';
        }
        if (!device || !current()) return 'uncertain';
        work.device = device;
        options?.onHardwareStage?.('confirming');
        let value: unknown;
        try {
          value = await Promise.race([operation.sign(device), aborted]);
        } catch (error) {
          if (timedOut) {
            options?.onHardwareErrorCode?.('timeout');
            return 'uncertain';
          }
          if (!current()) return 'uncertain';
          if (deviceRejected(error)) {
            options?.onHardwareErrorCode?.('device_rejected');
            return 'rejected';
          }
          const classified = classifyHardwareFailure(error, input.keyringType);
          options?.onHardwareErrorCode?.(classified.code);
          const msg = extractHardwareErrorMessage(error);
          if (msg) options?.onHardwareError?.(msg);
          return classified.retryable ? 'retryable' : 'uncertain';
        }
        if (timedOut) {
          options?.onHardwareErrorCode?.('timeout');
          return 'uncertain';
        }
        if (!current()) return 'uncertain';
        if (typeof value !== 'string') {
          if (confirmedRejection.safeParse(value).success) {
            options?.onHardwareErrorCode?.('device_rejected');
            return 'rejected';
          }
          return 'uncertain';
        }
        const result = operation.verify(value);
        if (!result) return 'uncertain';
        deps.onVerifiedResult(result);
        return 'signed';
      } catch (error) {
        if (timedOut) {
          options?.onHardwareErrorCode?.('timeout');
          return 'uncertain';
        }
        if (!signal.aborted) {
          const msg = extractHardwareErrorMessage(error);
          if (msg) options?.onHardwareError?.(msg);
        }
        return 'uncertain';
      } finally {
        if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
        if (pending === work) pending = undefined;
      }
    },
  };
}
