import type keyringService from '../keyring';
import { createKeyringSoftwareExecutor } from './keyringExecutor';
import type { KeyringSigningPayload } from './keyringExecutor';
import type { TerminalSigningRequestView } from './types';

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

interface Pending {
  payload: MessagePayload;
  stepId: string;
  ref: ReceiptRef;
  keyrings: typeof keyringService;
  signature?: string;
}

const pending = new Map<string, Pending>();
const receipts = new Map<string, ReceiptRef & { signature: string }>();
// NotificationService retains the exact data object even for queued requests.
// Never trust an approval ID supplied by a window as proof of RPC ownership.
const handoffs = new WeakMap<
  object,
  { requestId: string; approvalId: string }
>();

export function bindTerminalPayload(
  source: TerminalSigningRequestView,
  approval: { id: string; data: object },
  payload: MessagePayload,
  keyrings: typeof keyringService
) {
  const { requestId, stepId, origin, accountRef } = source;
  const approvalId = approval.id;
  // Both message schemas contain primitive fields only.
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

export function terminalMessageExecutor(request: TerminalSigningRequestView) {
  const { requestId } = request;
  const entry = pending.get(requestId);
  if (
    !entry ||
    entry.stepId !== request.stepId ||
    entry.ref.origin !== request.origin ||
    request.scope !== 'external' ||
    request.signerKind !== 'software' ||
    request.signingKind !== entry.ref.method
  )
    return;
  return createKeyringSoftwareExecutor({
    keyringService: entry.keyrings,
    resolvePayload: (id) => pending.get(id)?.payload,
    onVerifiedSignature: (signature) => {
      entry.signature = signature;
    },
  });
}

// Publish only after the coordinator accepts the result in the same session.
export function settleTerminalPayload(requestId: string, signed: boolean) {
  const entry = pending.get(requestId);
  pending.delete(requestId);
  if (!signed || !entry?.signature) {
    receipts.delete(requestId);
    return false;
  }
  receipts.set(requestId, { ...entry.ref, signature: entry.signature });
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
    return receipt.signature;
}
