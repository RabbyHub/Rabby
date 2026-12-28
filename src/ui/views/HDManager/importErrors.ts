import { getTrezorSigningDiagnostics } from '@/background/service/keyring/eth-trezor-keyring/signing-error';

/**
 * Whether a Trezor import failure is the user backing out, such as closing the
 * Connect popup ('Popup closed', RABBY-2XQ). Uses the table that files the
 * same Connect failures as `user_cancelled` when signing.
 */
export const isTrezorImportCancellation = (message: string) =>
  getTrezorSigningDiagnostics(message).error_category === 'user_cancelled';

// Another program holds the Trezor: @trezor/transport's
// INTERFACE_UNABLE_TO_OPEN_DEVICE (RABBY-1Y7).
const TREZOR_DEVICE_IN_USE = /^(?:Error: )?Unable to open device$/;

/** Trezor import failures the user resolves outside Rabby: not reported. */
export const isExpectedTrezorImportError = (message: string) =>
  isTrezorImportCancellation(message) || TREZOR_DEVICE_IN_USE.test(message);

// Device states the user resolves on the device, matched on the keyring
// messages and Ledger DMK error tags they arrive with (RABBY-3XW). Unknown
// status words (0x6901) and malformed responses stay reportable.
const EXPECTED_DEVICE_IMPORT_ERRORS = [
  // Locked.
  /\b0x5515\b|\bDeviceLockedError\b/,
  // Unplugged or not connected.
  /\bDevice disconnected\b|No connected Ledger device found|\bDeviceDisconnectedWhileSendingError\b|\bDisconnectedDeviceDuringOperation\b/,
  // Ethereum app not open ("Unknown application name").
  /\b0x6807\b/,
  // Refused on the device.
  /\b0x5501\b|\bActionRefusedError\b/,
];

/**
 * Whether a hardware import failure (HDManager's task queue) is a device
 * state the user resolves, or the user backing out: not reported.
 */
export const isExpectedDeviceImportError = (error: unknown) => {
  const message =
    typeof error === 'string'
      ? error
      : (error as { message?: unknown } | null)?.message;
  return (
    typeof message === 'string' &&
    (isTrezorImportCancellation(message) ||
      EXPECTED_DEVICE_IMPORT_ERRORS.some((pattern) => pattern.test(message)))
  );
};

/**
 * Whether BitBox02 could not be opened: BitBoxBridge missing, the device busy
 * or held by another program, or not exactly one BitBox02 plugged in
 * (RABBY-3ZD). The code survives the port; other codes stay reportable.
 */
export const isBitBox02OpenError = (error: unknown) =>
  (error as { code?: unknown } | null)?.code === 'could-not-open';
