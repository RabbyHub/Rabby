import { ETHSignature } from '@keystonehq/bc-ur-registry-eth';
import { UR, URDecoder, UREncoder } from '@ngraveio/bc-ur';
import * as uuid from 'uuid';
import type { TerminalHardwareErrorCode } from './types';

export interface TerminalQRSignPayload {
  readonly requestId: string;
  readonly payload: {
    readonly type: string;
    readonly cbor: string;
  };
}

export interface TerminalQRKeyringLike {
  getMemStore?(): {
    getState(): { sign?: { request?: TerminalQRSignPayload } };
    subscribe(
      listener: (state: { sign?: { request?: TerminalQRSignPayload } }) => void
    ): void;
    unsubscribe?(
      listener: (state: { sign?: { request?: TerminalQRSignPayload } }) => void
    ): void;
  };
  submitSignature?(requestId: string, cbor: string): unknown;
  cancelSignRequest?(): unknown;
  signTransactionUrViaUSB?(ur: string): Promise<{ payload?: string } | null>;
}

interface ActiveQRSession {
  readonly terminalRequestId: string;
  readonly accountRef: string;
  readonly device: TerminalQRKeyringLike;
  readonly ignoredInitialSignId?: string;
  payload?: TerminalQRSignPayload;
  submitted: boolean;
  usbInFlight: boolean;
  unsubscribe?: () => void;
}

const KEYSTONE_AUTO_RETRY_MARKERS = [
  'state is in progress.',
  "failed to execute 'releaseinterface' on 'usbdevice'",
];
const KEYSTONE_RETRY_MARKERS = [
  'a transfer error has occurred.',
  'previous request is not finished',
];

let activeSession: ActiveQRSession | undefined;

function extractKeystoneStatusCode(message: string): number | null {
  const match = /error_code:\s*(\d+)/i.exec(message);
  return match ? Number(match[1]) : null;
}

export function classifyKeystoneUsbError(
  error: unknown
): {
  errorCode: TerminalHardwareErrorCode;
  autoRetry: boolean;
  retryable: boolean;
  needsPermission: boolean;
} {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : '';
  const lower = msg.toLowerCase();
  if (KEYSTONE_AUTO_RETRY_MARKERS.some((marker) => lower.includes(marker))) {
    return {
      errorCode: 'device_disconnected',
      autoRetry: true,
      retryable: true,
      needsPermission: false,
    };
  }
  if (KEYSTONE_RETRY_MARKERS.some((marker) => lower.includes(marker))) {
    return {
      errorCode: 'device_disconnected',
      autoRetry: false,
      retryable: true,
      needsPermission: false,
    };
  }
  if (
    lower.includes('the device was disconnected') ||
    lower.includes('cannot be found') ||
    lower.includes('no device selected')
  ) {
    return {
      errorCode: 'device_disconnected',
      autoRetry: false,
      retryable: true,
      needsPermission: true,
    };
  }
  // StatusCode values from @keystonehq/hw-transport-usb:
  // PRS_PARSING_DISALLOWED = 0x101 (257), PRS_PARSING_REJECTED = 0x102 (258),
  // PRS_PARSING_MISMATCHED_WALLET = 0x104 (260),
  // PRS_PARSING_VERIFY_PASSWORD_ERROR = 0x105 (261),
  // PRS_EXPORT_ADDRESS_DISALLOWED = 0x201 (513)
  const code = extractKeystoneStatusCode(msg);
  if (code === 0x102) {
    return {
      errorCode: 'device_rejected',
      autoRetry: false,
      retryable: false,
      needsPermission: false,
    };
  }
  if (code === 0x101) {
    return {
      errorCode: 'keystone_home_page',
      autoRetry: false,
      retryable: true,
      needsPermission: false,
    };
  }
  if (code === 0x104) {
    return {
      errorCode: 'keystone_mismatched_wallet',
      autoRetry: false,
      retryable: true,
      needsPermission: false,
    };
  }
  if (code === 0x105) {
    return {
      errorCode: 'keystone_password_error',
      autoRetry: false,
      retryable: true,
      needsPermission: false,
    };
  }
  if (code === 0x201 || lower.includes('locked')) {
    return {
      errorCode: 'keystone_locked',
      autoRetry: false,
      retryable: true,
      needsPermission: false,
    };
  }
  return {
    errorCode: 'device_disconnected',
    autoRetry: false,
    retryable: true,
    needsPermission: false,
  };
}

export function beginTerminalQRSession({
  terminalRequestId,
  accountRef,
  device,
  onPayloadReady,
}: {
  terminalRequestId: string;
  accountRef: string;
  device: TerminalQRKeyringLike;
  onPayloadReady: () => void;
}) {
  if (activeSession && activeSession.terminalRequestId !== terminalRequestId) {
    return undefined;
  }
  const memStore = device.getMemStore?.();
  const initialSignId = memStore?.getState?.().sign?.request?.requestId;
  const session: ActiveQRSession = {
    terminalRequestId,
    accountRef,
    device,
    ignoredInitialSignId: initialSignId,
    submitted: false,
    usbInFlight: false,
  };

  const capture = (req?: TerminalQRSignPayload) => {
    if (activeSession !== session || !req?.requestId || !req.payload?.cbor) {
      return;
    }
    if (
      session.ignoredInitialSignId &&
      req.requestId === session.ignoredInitialSignId
    ) {
      return;
    }
    if (session.payload?.requestId === req.requestId) return;
    session.payload = {
      requestId: req.requestId,
      payload: { type: req.payload.type, cbor: req.payload.cbor },
    };
    onPayloadReady();
  };

  if (memStore?.subscribe) {
    const listener = (state: { sign?: { request?: TerminalQRSignPayload } }) =>
      capture(state?.sign?.request);
    memStore.subscribe(listener);
    session.unsubscribe = () => {
      memStore.unsubscribe?.(listener);
    };
  }
  activeSession = session;

  return {
    finish() {
      if (activeSession === session) {
        activeSession = undefined;
      }
      session.unsubscribe?.();
    },
    cancelOwned() {
      const boundId = session.payload?.requestId;
      const currentMemId = device.getMemStore?.()?.getState?.().sign?.request
        ?.requestId;
      if (activeSession === session) {
        activeSession = undefined;
      }
      session.unsubscribe?.();
      // Only cancel Keystone's global memStore if our session owns its active
      // request (or in unit mocks without getMemStore).
      if (
        !device.getMemStore ||
        (boundId && currentMemId === boundId) ||
        (!boundId &&
          currentMemId &&
          currentMemId !== session.ignoredInitialSignId)
      ) {
        return device.cancelSignRequest?.();
      }
      return undefined;
    },
  };
}

export function getTerminalQRSigningRequest(
  terminalRequestId: string
):
  | {
      terminalRequestId: string;
      signRequestId: string;
      payload: { type: string; cbor: string };
    }
  | undefined {
  if (!activeSession || activeSession.terminalRequestId !== terminalRequestId) {
    return undefined;
  }
  // Pull fallback in case subscribe ran before memStore updated synchronously.
  const latest = activeSession.device.getMemStore?.()?.getState?.().sign
    ?.request;
  if (
    latest?.requestId &&
    latest.payload?.cbor &&
    latest.requestId !== activeSession.ignoredInitialSignId &&
    !activeSession.payload
  ) {
    activeSession.payload = {
      requestId: latest.requestId,
      payload: { type: latest.payload.type, cbor: latest.payload.cbor },
    };
  }
  if (!activeSession.payload) return undefined;
  return {
    terminalRequestId: activeSession.terminalRequestId,
    signRequestId: activeSession.payload.requestId,
    payload: { ...activeSession.payload.payload },
  };
}

export async function submitTerminalQRSignature(
  terminalRequestId: string,
  signRequestId: string,
  cborHex: string
): Promise<boolean> {
  const session = activeSession;
  if (
    !session ||
    session.terminalRequestId !== terminalRequestId ||
    !session.payload ||
    session.payload.requestId !== signRequestId ||
    session.submitted ||
    typeof session.device.submitSignature !== 'function'
  ) {
    return false;
  }
  session.submitted = true;
  try {
    await Promise.resolve(
      session.device.submitSignature(signRequestId, cborHex)
    );
    return true;
  } catch {
    session.submitted = false;
    return false;
  }
}

export async function signTerminalKeystoneViaUSB(
  terminalRequestId: string,
  signRequestId: string
): Promise<
  | { ok: true }
  | {
      ok: false;
      errorCode: TerminalHardwareErrorCode;
      autoRetry: boolean;
      retryable: boolean;
      needsPermission: boolean;
    }
> {
  const session = activeSession;
  if (
    !session ||
    session.terminalRequestId !== terminalRequestId ||
    !session.payload ||
    session.payload.requestId !== signRequestId ||
    session.submitted ||
    session.usbInFlight ||
    typeof session.device.signTransactionUrViaUSB !== 'function'
  ) {
    return {
      ok: false,
      errorCode: 'unknown',
      autoRetry: false,
      retryable: false,
      needsPermission: false,
    };
  }
  session.usbInFlight = true;
  try {
    const encoded = new UREncoder(
      new UR(
        Buffer.from(session.payload.payload.cbor, 'hex'),
        session.payload.payload.type
      ),
      Infinity
    )
      .nextPart()
      .toUpperCase();
    const res = await session.device.signTransactionUrViaUSB(encoded);
    if (activeSession !== session || session.submitted) {
      return {
        ok: false,
        errorCode: 'unknown',
        autoRetry: false,
        retryable: false,
        needsPermission: false,
      };
    }
    const part = res?.payload;
    if (typeof part !== 'string') {
      return {
        ok: false,
        errorCode: 'device_disconnected',
        autoRetry: false,
        retryable: true,
        needsPermission: false,
      };
    }
    const decoder = new URDecoder();
    decoder.receivePart(part);
    if (!decoder.isComplete()) {
      return {
        ok: false,
        errorCode: 'device_disconnected',
        autoRetry: false,
        retryable: true,
        needsPermission: false,
      };
    }
    const ur = decoder.resultUR();
    if (ur.type !== 'eth-signature') {
      return {
        ok: false,
        errorCode: 'unknown',
        autoRetry: false,
        retryable: true,
        needsPermission: false,
      };
    }
    const returnedId = uuid.stringify(
      ETHSignature.fromCBOR(ur.cbor).getRequestId() as any
    );
    if (returnedId !== signRequestId) {
      return {
        ok: false,
        errorCode: 'keystone_mismatched_wallet',
        autoRetry: false,
        retryable: true,
        needsPermission: false,
      };
    }
    const accepted = await submitTerminalQRSignature(
      terminalRequestId,
      signRequestId,
      ur.cbor.toString('hex')
    );
    return accepted
      ? { ok: true }
      : {
          ok: false,
          errorCode: 'unknown',
          autoRetry: false,
          retryable: false,
          needsPermission: false,
        };
  } catch (error) {
    return { ok: false, ...classifyKeystoneUsbError(error) };
  } finally {
    session.usbInFlight = false;
  }
}

export function clearTerminalQRSession() {
  if (!activeSession) return;
  const session = activeSession;
  activeSession = undefined;
  session.unsubscribe?.();
}
