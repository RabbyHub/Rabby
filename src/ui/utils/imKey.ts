import { useEffect, useState } from 'react';
import { hasConnectedImKeyDevice } from '@/ui/utils';
import browser from 'webextension-polyfill';
import { imKeyUSBVendorId } from '@/constant';
import { t } from 'i18next';

const navigator = window.navigator as any;

export const useImKeyDeviceConnected = () => {
  const [connected, setConnected] = useState(false);

  const onConnect = async ({ device }) => {
    if (device.vendorId === imKeyUSBVendorId) {
      setConnected(true);
    }
  };

  const onDisconnect = ({ device }) => {
    if (device.vendorId === imKeyUSBVendorId) {
      setConnected(false);
    }
  };

  const detectDevice = async () => {
    hasConnectedImKeyDevice().then((state) => {
      setConnected(state);
    });
  };

  useEffect(() => {
    detectDevice();
    navigator.usb?.addEventListener('connect', onConnect);
    navigator.usb?.addEventListener('disconnect', onDisconnect);
    browser.windows.onFocusChanged.addListener(detectDevice);

    return () => {
      navigator.usb?.removeEventListener('connect', onConnect);
      navigator.usb?.removeEventListener('disconnect', onDisconnect);
      browser.windows.onFocusChanged.removeListener(detectDevice);
    };
  }, []);

  return connected;
};

const imKeyDevices = [
  {
    vendorId: imKeyUSBVendorId,
  },
];

async function requestImKeyDevice(): Promise<any> {
  // Without WebUSB there is no device to pick; fail instead of handing the
  // caller `undefined` as if one had been chosen.
  if (!navigator.usb) {
    throw new Error(t('background.keyring.onekey.webUSBUnavailable'));
  }
  return navigator.usb.requestDevice({
    filters: imKeyDevices,
  });
}
export async function getImKeyDevices(): Promise<any[]> {
  // Browsers without WebUSB (RABBY-49C) have no `navigator.usb`.
  if (!navigator.usb) return [];
  const devices = await navigator.usb.getDevices();
  return devices.filter((d) => d.vendorId === imKeyUSBVendorId);
}

export async function getImKeyFirstImKeyDevice(): Promise<any> {
  const existingDevices = await getImKeyDevices();
  if (existingDevices.length > 0) return existingDevices[0];
  return requestImKeyDevice();
}
