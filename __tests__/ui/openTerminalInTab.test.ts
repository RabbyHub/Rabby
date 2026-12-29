const mockQuery = jest.fn();
const mockCreate = jest.fn();
const mockUpdateTab = jest.fn();
const mockUpdateWindow = jest.fn();
const mockGetURL = jest.fn(
  (path: string) => `chrome-extension://rabby/${path}`
);

jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    runtime: { getURL: (path: string) => mockGetURL(path) },
    tabs: {
      query: (...args: unknown[]) => mockQuery(...args),
      create: (...args: unknown[]) => mockCreate(...args),
      update: (...args: unknown[]) => mockUpdateTab(...args),
    },
    windows: {
      update: (...args: unknown[]) => mockUpdateWindow(...args),
    },
  },
}));

jest.mock('@/ui/utils/index', () => ({
  getUITypeName: () => 'notification',
}));
jest.mock('@/utils', () => ({
  getOriginFromUrl: jest.fn(),
}));
jest.mock('@/ui/component/Modal', () => () => null);
jest.mock('ui/assets/component/external-link-alert.svg', () => ({
  ReactComponent: () => null,
}));

import { openTerminalInTab } from '@/ui/utils/webapi';

describe('openTerminalInTab', () => {
  const originalClose = window.close;

  beforeEach(() => {
    jest.clearAllMocks();
    window.close = jest.fn();
    mockUpdateWindow.mockResolvedValue(undefined);
  });

  afterAll(() => {
    window.close = originalClose;
  });

  test('opens a new tab instead of overwriting an active Terminal tab when newTab is true', async () => {
    mockQuery.mockResolvedValue([{ id: 42, windowId: 7 }]);
    mockCreate.mockResolvedValue({ id: 99, windowId: 7 });

    await openTerminalInTab('/security/signatures?handoffId=abc', {
      newTab: true,
    });

    expect(mockUpdateTab).not.toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledWith({
      active: true,
      url:
        'chrome-extension://rabby/terminal.html#/security/signatures?handoffId=abc',
      windowId: 7,
    });
    expect(mockUpdateWindow).toHaveBeenCalledWith(7, { focused: true });
    expect(window.close).toHaveBeenCalled();
  });

  test('reuses and focuses an existing Terminal tab by default when newTab is not set', async () => {
    mockQuery.mockResolvedValue([{ id: 42, windowId: 7 }]);

    await openTerminalInTab();

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdateTab).toHaveBeenCalledWith(42, { active: true });
    expect(mockUpdateWindow).toHaveBeenCalledWith(7, { focused: true });
    expect(window.close).toHaveBeenCalled();
  });
});
