jest.mock('@keystonehq/hw-transport-usb', () => ({
  keystoneUSBVendorId: 0x1209,
  keystoneUSBProductId: 0x3001,
  StatusCode: {},
}));
jest.mock('antd', () => ({ message: { error: jest.fn() } }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    windows: {
      onFocusChanged: { addListener: jest.fn(), removeListener: jest.fn() },
    },
  },
}));

import { hasConnectedKeystoneDevice } from '@/ui/utils/keystone';

const keystone = { vendorId: 0x1209, productId: 0x3001 };
const other = { vendorId: 0x1209, productId: 0x0001 };

describe('hasConnectedKeystoneDevice', () => {
  const usb = { getDevices: jest.fn() };
  const original = Object.getOwnPropertyDescriptor(navigator, 'usb');
  beforeEach(() => {
    jest.resetAllMocks();
    Object.defineProperty(navigator, 'usb', { configurable: true, value: usb });
  });
  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'usb', original);
    else Reflect.deleteProperty(navigator, 'usb');
  });

  it('finds an authorized Keystone', async () => {
    usb.getDevices.mockResolvedValue([other, keystone]);
    await expect(hasConnectedKeystoneDevice()).resolves.toBe(true);
  });

  it('ignores other USB devices', async () => {
    usb.getDevices.mockResolvedValue([other]);
    await expect(hasConnectedKeystoneDevice()).resolves.toBe(false);
  });

  // Same failure as RABBY-49C: `navigator.usb` is undefined without WebUSB.
  it('reports no device in a browser without WebUSB', async () => {
    Reflect.deleteProperty(navigator, 'usb');
    await expect(hasConnectedKeystoneDevice()).resolves.toBe(false);
  });
});
