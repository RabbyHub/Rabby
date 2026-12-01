jest.mock('@ledgerhq/devices', () => ({
  ledgerUSBVendorId: 0x2c97,
}));

jest.mock('webextension-polyfill', () => ({}));

jest.mock('@/ui/utils', () => ({
  hasConnectedLedgerDevice: jest.fn(),
}));

import {
  getLedgerBlindSigningDisabledText,
  isLedgerBlindSigningDisabledError,
  isLedgerConnectionOpeningError,
  isLedgerConnectionRecoverableError,
  isLedgerDisconnectedError,
  isLedgerLockError,
} from '@/ui/utils/ledger';

describe('Ledger status message helpers', () => {
  test('detects Ledger lock status words', () => {
    expect(isLedgerLockError('Ledger: Device is locked 0x5515')).toBe(true);
    expect(isLedgerLockError('DeviceLockedError')).toBe(true);
    expect(isLedgerLockError('Ledger: Device is locked')).toBe(true);
    expect(isLedgerLockError('Ledger: Device disconnected')).toBe(false);
  });

  test('detects Ledger disconnect errors', () => {
    expect(isLedgerDisconnectedError('DISCONNECTED')).toBe(true);
    expect(isLedgerDisconnectedError('Ledger: Device disconnected')).toBe(true);
    expect(
      isLedgerDisconnectedError(
        'NotAllowedError: Failed to open the device. _tag ConnectionOpeningError'
      )
    ).toBe(false);
    expect(isLedgerDisconnectedError('Ledger: Device is locked 0x5515')).toBe(
      false
    );
  });

  test('detects WebHID opening failures as recoverable connection errors', () => {
    const message =
      'NotAllowedError: Failed to open the device. _tag ConnectionOpeningError';

    expect(isLedgerConnectionOpeningError(message)).toBe(true);
    expect(isLedgerConnectionRecoverableError(message)).toBe(true);
    expect(
      isLedgerConnectionOpeningError('NotAllowedError: Permission denied')
    ).toBe(false);
  });

  test('detects the confirmed Blind-signing-off error, not every 0x6a80', () => {
    expect(
      isLedgerBlindSigningDisabledError(
        'Ledger: Blind signing is disabled in the Ethereum app. Turn on Blind signing in the Ethereum app settings on your Ledger, then try again. 0x6a80'
      )
    ).toBe(true);
    expect(
      isLedgerBlindSigningDisabledError(
        'EthAppCommandError Invalid data 6a80 0x6a80'
      )
    ).toBe(false);
  });

  test('adds the Clear Signing tip only when the background reported it', () => {
    const t = ((key: string) =>
      ({
        'page.signFooterBar.ledger.blindSigningDisabled':
          'Blind signing is off.',
        'page.signFooterBar.ledger.enableClearSigningHint':
          'Turn on Clear Signing.',
      }[key] ?? key)) as any;
    const disabled =
      'Ledger: Blind signing is disabled in the Ethereum app. Turn on Blind signing in the Ethereum app settings on your Ledger, then try again. 0x6a80';
    const disabledWithTip =
      'Ledger: Blind signing is disabled in the Ethereum app. Turn on Blind signing in the Ethereum app settings on your Ledger, then try again. You can also turn on Ledger Clear Signing in Rabby settings and try again, so some transactions can be shown on your Ledger. 0x6a80';

    expect(getLedgerBlindSigningDisabledText(t, disabled)).toBe(
      'Blind signing is off.'
    );
    expect(getLedgerBlindSigningDisabledText(t, disabledWithTip)).toBe(
      'Blind signing is off. Turn on Clear Signing.'
    );

    const tCjk = ((key: string) =>
      key.endsWith('blindSigningDisabled')
        ? '未开启盲签。'
        : '打开 Clear Signing。') as any;
    expect(getLedgerBlindSigningDisabledText(tCjk, disabledWithTip)).toBe(
      '未开启盲签。打开 Clear Signing。'
    );
  });
});
