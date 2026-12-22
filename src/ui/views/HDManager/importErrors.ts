import { getTrezorSigningDiagnostics } from '@/background/service/keyring/eth-trezor-keyring/signing-error';

/**
 * Whether a Trezor import failure is the user backing out, such as closing the
 * Connect popup ('Popup closed', RABBY-2XQ). Uses the table that files the
 * same Connect failures as `user_cancelled` when signing.
 */
export const isTrezorImportCancellation = (message: string) =>
  getTrezorSigningDiagnostics(message).error_category === 'user_cancelled';
