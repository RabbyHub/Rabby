import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type {
  TerminalHardwareDeviceInfo,
  TerminalHardwareErrorCode,
  TerminalSigningRequestView as RequestView,
} from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { TerminalDialog } from '@/ui/terminal/components/TerminalDialog';
import { useWallet } from '@/ui/utils/WalletContext';
import ConnectWiredSVG from 'ui/assets/approval/connect-wired.svg';
import ConnectWirelessSVG from 'ui/assets/approval/connect-wireless.svg';
import TxWarnSVG from '@/ui/assets/info-warn.svg';
import TxErrorSVG from '@/ui/assets/info-error.svg';
import LedgerSVG from 'ui/assets/walletlogo/ledger.svg';
import TrezorSVG from 'ui/assets/walletlogo/trezor.svg';
import OneKeySVG from 'ui/assets/walletlogo/onekey.svg';
import GridPlusSVG from 'ui/assets/walletlogo/gridplus.svg';
import BitBox02SVG from 'ui/assets/walletlogo/bitbox02.svg';
import ImKeySVG from 'ui/assets/walletlogo/imkey.svg';
import KeystoneSVG from 'ui/assets/walletlogo/keystone.svg';
import NgraveSVG from 'ui/assets/walletlogo/ngrave.svg';
import { Dots } from '@/ui/views/Approval/components/Popup/Dots';
import { HardwareQRSigner } from './HardwareQRSigner';

const LEDGER_TYPE = 'Ledger Hardware';
const TREZOR_TYPE = 'Trezor Hardware';
const ONEKEY_TYPE = 'Onekey Hardware';
const GRIDPLUS_TYPE = 'GridPlus Hardware';
const BITBOX02_TYPE = 'BitBox02 Hardware';
const IMKEY_TYPE = 'imKey Hardware';
const KEYSTONE_TYPE = 'QR Hardware Wallet Device';
const ONEKEY_WEBUSB_EVENT = 'ONEKEY_REQUEST_PERMISSION_WEBUSB';

const LEDGER_VENDOR_ID = 0x2c97;
const KEYSTONE_VENDOR_ID = 0x1209;
const KEYSTONE_PRODUCT_ID = 0x3001;

export type HardwareTransportKind = 'wired' | 'wireless' | 'qr';
export type HardwarePermissionType =
  | 'ledger'
  | 'onekey'
  | 'imkey'
  | 'keystone'
  | 'camera';

export interface HardwareDeviceDescriptor {
  keyringType: string;
  brandName: string;
  transport: HardwareTransportKind;
  permissionType?: Exclude<HardwarePermissionType, 'camera'>;
  icon: string;
}

export function describeHardwareDevice(
  device?: TerminalHardwareDeviceInfo
): HardwareDeviceDescriptor {
  const keyringType = device?.keyringType ?? '';
  switch (keyringType) {
    case LEDGER_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'Ledger',
        transport: 'wired',
        permissionType: 'ledger',
        icon: LedgerSVG,
      };
    case ONEKEY_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'OneKey',
        transport: 'wired',
        permissionType: 'onekey',
        icon: OneKeySVG,
      };
    case IMKEY_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'imKey',
        transport: 'wired',
        permissionType: 'imkey',
        icon: ImKeySVG,
      };
    case TREZOR_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'Trezor',
        transport: 'wired',
        icon: TrezorSVG,
      };
    case GRIDPLUS_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'GridPlus',
        transport: 'wireless',
        icon: GridPlusSVG,
      };
    case BITBOX02_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'BitBox02',
        transport: 'wired',
        icon: BitBox02SVG,
      };
    case KEYSTONE_TYPE: {
      const brandName = device?.brandName || 'Keystone';
      const isKeystone = brandName.toLowerCase() === 'keystone';
      return {
        keyringType,
        brandName,
        transport: 'qr',
        permissionType: isKeystone ? 'keystone' : undefined,
        icon: isKeystone ? KeystoneSVG : NgraveSVG,
      };
    }
    default:
      return {
        keyringType,
        brandName: device?.brandName || 'Hardware Wallet',
        transport: 'wired',
        icon: LedgerSVG,
      };
  }
}

export function openHardwarePermissionTab(type: HardwarePermissionType) {
  const route =
    type === 'camera'
      ? 'index.html#/request-permission?type=camera'
      : `index.html#/request-permission?type=${encodeURIComponent(
          type
        )}&from=approval`;
  const chromeGlobal = (globalThis as { chrome?: typeof chrome }).chrome;
  if (chromeGlobal?.tabs?.create && chromeGlobal?.runtime?.getURL) {
    void chromeGlobal.tabs.create({
      active: true,
      url: chromeGlobal.runtime.getURL(route),
    });
    return;
  }
  window.open(`./${route}`, '_blank', 'noopener,noreferrer');
}

/**
 * Matches production SignTypedData.tsx: Ledger typed-data signing may require an
 * active WebHID device permission requested directly inside the user click gesture.
 */
export async function requestLedgerHidGestureIfNeeded(request: RequestView) {
  if (
    request.signerKind !== 'hardware' ||
    request.executionMode !== 'live' ||
    request.hardwareDevice?.keyringType !== LEDGER_TYPE ||
    request.signingKind !== 'eth_signTypedData_v4' ||
    typeof navigator === 'undefined'
  ) {
    return;
  }
  const hid = (navigator as Navigator & {
    hid?: {
      getDevices(): Promise<Array<{ vendorId?: number }>>;
      requestDevice(opts: {
        filters: Array<{ vendorId: number }>;
      }): Promise<unknown>;
    };
  }).hid;
  if (!hid?.getDevices || !hid?.requestDevice) return;
  try {
    const existing = await hid.getDevices();
    if (existing.some((d) => d.vendorId === LEDGER_VENDOR_ID)) return;
    await hid.requestDevice({ filters: [{ vendorId: LEDGER_VENDOR_ID }] });
  } catch {
    // Ignore user dismissal or missing device; background signing reports status.
  }
}

function useKeystoneUsbConnected(enabled: boolean) {
  const [connected, setConnected] = useState(false);

  const probe = useCallback(async () => {
    if (!enabled || typeof navigator === 'undefined') return;
    const usb = (navigator as Navigator & {
      usb?: {
        getDevices(): Promise<Array<{ vendorId?: number; productId?: number }>>;
      };
    }).usb;
    if (!usb?.getDevices) return;
    try {
      const devices = await usb.getDevices();
      setConnected(
        devices.some(
          (d) =>
            d.vendorId === KEYSTONE_VENDOR_ID &&
            d.productId === KEYSTONE_PRODUCT_ID
        )
      );
    } catch {
      setConnected(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void probe();
    const usb = (navigator as Navigator & { usb?: EventTarget }).usb;
    const onChange = () => {
      void probe();
    };
    window.addEventListener('focus', onChange);
    usb?.addEventListener?.('connect', onChange);
    usb?.addEventListener?.('disconnect', onChange);
    return () => {
      window.removeEventListener('focus', onChange);
      usb?.removeEventListener?.('connect', onChange);
      usb?.removeEventListener?.('disconnect', onChange);
    };
  }, [enabled, probe]);

  return connected;
}

/**
 * Maps hardware error codes and raw SDK error strings to the exact production
 * copy used by LedgerHardwareWaiting, ImKeyHardwareWaiting, CommonWaiting, and
 * KeystoneWiredWaiting. Never suggests USB reconnection for non-connection errors.
 */
export function resolveProductionHardwareError(
  code: TerminalHardwareErrorCode | undefined,
  errorMessage: string | undefined,
  descriptor: HardwareDeviceDescriptor,
  t: TFunction
): {
  message: string;
  canReconnect: boolean;
} {
  const reconnectSupported = Boolean(
    descriptor.permissionType || descriptor.keyringType === GRIDPLUS_TYPE
  );

  if (code) {
    switch (code) {
      case 'ledger_locked':
        return {
          message: t('page.signFooterBar.ledger.unlockAlert'),
          canReconnect: false,
        };
      case 'ledger_blind_signing':
        return {
          message: t('page.signFooterBar.ledger.blindSigningDisabled'),
          canReconnect: false,
        };
      case 'ledger_blind_signing_or_clear_signing':
        return {
          message: t(
            'page.signFooterBar.ledger.blindSigningDisabledOrClearSigning'
          ),
          canReconnect: false,
        };
      case 'ledger_firmware':
        return {
          message: t('page.signFooterBar.ledger.updateFirmwareAlert'),
          canReconnect: false,
        };
      case 'device_rejected':
        return {
          message:
            descriptor.keyringType === LEDGER_TYPE
              ? t('page.signFooterBar.ledger.txRejectedByLedger')
              : descriptor.keyringType === KEYSTONE_TYPE
              ? t('page.signFooterBar.keystone.hardwareRejectError')
              : t('page.signFooterBar.ledger.txRejected'),
          canReconnect: false,
        };
      case 'onekey_permission':
      case 'device_disconnected':
        return {
          message: t('page.signFooterBar.ledger.notConnected'),
          canReconnect: reconnectSupported,
        };
      case 'keystone_locked':
      case 'keystone_password_error':
        return {
          message: t('page.signFooterBar.keystone.verifyPasswordError'),
          canReconnect: false,
        };
      case 'keystone_home_page':
        return {
          message: t(
            'page.signFooterBar.keystone.shouldOpenKeystoneHomePageError'
          ),
          canReconnect: false,
        };
      case 'keystone_mismatched_wallet':
        return {
          message: t('page.signFooterBar.keystone.mismatchedWalletError'),
          canReconnect: false,
        };
      case 'preparation_failed':
      case 'timeout':
      case 'unknown':
      default:
        break;
    }
  }

  if (errorMessage) {
    const lower = errorMessage.toLowerCase();
    if (descriptor.keyringType === LEDGER_TYPE) {
      if (
        ['0x5515', '0x6b0c', '0x650f'].some((c) => lower.includes(c)) ||
        lower.includes('devicelockederror') ||
        lower.includes('device is locked')
      ) {
        return {
          message: t('page.signFooterBar.ledger.unlockAlert'),
          canReconnect: false,
        };
      }
      if (lower.includes('please enable blind signing')) {
        return {
          message: t('page.signFooterBar.ledger.blindSigningDisabled'),
          canReconnect: false,
        };
      }
      if (lower.includes('0x6e00') || lower.includes('0x6b00')) {
        return {
          message: t('page.signFooterBar.ledger.updateFirmwareAlert'),
          canReconnect: false,
        };
      }
      if (lower.includes('0x6985')) {
        return {
          message: t('page.signFooterBar.ledger.txRejectedByLedger'),
          canReconnect: false,
        };
      }
    }
    if (
      lower.includes('disconnected') ||
      lower.includes('no connected') ||
      lower.includes('cannot be found') ||
      lower.includes('failed to open the device') ||
      lower.includes('connectionopeningerror') ||
      lower.includes('no onekey device found')
    ) {
      return {
        message: t('page.signFooterBar.ledger.notConnected'),
        canReconnect: reconnectSupported,
      };
    }
    return { message: errorMessage, canReconnect: false };
  }

  return {
    message: t('page.signFooterBar.keystone.shouldRetry'),
    canReconnect: false,
  };
}

export const HardwareSigningModal = ({
  request,
  busy = false,
  onCancelSigning,
  onReject,
  onRetry,
  onDismiss,
}: {
  request: RequestView;
  busy?: boolean;
  onCancelSigning: () => void;
  onReject: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const descriptor = describeHardwareDevice(request.hardwareDevice);
  const keystoneUsbConnected = useKeystoneUsbConnected(
    request.status === 'signing' &&
      descriptor.keyringType === KEYSTONE_TYPE &&
      descriptor.permissionType === 'keystone'
  );
  const [unlocking, setUnlocking] = useState(false);

  const isSigning = request.status === 'signing';
  const isBroadcasting = isSigning && request.hardwareStage === 'broadcasting';
  const canRetry =
    request.status === 'awaitingApproval' && Boolean(request.activeApproval);

  // Mirror production CommonWaiting: open OneKey WebUSB permission recovery when
  // background signals code 901 / REQUEST_PERMISSION_WEBUSB during signing.
  useEffect(() => {
    if (descriptor.keyringType !== ONEKEY_TYPE || !isSigning) return;
    const onRequestPermission = () => {
      openHardwarePermissionTab('onekey');
    };
    eventBus.addEventListener(ONEKEY_WEBUSB_EVENT, onRequestPermission);
    return () => {
      eventBus.removeEventListener(ONEKEY_WEBUSB_EVENT, onRequestPermission);
    };
  }, [descriptor.keyringType, isSigning]);

  const handleReconnect = useCallback(async () => {
    if (descriptor.keyringType === GRIDPLUS_TYPE) {
      if (unlocking || typeof wallet.requestKeyring !== 'function') return;
      setUnlocking(true);
      try {
        await wallet.requestKeyring(GRIDPLUS_TYPE, 'unlock', null);
      } catch {
        // Retry will report any remaining GridPlus error.
      } finally {
        setUnlocking(false);
      }
      return;
    }
    if (descriptor.permissionType) {
      openHardwarePermissionTab(descriptor.permissionType);
    }
  }, [descriptor.keyringType, descriptor.permissionType, unlocking, wallet]);

  const titleText = t('page.signFooterBar.qrcode.signWith', {
    brand: descriptor.brandName,
  });

  const handleClose = () => {
    if (isBroadcasting) return;
    if (isSigning) onCancelSigning();
    else onDismiss();
  };

  const resolvedError = !isSigning
    ? resolveProductionHardwareError(
        request.hardwareErrorCode ??
          (request.outcomeReason === 'deviceRejected'
            ? 'device_rejected'
            : undefined),
        request.hardwareError,
        descriptor,
        t
      )
    : undefined;

  return (
    <TerminalDialog
      title={titleText}
      header={
        <div className="flex min-w-0 items-center gap-8 py-12">
          <img
            src={descriptor.icon}
            alt=""
            className="h-20 w-20 shrink-0 rounded-full"
          />
          <h2 className="truncate text-term-body-16 font-bold text-term-title-1">
            {titleText}
          </h2>
        </div>
      }
      className="w-[410px]"
      onClose={handleClose}
    >
      {descriptor.transport === 'qr' && isSigning ? (
        <HardwareQRSigner
          request={request}
          brandName={descriptor.brandName}
          keystoneUsbConnected={keystoneUsbConnected}
          onCancel={onCancelSigning}
          onOpenPermission={openHardwarePermissionTab}
        />
      ) : isSigning ? (
        <div
          data-testid="terminal-hardware-waiting"
          className="flex flex-col items-center px-20 pt-16 pb-24 text-center"
        >
          <img
            src={
              descriptor.transport === 'wireless'
                ? ConnectWirelessSVG
                : ConnectWiredSVG
            }
            alt=""
            className="h-[140px] w-[140px]"
          />

          <div className="mt-20 flex items-center justify-center text-term-title-20 font-medium text-term-title-1">
            <span>
              {isBroadcasting
                ? t('page.signFooterBar.ledger.submitting')
                : t('page.signFooterBar.ledger.siging')}
            </span>
            <Dots />
          </div>

          {!isBroadcasting && (
            <button
              type="button"
              onClick={onCancelSigning}
              className="mt-24 cursor-pointer text-term-body-14 font-medium text-term-text-body underline hover:text-term-title-1"
            >
              {t('global.cancelButton')}
            </button>
          )}
        </div>
      ) : (
        <div
          data-testid="terminal-hardware-failed"
          className="flex flex-col items-center text-center"
        >
          <div className="flex flex-col items-center px-20 pt-24 pb-24">
            <div className="flex items-center justify-center gap-6 text-term-title-20 font-medium text-term-title-1">
              <img
                src={canRetry ? TxWarnSVG : TxErrorSVG}
                alt=""
                className="h-20 w-20 shrink-0"
              />
              <span>{t('page.signFooterBar.qrcode.txFailed')}</span>
            </div>

            {resolvedError?.message && (
              <p className="mt-12 max-h-[120px] w-full overflow-auto text-term-caption-2 text-term-text-foot break-words">
                {resolvedError.message}
              </p>
            )}

            {resolvedError?.canReconnect && (
              <button
                type="button"
                disabled={unlocking}
                onClick={() => void handleReconnect()}
                className="mt-12 cursor-pointer text-term-caption-2 font-medium text-term-brand-default underline hover:text-term-brand-4 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {unlocking
                  ? t('component.ConnectStatus.connecting')
                  : t('component.ConnectStatus.connect')}
              </button>
            )}
          </div>

          <div className="w-full border-t border-solid border-term-line px-20 py-16">
            {canRetry ? (
              <div className="grid grid-cols-2 gap-12">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onReject}
                  className="cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
                >
                  {t('global.cancelButton')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRetry}
                  className="cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4 disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40"
                >
                  {t('page.signFooterBar.resend')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onDismiss}
                className="w-full cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4"
              >
                {t('page.signFooterBar.iGotIt')}
              </button>
            )}
          </div>
        </div>
      )}
    </TerminalDialog>
  );
};
