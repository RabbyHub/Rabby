import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

const mockCaptureException = jest.fn();
const mockModalError = jest.fn();
jest.mock('@sentry/browser', () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('antd/es/modal/useModal', () => () => [
  { error: mockModalError },
  null,
]);
jest.mock('antd', () => ({
  ...jest.requireActual('antd'),
  Modal: { error: (...args: unknown[]) => mockModalError(...args) },
}));
jest.mock('@/ui/component', () => ({ Modal: () => null }));
jest.mock('@/ui/utils', () => ({
  useWallet: () => ({ requestKeyring: jest.fn() }),
}));
jest.mock('@/ui/views/HDManager/MainContainer', () => ({
  MainContainer: () => null,
}));
jest.mock('@/ui/views/HDManager/AdvancedSettings', () => ({
  ADVANCED_MODAL_CLASS_NAMES: {},
  AdvancedSettings: () => null,
  DEFAULT_SETTING_DATA: {},
}));
jest.mock('@/ui/views/HDManager/utils', () => {
  const { createContext } = jest.requireActual('react');
  return {
    HDManagerStateContext: createContext(null),
    sleep: () => new Promise(() => undefined),
  };
});

import { HDManagerStateContext } from '@/ui/views/HDManager/utils';
import { TrezorManager } from '@/ui/views/HDManager/TrezorManager';
import { BitBox02Manager } from '@/ui/views/HDManager/BitBox02Manager';
import {
  isBitBox02OpenError,
  isExpectedDeviceImportError,
  isExpectedTrezorImportError,
  isTrezorImportCancellation,
} from '@/ui/views/HDManager/importErrors';

describe('hardware import error reporting', () => {
  let root: Root;
  const renderWithError = async (
    Component: React.ComponentType,
    error: unknown
  ) => {
    const context = {
      getCurrentAccounts: jest.fn().mockRejectedValue(error),
      createTask: jest.fn(),
      keyringId: 1,
      setSelectedAccounts: jest.fn(),
    };
    await act(async () => {
      root.render(
        React.createElement(
          HDManagerStateContext.Provider as React.Provider<any>,
          { value: context },
          React.createElement(Component)
        )
      );
    });
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve();
    });
  };

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  describe('TrezorManager', () => {
    // RABBY-2XQ: the user closed the Trezor Connect popup.
    test('does not report a closed Connect popup, but still shows the modal', async () => {
      await renderWithError(TrezorManager, new Error('Popup closed'));
      expect(mockModalError).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    // RABBY-1Y7: another program holds the device.
    test('does not report a Trezor held by another program', async () => {
      await renderWithError(TrezorManager, new Error('Unable to open device'));
      expect(mockModalError).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    test('reports other Trezor failures', async () => {
      await renderWithError(TrezorManager, new Error('Device_InvalidState'));
      expect(mockCaptureException).toHaveBeenCalledWith(
        'TrezorManager: Device_InvalidState'
      );
    });
  });

  describe('BitBox02Manager', () => {
    // RABBY-3ZD: errors cross the port as plain objects that keep the code.
    test('does not report a BitBox02 that could not be opened, but still shows the modal', async () => {
      await renderWithError(BitBox02Manager, {
        message: 'Could not open device. BitBoxBridge not found.',
        code: 'could-not-open',
      });
      expect(mockModalError).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    test('reports other BitBox02 failures', async () => {
      const error = {
        message: 'communication error: error querying device info',
        code: 'communication',
      };
      await renderWithError(BitBox02Manager, error);
      expect(mockCaptureException).toHaveBeenCalledWith(error);
    });
  });

  test.each([
    ['Popup closed', true],
    ['Action cancelled by user', true],
    ['Permissions not granted', true],
    ['Device disconnected', false],
    ['Initialize failed: Device_InvalidState', false],
  ])('isTrezorImportCancellation(%s) is %s', (message, expected) => {
    expect(isTrezorImportCancellation(message)).toBe(expected);
  });

  test.each([
    ['Popup closed', true],
    ['Unable to open device', true],
    ['Error: Unable to open device', true],
    ['Unable to open device: permission denied', false],
    ['Device_InvalidState', false],
  ])('isExpectedTrezorImportError(%s) is %s', (message, expected) => {
    expect(isExpectedTrezorImportError(message)).toBe(expected);
  });

  // RABBY-3XW: messages as they reach HDManager's task queue.
  test.each([
    'Ledger: Device is locked 0x5515',
    'DeviceLockedError Device is locked. 5515 0x5515',
    'Ledger: Device disconnected',
    'Ledger: No connected Ledger device found',
    'DeviceDisconnectedWhileSendingError Device disconnected while sending',
    'OpenAppCommandError Unknown application name 6807 0x6807',
    'ActionRefusedError Action refused on device. 5501 0x5501',
    'Popup closed',
  ])('does not report the import failure %s', (message) => {
    expect(isExpectedDeviceImportError({ message, stack: '' })).toBe(true);
    expect(isExpectedDeviceImportError(new Error(message))).toBe(true);
  });

  test.each([
    'UnknownDeviceExchangeError Unknown error 6901 0x6901',
    'InvalidResponseFormatError getAppAndVersion: invalid response',
    'WebHidSendReportError Failed to write to the device',
    'Wallet import session expired.',
  ])('reports the import failure %s', (message) => {
    expect(isExpectedDeviceImportError({ message })).toBe(false);
  });

  test.each([{}, null, undefined, 'Ledger: Device disconnected'])(
    'reads only a message string (%p)',
    (error) => {
      expect(isExpectedDeviceImportError(error)).toBe(
        error === 'Ledger: Device disconnected'
      );
    }
  );

  test.each([
    [{ code: 'could-not-open' }, true],
    [{ code: 'communication' }, false],
    [{ message: 'Could not open device. BitBoxBridge not found.' }, false],
    [null, false],
  ])('isBitBox02OpenError(%p) is %s', (error, expected) => {
    expect(isBitBox02OpenError(error)).toBe(expected);
  });
});
