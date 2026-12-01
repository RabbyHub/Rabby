// The Ledger keyring throws this when the Ethereum app refused a signature
// with 0x6a80 and its configuration reports Blind signing turned off. The UI
// matches on it to tell the user which device setting to change.
export const LEDGER_BLIND_SIGNING_DISABLED_ERROR =
  'Ledger: Blind signing is disabled in the Ethereum app';

// Added to that error only while Rabby's Ledger Clear Signing setting is off:
// turning it on lets the device show some transactions without Blind signing.
export const LEDGER_CLEAR_SIGNING_OFF_HINT =
  'You can also turn on Ledger Clear Signing in Rabby settings and try again';
