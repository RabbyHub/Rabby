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
import { SIGNING_REGISTRY, signingOperation } from './registry';
import type {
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
    version: SignTypedDataVersion.V4,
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

function matchesFields(fields: unknown, value: unknown) {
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
    keys.length === names.size &&
    keys.every((key) => names.has(key))
  );
}

const v4 = SignTypedDataVersion.V4;
const signatureHex = /^0x[0-9a-fA-F]{128}1[bBcC]$/;

function prepare(
  input: HardwareSigningPayload,
  signal: AbortSignal,
  options?: ExecutionOptions
) {
  const { accountRef: from } = input;
  if (input.signingKind === 'eth_sendTransaction') {
    return {
      sign: (device: TerminalHardwareKeyring) =>
        device.signAndBroadcastTransaction(
          from,
          input.payload,
          signal,
          ...(options ? [options] : [])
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
      verify: (signature: string) =>
        signatureHex.test(signature) &&
        recoverPersonalSignature({ data, signature }) === from
          ? { signature }
          : undefined,
    };
  }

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
    !matchesFields(data.types[primaryType], data.message) ||
    !matchesFields(data.types.EIP712Domain, data.domain) ||
    data.domain.name !== domainName ||
    !['number', 'string'].includes(typeof data.domain.chainId) ||
    Number(data.domain.chainId) !== chainId ||
    data.domain.verifyingContract?.toLowerCase() !== verifyingContract ||
    JSON.stringify(data.message) !== messageSummary ||
    findShadowedBuiltinType(data.types) ||
    isTypeGraphTooLarge(primaryType, data.types) ||
    isTypeGraphTooLarge('EIP712Domain', data.types) ||
    findInvalidTypedDataValue(data) ||
    [primaryType, data.message.action, data.message.type, data.message.op].some(
      (action) =>
        typeof action === 'string' &&
        /(?:approve_?agent|agentSelfSigning)$/i.test(action)
    )
  )
    return;
  TypedDataUtils.eip712Hash(data, v4);
  return {
    // Keep the verified data independent of any SDK normalization.
    sign: (device: TerminalHardwareKeyring) =>
      device.signTypedData(from, JSON.parse(input.typedDataJson), v4, signal),
    verify: (signature: string) =>
      signatureHex.test(signature) &&
      recoverTypedSignature({ data, signature, version: v4 }) === from
        ? { signature }
        : undefined,
  };
}

// Only explicit refusals from the signing operation establish non-execution.
// A transport abort, a bare Ledger status word or a timeout is ambiguous.
const confirmedRejection = z.strictObject({
  code: z.literal('DEVICE_REJECTED'),
  confirmedNotExecuted: z.literal(true),
});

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
        const operation = prepare(input, signal, options);
        if (!operation || signal.aborted) return 'uncertain';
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
        if (!device || !current()) return 'uncertain';
        work.device = device;
        let value: unknown;
        try {
          value = await Promise.race([operation.sign(device), aborted]);
        } catch (error) {
          return current() && deviceRejected(error) ? 'rejected' : 'uncertain';
        }
        if (!current()) return 'uncertain';
        if (typeof value !== 'string')
          return confirmedRejection.safeParse(value).success
            ? 'rejected'
            : 'uncertain';
        const result = operation.verify(value);
        if (!result) return 'uncertain';
        deps.onVerifiedResult(result);
        return 'signed';
      } catch {
        return 'uncertain';
      } finally {
        if (pending === work) pending = undefined;
      }
    },
  };
}
