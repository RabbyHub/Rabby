export const INVALID_GAS_ACCOUNT_SIGN_TEXT = 'Invalid GasAccount sign text';

// null means a first deposit, where the payer will open the Gas Account.
// Losing an existing session must never turn a deposit into a first deposit.
export function assertGasAccountDepositSession(
  current: { accountId?: string; sig?: string },
  expectedId: string | null
) {
  if (
    expectedId === null
      ? !current.accountId && !current.sig
      : expectedId &&
        current.sig &&
        current.accountId?.toLowerCase() === expectedId.toLowerCase()
  ) {
    return;
  }
  throw new Error('GasAccount changed');
}

// Errors from the background arrive as plain { message } objects.
export const isInvalidGasAccountSignTextError = (error: unknown) =>
  (error as { message?: unknown } | undefined)?.message ===
  INVALID_GAS_ACCOUNT_SIGN_TEXT;

const GAS_ACCOUNT_SIGN_TEXT_RE = /^Gas Account wants you to sign in with your \naddress:(0x[0-9a-fA-F]{40})\n/;

// The sign text comes from the server; refuse to personal_sign anything that
// isn't the Gas Account login message for this address (e.g. a Safe tx hash).
export const assertGasAccountSignText = (text: unknown, address: string) => {
  const match =
    typeof text === 'string' ? GAS_ACCOUNT_SIGN_TEXT_RE.exec(text) : null;
  if (!match || match[1].toLowerCase() !== address.toLowerCase()) {
    throw new Error(INVALID_GAS_ACCOUNT_SIGN_TEXT);
  }
  return text as string;
};
