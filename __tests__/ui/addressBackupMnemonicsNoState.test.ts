import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import AddressBackupMnemonics from '@/ui/views/AddressBackup/Mnemonics';

// Back, forward and reload drop location state, and the desktop backup modal
// can be opened from its query string alone. The page then has no mnemonic and
// must ask for the password again instead of crashing.

const mockNavigate = jest.fn();
const mockLocation: { state: unknown } = { state: null };
const mockAuthenticationModal = jest.fn();
const mockWallet = { getMnemonics: jest.fn() };
const mockCurrentAccount = { address: '0xabc', type: 'HD Key Tree' };

jest.mock('react-router', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => mockLocation,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('antd', () => ({
  Button: ({ children, onClick }: any) =>
    React.createElement('button', { onClick }, children),
  message: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@ant-design/icons', () => ({ InfoCircleOutlined: () => null }));
jest.mock('@/constant', () => ({ KEYRING_TYPE: { HdKeyring: 'HD Key Tree' } }));
jest.mock('@/ui/utils', () => ({ useWallet: () => mockWallet }));
jest.mock('@/ui/utils/clipboard', () => ({ copyTextToClipboard: jest.fn() }));
jest.mock('@/ui/component', () => ({ Popup: { open: jest.fn() } }));
jest.mock('@/ui/component/AuthenticationModal', () => ({
  __esModule: true,
  default: (options: unknown) => mockAuthenticationModal(options),
}));
jest.mock('@/ui/component/WordsMatrix', () => ({
  __esModule: true,
  default: ({ words }: { words: string[] }) =>
    React.createElement('p', { 'data-words': true }, words.join(' ')),
}));
jest.mock('@/ui/component/ThemeMode/ThemeIcon', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('qrcode.react', () => ({ __esModule: true, default: () => null }));
jest.mock('@/ui/views/AddressBackup/Slip39TextAreaContainer', () => ({
  Slip39TextareaContainer: () => null,
}));
jest.mock('@/ui/hooks/usePopupContainer', () => ({
  usePopupContainer: () => ({ getContainer: undefined }),
}));
jest.mock('@/ui/hooks/backgroundState/useAccount', () => ({
  useCurrentAccount: () => mockCurrentAccount,
}));
jest.mock('@/ui/hooks/useEnterPassphraseModal', () => ({
  useEnterPassphraseModal: () => jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/ui/utils/useCheckSeedPhraseBackup', () => ({
  useCheckSeedPhraseBackup: () => ({ runCheckBackup: jest.fn() }),
}));
jest.mock('@/ui/hooks/useScreenshotContextMenuVisible', () => ({
  useHideScreenshotContextMenu: () => undefined,
}));

describe('seed phrase backup page without location state', () => {
  let root: Root;
  let container: HTMLDivElement;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  const render = (props: { isInModal?: boolean; onClose?(): void } = {}) =>
    act(() => {
      root.render(React.createElement(AddressBackupMnemonics, props));
    });
  const shownWords = () =>
    container.querySelector('[data-words]')?.textContent || '';
  const passwordPrompt = () => mockAuthenticationModal.mock.calls[0][0];

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });
  beforeEach(() => {
    jest.clearAllMocks();
    mockLocation.state = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('asks for the password and then shows the current account seed phrase', async () => {
    mockWallet.getMnemonics.mockResolvedValue('alpha beta gamma');
    render();

    expect(mockAuthenticationModal).toHaveBeenCalledTimes(1);
    expect(shownWords()).not.toContain('alpha');

    await act(() => passwordPrompt().validationHandler('password'));

    expect(mockWallet.getMnemonics).toHaveBeenCalledWith('password', '0xabc');
    expect(shownWords()).toBe('alpha beta gamma');
  });

  it('goes back when the password prompt is cancelled', () => {
    render();

    act(() => passwordPrompt().onCancel());

    expect(mockNavigate).toHaveBeenCalledWith(-1);
  });

  it('closes the desktop modal when the password prompt is cancelled', () => {
    const onClose = jest.fn();
    render({ isInModal: true, onClose });

    act(() => passwordPrompt().onCancel());

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows the seed phrase it was navigated with without asking again', () => {
    mockLocation.state = { data: 'alpha beta gamma' };
    render();

    expect(mockAuthenticationModal).not.toHaveBeenCalled();
    expect(shownWords()).toBe('alpha beta gamma');
  });
});
