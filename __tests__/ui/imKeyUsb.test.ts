import { imKeyUSBVendorId } from '@/constant';
import { getImKeyDevices, getImKeyFirstImKeyDevice } from '@/ui/utils/imKey';

jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('@/ui/utils', () => ({ hasConnectedImKeyDevice: jest.fn() }));

const imKey = { vendorId: imKeyUSBVendorId, productId: 1 };
const other = { vendorId: imKeyUSBVendorId + 1, productId: 1 };

describe('imKey USB device selection', () => {
  const usb = { getDevices: jest.fn(), requestDevice: jest.fn() };
  const original = Object.getOwnPropertyDescriptor(navigator, 'usb');
  beforeEach(() => {
    jest.resetAllMocks();
    Object.defineProperty(navigator, 'usb', { configurable: true, value: usb });
  });
  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'usb', original);
    else Reflect.deleteProperty(navigator, 'usb');
  });

  it('returns the authorized imKey devices and skips the picker', async () => {
    usb.getDevices.mockResolvedValue([other, imKey]);
    await expect(getImKeyDevices()).resolves.toEqual([imKey]);
    await expect(getImKeyFirstImKeyDevice()).resolves.toBe(imKey);
    expect(usb.requestDevice).not.toHaveBeenCalled();
  });

  it('asks the browser picker when no imKey is authorized', async () => {
    usb.getDevices.mockResolvedValue([other]);
    usb.requestDevice.mockResolvedValue(imKey);
    await expect(getImKeyFirstImKeyDevice()).resolves.toBe(imKey);
    expect(usb.requestDevice).toHaveBeenCalledWith({
      filters: [{ vendorId: imKeyUSBVendorId }],
    });
  });

  // RABBY-49C: `navigator.usb` is undefined in browsers without WebUSB.
  it('finds no device without WebUSB and fails a device request', async () => {
    Reflect.deleteProperty(navigator, 'usb');
    await expect(getImKeyDevices()).resolves.toEqual([]);
    await expect(getImKeyFirstImKeyDevice()).rejects.toThrow(
      'webUSBUnavailable'
    );
  });
});
