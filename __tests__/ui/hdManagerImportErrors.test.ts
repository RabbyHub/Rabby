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
import { isTrezorImportCancellation } from '@/ui/views/HDManager/importErrors';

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

    test('reports other Trezor failures', async () => {
      await renderWithError(TrezorManager, new Error('Device_InvalidState'));
      expect(mockCaptureException).toHaveBeenCalledWith(
        'TrezorManager: Device_InvalidState'
      );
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
});
