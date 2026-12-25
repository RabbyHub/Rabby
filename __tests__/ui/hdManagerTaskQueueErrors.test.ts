import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

const mockCaptureException = jest.fn();
const mockMessageError = jest.fn();
const mockNavigate = jest.fn();
jest.mock('@sentry/browser', () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-router', () => ({ useNavigate: () => mockNavigate }));
jest.mock('antd', () => ({
  message: { error: (...args: unknown[]) => mockMessageError(...args) },
}));
jest.mock('@/ui/utils', () => ({
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
  useWallet: () => ({}),
}));
jest.mock('@/ui/state/importMnemonics', () => ({
  useImportMnemonicsStore: { getState: () => ({}) },
}));
jest.mock('@/ui/views/HDManager/accountInfo', () => ({
  getAccountInfoLoader: () => () => undefined,
}));
// p-queue ships as ESM only; this stand-in runs tasks in order and emits
// 'error' for a failed one, which is what the task queue listens to.
jest.mock('p-queue', () => {
  const { EventEmitter } = jest.requireActual('events');
  return class extends EventEmitter {
    add(task: () => Promise<unknown>) {
      return task().catch((error) => {
        this.emit('error', error);
      });
    }
    clear() {}
  };
});

import {
  HDManagerStateContext,
  HDManagerStateProvider,
} from '@/ui/views/HDManager/utils';

describe('HDManager task queue error reporting (RABBY-3XW)', () => {
  let root: Root;
  let createTask: (task: () => Promise<unknown>) => Promise<unknown>;

  const Capture = () => {
    createTask = React.useContext(HDManagerStateContext).createTask;
    return null;
  };

  const failTask = async (error: unknown) => {
    await act(async () => {
      await createTask(() => Promise.reject(error));
    });
  };

  beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    root = createRoot(document.createElement('div'));
    await act(async () => {
      root.render(
        React.createElement(
          HDManagerStateProvider,
          { keyringId: 1, keyring: 'Ledger Hardware' },
          React.createElement(Capture)
        )
      );
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    jest.restoreAllMocks();
  });

  test('does not report a locked device, but still tells the user', async () => {
    await failTask({ message: 'Ledger: Device is locked 0x5515', stack: '' });
    expect(mockCaptureException).not.toHaveBeenCalled();
    expect(mockMessageError).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(-1);
  });

  test('reports an unknown device error', async () => {
    const error = {
      message: 'UnknownDeviceExchangeError Unknown error 6901 0x6901',
      stack: '',
    };
    await failTask(error);
    expect(mockCaptureException).toHaveBeenCalledWith(error);
    expect(mockMessageError).toHaveBeenCalledTimes(1);
  });
});
