import { createKeyringSoftwareExecutor } from './keyringExecutor';
import type { KeyringSigningPayload } from './keyringExecutor';
import { createKeyringTxExecutor } from './txExecutor';
import type { KeyringTxPayload, TxNetwork } from './txExecutor';
import type { TerminalSigningRequestView } from './types';

type Keyrings = Parameters<
  typeof createKeyringSoftwareExecutor
>[0]['keyringService'];
type MessagePayload = Extract<
  KeyringSigningPayload,
  { signingKind: 'personal_sign' | 'eth_signTypedData_v4' }
>;

interface ReceiptRef {
  requestId: string;
  approvalId: string;
  origin: string;
  accountRef: string | undefined;
  method: string;
}

type BoundPayload =
  | MessagePayload
  | (KeyringTxPayload & {
      resolveNetwork(chainId: number): TxNetwork;
    });

interface Pending {
  payload: BoundPayload;
  stepId: string;
  ref: ReceiptRef;
  keyrings: Keyrings;
  result?: string;
}

const pending = new Map<string, Pending>();
const receipts = new Map<string, ReceiptRef & { result: string }>();
// NotificationService retains the exact data object even for queued requests.
// Never trust an approval ID supplied by a window as proof of RPC ownership.
const handoffs = new WeakMap<
  object,
  { requestId: string; approvalId: string }
>();

export function bindTerminalPayload(
  source: TerminalSigningRequestView,
  approval: { id: string; data: object },
  payload: BoundPayload,
  keyrings: Keyrings
) {
  const { requestId, stepId, origin, accountRef } = source;
  const approvalId = approval.id;
  // Validated payload fields are all primitives.
  Object.freeze(payload.payload);
  pending.set(requestId, {
    payload: Object.freeze(payload),
    stepId,
    keyrings,
    ref: {
      requestId,
      approvalId,
      origin,
      accountRef,
      method: payload.signingKind,
    },
  });
  handoffs.set(approval.data, { requestId, approvalId });
}

export function takeTerminalHandoff(data: object) {
  const ref = handoffs.get(data);
  handoffs.delete(data);
  return ref;
}

export function terminalPayloadExecutor(request: TerminalSigningRequestView) {
  const { requestId } = request;
  const entry = pending.get(requestId);
  if (
    !entry ||
    entry.stepId !== request.stepId ||
    entry.ref.origin !== request.origin ||
    entry.ref.accountRef !== request.accountRef ||
    request.scope !== 'external' ||
    request.signerKind !== 'software' ||
    request.signingKind !== entry.ref.method
  )
    return;
  if (entry.payload.signingKind === 'eth_sendTransaction') {
    const { resolveNetwork, ...record } = entry.payload;
    return createKeyringTxExecutor({
      keyringService: entry.keyrings,
      resolveNetwork,
      resolvePayload: (id) => (pending.get(id) === entry ? record : undefined),
      onVerifiedTxHash: (hash) => {
        entry.result = hash;
      },
    });
  }
  const record = entry.payload;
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
  // rpcFlow resumes in the promise microtasks of this turn. Drop orphans if
  // the original RPC disappeared before its notification was resolved.
  setTimeout(() => receipts.delete(requestId), 0);
  return true;
}

export function clearTerminalSigningVault() {
  pending.clear();
  receipts.clear();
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
