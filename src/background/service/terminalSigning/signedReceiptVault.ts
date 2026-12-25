import { clearTerminalQRSession } from './qrSession';
import { unavailableGasQuote } from './gasPayment';
import type {
  createHardwareKeyringExecutor,
  HardwarePayload,
} from './hardwareKeyring';
import { createKeyringSoftwareExecutor } from './keyringExecutor';
import type { KeyringSigningPayload } from './keyringExecutor';
import { buildTransaction, createKeyringTxExecutor } from './txExecutor';
import type { KeyringTxPayload, SubmittedRawTx, TxNetwork } from './txExecutor';
import type { TerminalSigningRequestView } from './types';

type Keyrings = Parameters<
  typeof createKeyringSoftwareExecutor
>[0]['keyringService'];
type MessagePayload = Extract<
  KeyringSigningPayload,
  {
    signingKind:
      | 'personal_sign'
      | 'eth_signTypedData_v1'
      | 'eth_signTypedData_v3'
      | 'eth_signTypedData_v4';
  }
>;

interface ReceiptRef {
  requestId: string;
  approvalId: string;
  origin: string;
  accountRef: string | undefined;
  method: string;
  scope?: 'external' | 'internal';
}

type SoftwarePayload =
  | (MessagePayload & { verifyOriginPermission?(): boolean })
  | (KeyringTxPayload & {
      resolveNetwork(chainId: number): TxNetwork;
      verifyOriginPermission?(): boolean;
    });

interface Pending {
  payload: SoftwarePayload | HardwarePayload;
  signerKind: TerminalSigningRequestView['signerKind'];
  hardware?: ReturnType<typeof createHardwareKeyringExecutor>;
  stepId: string;
  ref: ReceiptRef;
  keyrings: Keyrings;
  result?: string;
  submittedRawTx?: SubmittedRawTx;
}

const pending = new Map<string, Pending>();
const receipts = new Map<string, ReceiptRef & { result: string }>();
const submittedTxs = new Map<string, { hash: string; rawTx: SubmittedRawTx }>();
// NotificationService retains the exact data object even for queued requests.
// Never trust an approval ID supplied by a window as proof of RPC ownership.
const handoffs = new WeakMap<
  object,
  { requestId: string; approvalId: string }
>();

export function bindTerminalPayload(
  source: TerminalSigningRequestView,
  approval: { id: string; data: object },
  payload: SoftwarePayload | HardwarePayload,
  keyrings: Keyrings,
  hardwareFactory?: typeof createHardwareKeyringExecutor,
  rpcMethod?: string
) {
  const { requestId, stepId, origin, accountRef } = source;
  const approvalId = approval.id;
  // Validated payload fields are all primitives.
  Object.freeze(payload.payload);
  const entry: Pending = {
    signerKind: source.signerKind,
    payload: Object.freeze(payload),
    stepId,
    keyrings,
    ref: {
      requestId,
      approvalId,
      origin,
      accountRef,
      method: rpcMethod ?? payload.signingKind,
      scope: 'external',
    },
  };
  if (source.signerKind === 'hardware') {
    if (!hardwareFactory || !isHardwarePayload(payload)) return;
    entry.hardware = hardwareFactory(
      payload,
      keyrings,
      () => pending.get(requestId) === entry,
      (result, rawTx) => {
        entry.result = result;
        entry.submittedRawTx = rawTx;
      }
    );
  }
  pending.set(requestId, entry);
  handoffs.set(approval.data, { requestId, approvalId });
}

export function bindInternalTerminalPayload(
  source: TerminalSigningRequestView,
  payload: SoftwarePayload | HardwarePayload,
  keyrings: Keyrings,
  hardwareFactory?: typeof createHardwareKeyringExecutor
) {
  if (source.scope !== 'internal') return;
  const { requestId, stepId, origin, accountRef } = source;
  const approvalId = source.activeApproval?.approvalId ?? stepId;
  Object.freeze(payload.payload);
  const entry: Pending = {
    signerKind: source.signerKind,
    payload: Object.freeze(payload),
    stepId,
    keyrings,
    ref: {
      requestId,
      approvalId,
      origin,
      accountRef,
      method: payload.signingKind,
      scope: 'internal',
    },
  };
  if (source.signerKind === 'hardware') {
    if (!hardwareFactory || !isHardwarePayload(payload)) return;
    entry.hardware = hardwareFactory(
      payload,
      keyrings,
      () => pending.get(requestId) === entry,
      (result) => {
        entry.result = result;
      }
    );
  }
  pending.set(requestId, entry);
}

export function takeTerminalHandoff(data: object) {
  const ref = handoffs.get(data);
  handoffs.delete(data);
  return ref;
}

function isSoftwarePayload(
  payload: Pending['payload']
): payload is SoftwarePayload {
  return (
    payload.keyringType === 'Simple Key Pair' ||
    payload.keyringType === 'HD Key Tree'
  );
}

function isHardwarePayload(
  payload: Pending['payload']
): payload is HardwarePayload {
  return !isSoftwarePayload(payload);
}

export async function quoteTerminalGas(
  request: TerminalSigningRequestView,
  gas: import('./types').TerminalGasOverride,
  approvalId: string
) {
  const entry = pending.get(request.requestId);
  const input = entry?.payload;
  if (
    !entry ||
    entry.ref.scope !== 'external' ||
    input?.signingKind !== 'eth_sendTransaction' ||
    input.revision !== request.revision ||
    input.from !== request.accountRef ||
    input.payload.chainId !== request.chainId
  )
    return;
  let network: TxNetwork;
  try {
    network = input.resolveNetwork(request.chainId);
  } catch {
    return unavailableGasQuote('network');
  }
  if (!network.payment) return;
  const tx = await buildTransaction(input, network, gas).catch(() => undefined);
  if (pending.get(request.requestId) !== entry) return;
  if (!tx) return unavailableGasQuote('transaction');
  return network.payment
    .quote(tx, approvalId)
    .catch(() => unavailableGasQuote('service'));
}
export function terminalPayloadExecutor(request: TerminalSigningRequestView) {
  const { requestId } = request;
  const entry = pending.get(requestId);
  if (
    !entry ||
    entry.stepId !== request.stepId ||
    entry.ref.origin !== request.origin ||
    entry.ref.accountRef !== request.accountRef ||
    request.scope !== (entry.ref.scope ?? 'external') ||
    request.signerKind !== entry.signerKind ||
    request.signingKind !== entry.payload.signingKind
  )
    return;
  if (entry.signerKind === 'hardware') return entry.hardware;
  if (!isSoftwarePayload(entry.payload)) return;
  if (
    entry.payload.verifyOriginPermission &&
    !entry.payload.verifyOriginPermission()
  )
    return;
  if (entry.payload.signingKind === 'eth_sendTransaction') {
    const {
      resolveNetwork,
      verifyOriginPermission: _verify,
      ...record
    } = entry.payload;
    return createKeyringTxExecutor({
      keyringService: entry.keyrings,
      resolveNetwork,
      resolvePayload: (id) => (pending.get(id) === entry ? record : undefined),
      onVerifiedTxHash: (hash, rawTx) => {
        entry.result = hash;
        entry.submittedRawTx = rawTx;
      },
    });
  }
  const { verifyOriginPermission: _verifyMsg, ...record } = entry.payload;
  return createKeyringSoftwareExecutor({
    keyringService: entry.keyrings,
    resolvePayload: (id) => (pending.get(id) === entry ? record : undefined),
    onVerifiedSignature: (signature) => {
      entry.result = signature;
    },
  });
}

// Publish only after the coordinator accepts the result in the same session.
export function settleTerminalPayload(requestId: string, signed: boolean) {
  const entry = pending.get(requestId);
  pending.delete(requestId);
  if (!signed || !entry?.result) {
    receipts.delete(requestId);
    return false;
  }
  receipts.set(requestId, { ...entry.ref, result: entry.result });
  if (entry.submittedRawTx) {
    submittedTxs.set(requestId, {
      hash: entry.result,
      rawTx: entry.submittedRawTx,
    });
  }
  // rpcFlow resumes in the promise microtasks of this turn. Drop orphans if
  // the original RPC disappeared before its notification was resolved.
  setTimeout(() => {
    receipts.delete(requestId);
    submittedTxs.delete(requestId);
  }, 0);
  return true;
}

export function settleInternalTerminalPayload(
  requestId: string,
  signed: boolean
): { result: string; submittedRawTx?: SubmittedRawTx } | undefined {
  const entry = pending.get(requestId);
  pending.delete(requestId);
  if (!signed || entry?.ref.scope !== 'internal' || !entry.result) {
    return undefined;
  }
  return {
    result: entry.result,
    submittedRawTx: entry.submittedRawTx,
  };
}

export function takeSubmittedTxRecord(requestId: string) {
  const record = submittedTxs.get(requestId);
  submittedTxs.delete(requestId);
  return record;
}

export function cancelTerminalSigningHardware(requestId: string) {
  const entry = pending.get(requestId);
  if (!entry || entry.signerKind !== 'hardware') return false;
  pending.delete(requestId);
  receipts.delete(requestId);
  submittedTxs.delete(requestId);
  entry.hardware?.cancelPending();
  return true;
}

export function clearTerminalSigningVault() {
  const entries = Array.from(pending.values());
  pending.clear();
  receipts.clear();
  submittedTxs.clear();
  for (const entry of entries) entry.hardware?.cancelPending();
  clearTerminalQRSession();
}

export function consumeTerminalSignedReceipt({
  requestId,
  approvalId,
  origin,
  accountRef,
  method,
}: ReceiptRef): string | undefined {
  const receipt = receipts.get(requestId);
  receipts.delete(requestId);
  if (
    receipt &&
    receipt.approvalId === approvalId &&
    receipt.origin === origin &&
    receipt.accountRef === accountRef &&
    receipt.method === method
  )
    return receipt.result;
}
