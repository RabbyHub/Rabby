import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { KeystoneConnect } from '@/ui/views/ImportHardware/KeystoneConnect';

const mockNavigate = jest.fn();
const mockReaderRender = jest.fn();
const mockWallet = {
  checkQRHardwareAllowImport: jest.fn(),
  initQRHardware: jest.fn(),
  requestKeyring: jest.fn(),
  clearPageStateCache: jest.fn(),
};
jest.mock('ui/utils', () => ({ useWallet: () => mockWallet }));
jest.mock('react-router', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams()],
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('consts', () => ({
  HARDWARE_KEYRING_TYPES: { Keystone: { type: 'QR Hardware Wallet Device' } },
  WALLET_BRAND_CONTENT: {
    Keystone: { brand: 'Keystone', name: 'Keystone', image: '' },
  },
  WALLET_BRAND_TYPES: { KEYSTONE: 'Keystone' },
}));
jest.mock('antd', () => ({
  Form: { useForm: () => [{}] },
  Modal: { error: jest.fn() },
  Button: () => null,
}));
jest.mock('@/ui/component/PillsSwitch', () => ({
  __esModule: true,
  default: ({ options, onTabChange }) =>
    options.map((option) =>
      createElement(
        'button',
        { key: option.key, onClick: () => onTabChange(option.key) },
        option.label
      )
    ),
}));
jest.mock('ui/component/QRCodeReader', () => ({
  __esModule: true,
  default: (props) => {
    mockReaderRender(props);
    return null;
  },
}));
jest.mock('@/ui/component/Progress', () => () => null);
jest.mock('ui/views/QRCodeCheckerDetail', () => () => null);
jest.mock('@sentry/browser', () => ({ captureException: jest.fn() }));
jest.mock('@ngraveio/bc-ur', () => ({ URDecoder: jest.fn() }));

// With lazy routes, navigate() leaves the current page mounted until the next
// page's chunk loads. A Keystone keyring that already holds accounts sends the
// page straight to address selection; if the scanner mounts in that gap, the
// camera opens after its video element is gone.
describe('KeystoneConnect QR redirect', () => {
  let root: Root;
  let container: HTMLDivElement;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });
  beforeEach(() => {
    jest.clearAllMocks();
    mockWallet.checkQRHardwareAllowImport.mockResolvedValue({ allowed: true });
    mockWallet.initQRHardware.mockResolvedValue(null);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(createElement(KeystoneConnect)));
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const openQRCodeTab = async (ready: boolean) => {
    mockWallet.requestKeyring.mockImplementation(async (_type, method) =>
      method === 'isReady' ? ready : [{ address: '0x1' }]
    );
    const qrButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'QR code'
    )!;
    await act(async () => {
      qrButton.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  it('goes to address selection without opening the scanner', async () => {
    await openQRCodeTab(true);
    expect(mockNavigate).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/import/select-address' }),
      expect.anything()
    );
    expect(mockReaderRender).not.toHaveBeenCalled();
  });

  it('opens the scanner when the keyring is not synced yet', async () => {
    await openQRCodeTab(false);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReaderRender).toHaveBeenCalled();
  });
});
