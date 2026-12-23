import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  TerminalHardwareDeviceInfo,
  TerminalHardwareErrorCode,
  TerminalSigningRequestView as RequestView,
} from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { TerminalDialog } from '@/ui/terminal/components/TerminalDialog';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import { HardwareQRSigner } from './HardwareQRSigner';

const key = 'page.terminal.security.signaturesPage.hardwareUi';

const LEDGER_TYPE = 'Ledger Hardware';
const TREZOR_TYPE = 'Trezor Hardware';
const ONEKEY_TYPE = 'Onekey Hardware';
const GRIDPLUS_TYPE = 'GridPlus Hardware';
const BITBOX02_TYPE = 'BitBox02 Hardware';
const IMKEY_TYPE = 'imKey Hardware';
const KEYSTONE_TYPE = 'QR Hardware Wallet Device';
const ONEKEY_WEBUSB_EVENT = 'ONEKEY_REQUEST_PERMISSION_WEBUSB';

const LEDGER_VENDOR_ID = 0x2c97;
const IMKEY_VENDOR_ID = 0x096e;
const KEYSTONE_VENDOR_ID = 0x1209;
const KEYSTONE_PRODUCT_ID = 0x3001;
const ONEKEY_USB_FILTERS = [
  { vendorId: 0x1209, productId: 0x53c0 },
  { vendorId: 0x1209, productId: 0x53c1 },
  { vendorId: 0x1209, productId: 0x4f4a },
  { vendorId: 0x1209, productId: 0x4f4b },
  { vendorId: 0x1209, productId: 0x4f4c },
];

export type HardwareTransportKind = 'usb' | 'bridge' | 'wireless' | 'qr';
export type HardwarePermissionType =
  | 'ledger'
  | 'onekey'
  | 'imkey'
  | 'keystone'
  | 'camera';

export type HardwareTipKey =
  | 'tipLedger'
  | 'tipOneKey'
  | 'tipImKey'
  | 'tipTrezor'
  | 'tipGridPlus'
  | 'tipBitBox02'
  | 'tipQr'
  | 'tipGeneric';

export type HardwareErrorHintKey =
  | 'errorLedgerLocked'
  | 'errorLedgerBlindSigning'
  | 'errorLedgerBlindSigningOrClearSigning'
  | 'errorLedgerFirmware'
  | 'errorOneKeyPermission'
  | 'errorKeystoneLocked'
  | 'errorKeystoneHomePage'
  | 'errorKeystoneMismatchedWallet'
  | 'errorKeystonePassword'
  | 'errorDeviceRejected'
  | 'errorDisconnected'
  | 'errorPreparationFailed'
  | 'errorTimeout';

export interface HardwareDeviceDescriptor {
  keyringType: string;
  brandName: string;
  transport: HardwareTransportKind;
  permissionType?: Exclude<HardwarePermissionType, 'camera'>;
  tipKey: HardwareTipKey;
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
        transport: 'usb',
        permissionType: 'ledger',
        tipKey: 'tipLedger',
      };
    case ONEKEY_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'OneKey',
        transport: 'usb',
        permissionType: 'onekey',
        tipKey: 'tipOneKey',
      };
    case IMKEY_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'imKey',
        transport: 'usb',
        permissionType: 'imkey',
        tipKey: 'tipImKey',
      };
    case TREZOR_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'Trezor',
        transport: 'bridge',
        tipKey: 'tipTrezor',
      };
    case GRIDPLUS_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'GridPlus',
        transport: 'wireless',
        tipKey: 'tipGridPlus',
      };
    case BITBOX02_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'BitBox02',
        transport: 'bridge',
        tipKey: 'tipBitBox02',
      };
    case KEYSTONE_TYPE:
      return {
        keyringType,
        brandName: device?.brandName || 'Keystone',
        transport: 'qr',
        permissionType:
          (device?.brandName || 'Keystone').toLowerCase() === 'keystone'
            ? 'keystone'
            : undefined,
        tipKey: 'tipQr',
      };
    default:
      return {
        keyringType,
        brandName: device?.brandName || 'Hardware Wallet',
        transport: 'usb',
        tipKey: 'tipGeneric',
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

type UsbDeviceLike = {
  vendorId?: number;
  productId?: number;
  manufacturerName?: string;
  productName?: string;
};

function isLikelyTrezorDevice(device: UsbDeviceLike): boolean {
  const name = `${device.manufacturerName || ''} ${
    device.productName || ''
  }`.toLowerCase();
  return name.includes('trezor') || name.includes('satoshilabs');
}

async function detectUsbOrHidConnected(
  keyringType: string
): Promise<'connected' | 'disconnected' | 'unknown'> {
  if (typeof navigator === 'undefined') return 'unknown';
  const nav = navigator as Navigator & {
    hid?: {
      getDevices(): Promise<UsbDeviceLike[]>;
    };
    usb?: {
      getDevices(): Promise<UsbDeviceLike[]>;
    };
  };
  try {
    if (keyringType === LEDGER_TYPE) {
      if (!nav.hid?.getDevices) return 'unknown';
      const devices = await nav.hid.getDevices();
      return devices.some((d) => d.vendorId === LEDGER_VENDOR_ID)
        ? 'connected'
        : 'disconnected';
    }
    if (keyringType === ONEKEY_TYPE) {
      if (!nav.usb?.getDevices) return 'unknown';
      const devices = await nav.usb.getDevices();
      return devices.some(
        (d) =>
          ONEKEY_USB_FILTERS.some(
            (f) => f.vendorId === d.vendorId && f.productId === d.productId
          ) && !isLikelyTrezorDevice(d)
      )
        ? 'connected'
        : 'disconnected';
    }
    if (keyringType === IMKEY_TYPE) {
      if (!nav.usb?.getDevices) return 'unknown';
      const devices = await nav.usb.getDevices();
      return devices.some((d) => d.vendorId === IMKEY_VENDOR_ID)
        ? 'connected'
        : 'disconnected';
    }
    if (keyringType === KEYSTONE_TYPE) {
      if (!nav.usb?.getDevices) return 'unknown';
      const devices = await nav.usb.getDevices();
      return devices.some(
        (d) =>
          d.vendorId === KEYSTONE_VENDOR_ID &&
          d.productId === KEYSTONE_PRODUCT_ID
      )
        ? 'connected'
        : 'disconnected';
    }
  } catch {
    return 'unknown';
  }
  return 'unknown';
}

export function useHardwareConnection(
  descriptor: HardwareDeviceDescriptor,
  enabled: boolean
) {
  const wallet = useWallet();
  const [status, setStatus] = useState<
    'connected' | 'disconnected' | 'unknown'
  >('unknown');
  const [unlocking, setUnlocking] = useState(false);
  const [connectError, setConnectError] = useState<string>();

  const probe = useCallback(async () => {
    if (!enabled) return;
    if (descriptor.keyringType === GRIDPLUS_TYPE) {
      if (typeof wallet.gridPlusIsConnect !== 'function') {
        setStatus('unknown');
        return;
      }
      try {
        const connected = await wallet.gridPlusIsConnect();
        setStatus(connected ? 'connected' : 'disconnected');
      } catch {
        setStatus('unknown');
      }
      return;
    }
    if (
      descriptor.keyringType === LEDGER_TYPE ||
      descriptor.keyringType === ONEKEY_TYPE ||
      descriptor.keyringType === IMKEY_TYPE ||
      (descriptor.keyringType === KEYSTONE_TYPE &&
        descriptor.permissionType === 'keystone')
    ) {
      setStatus(await detectUsbOrHidConnected(descriptor.keyringType));
      return;
    }
    setStatus('unknown');
  }, [descriptor.keyringType, descriptor.permissionType, enabled, wallet]);

  useEffect(() => {
    if (!enabled) return;
    void probe();
    const nav = navigator as Navigator & {
      hid?: EventTarget;
      usb?: EventTarget;
    };
    const onChange = () => {
      void probe();
    };
    window.addEventListener('focus', onChange);
    nav.hid?.addEventListener?.('connect', onChange);
    nav.hid?.addEventListener?.('disconnect', onChange);
    nav.usb?.addEventListener?.('connect', onChange);
    nav.usb?.addEventListener?.('disconnect', onChange);
    const interval =
      descriptor.keyringType === GRIDPLUS_TYPE ||
      descriptor.keyringType === ONEKEY_TYPE
        ? window.setInterval(onChange, 2500)
        : undefined;
    return () => {
      window.removeEventListener('focus', onChange);
      nav.hid?.removeEventListener?.('connect', onChange);
      nav.hid?.removeEventListener?.('disconnect', onChange);
      nav.usb?.removeEventListener?.('connect', onChange);
      nav.usb?.removeEventListener?.('disconnect', onChange);
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [descriptor.keyringType, enabled, probe]);

  const connect = useCallback(async () => {
    setConnectError(undefined);
    if (descriptor.keyringType === GRIDPLUS_TYPE) {
      if (unlocking || typeof wallet.requestKeyring !== 'function') return;
      setUnlocking(true);
      try {
        await wallet.requestKeyring(GRIDPLUS_TYPE, 'unlock', null);
        await probe();
      } catch (error: unknown) {
        setConnectError(
          error instanceof Error && error.message
            ? error.message
            : 'Could not unlock GridPlus'
        );
      } finally {
        setUnlocking(false);
      }
      return;
    }
    if (descriptor.permissionType) {
      openHardwarePermissionTab(descriptor.permissionType);
    }
  }, [
    descriptor.keyringType,
    descriptor.permissionType,
    probe,
    unlocking,
    wallet,
  ]);

  return { status, unlocking, connectError, connect };
}

export function resolveHardwareErrorHint(
  code: TerminalHardwareErrorCode | undefined,
  errorMessage: string | undefined,
  descriptor: HardwareDeviceDescriptor
): {
  hintKey?: HardwareErrorHintKey;
  canReconnect: boolean;
} {
  if (code) {
    switch (code) {
      case 'ledger_locked':
        return { hintKey: 'errorLedgerLocked', canReconnect: false };
      case 'ledger_blind_signing':
        return { hintKey: 'errorLedgerBlindSigning', canReconnect: false };
      case 'ledger_blind_signing_or_clear_signing':
        return {
          hintKey: 'errorLedgerBlindSigningOrClearSigning',
          canReconnect: false,
        };
      case 'ledger_firmware':
        return { hintKey: 'errorLedgerFirmware', canReconnect: false };
      case 'onekey_permission':
        return {
          hintKey: 'errorOneKeyPermission',
          canReconnect: Boolean(descriptor.permissionType),
        };
      case 'keystone_locked':
        return { hintKey: 'errorKeystoneLocked', canReconnect: false };
      case 'keystone_home_page':
        return { hintKey: 'errorKeystoneHomePage', canReconnect: false };
      case 'keystone_mismatched_wallet':
        return {
          hintKey: 'errorKeystoneMismatchedWallet',
          canReconnect: false,
        };
      case 'keystone_password_error':
        return { hintKey: 'errorKeystonePassword', canReconnect: false };
      case 'device_rejected':
        return { hintKey: 'errorDeviceRejected', canReconnect: false };
      case 'device_disconnected':
        return {
          hintKey: 'errorDisconnected',
          canReconnect: Boolean(descriptor.permissionType),
        };
      case 'preparation_failed':
        return { hintKey: 'errorPreparationFailed', canReconnect: false };
      case 'timeout':
        return { hintKey: 'errorTimeout', canReconnect: false };
      default:
        break;
    }
  }
  if (!errorMessage) return { canReconnect: false };
  const lower = errorMessage.toLowerCase();
  if (descriptor.keyringType === LEDGER_TYPE) {
    if (
      ['0x5515', '0x6b0c', '0x650f'].some((c) => lower.includes(c)) ||
      lower.includes('devicelockederror') ||
      lower.includes('device is locked')
    ) {
      return { hintKey: 'errorLedgerLocked', canReconnect: false };
    }
    if (lower.includes('please enable blind signing')) {
      return { hintKey: 'errorLedgerBlindSigning', canReconnect: false };
    }
    if (lower.includes('0x6e00') || lower.includes('0x6b00')) {
      return { hintKey: 'errorLedgerFirmware', canReconnect: false };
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
      hintKey: 'errorDisconnected',
      canReconnect: Boolean(descriptor.permissionType),
    };
  }
  return { canReconnect: Boolean(descriptor.permissionType) };
}

const HardwareGlyph = ({ transport }: { transport: HardwareTransportKind }) =>
  transport === 'qr' ? (
    <svg
      viewBox="0 0 16 16"
      className="h-16 w-16 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      <rect x="2.5" y="2.5" width="4" height="4" rx="0.8" />
      <rect x="9.5" y="2.5" width="4" height="4" rx="0.8" />
      <rect x="2.5" y="9.5" width="4" height="4" rx="0.8" />
      <path d="M9.5 9.5h2v2h-2zM13.5 9.5v4h-2" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 16 16"
      className="h-16 w-16 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="2.2" width="8" height="11.6" rx="1.8" />
      <path d="M6.5 5h3M8 11.2h.01" />
    </svg>
  );

const WaitingSpinner = () => (
  <svg
    viewBox="0 0 24 24"
    className="h-24 w-24 shrink-0 motion-safe:animate-spin"
    fill="none"
    aria-hidden="true"
  >
    <circle
      cx="12"
      cy="12"
      r="9"
      stroke="currentColor"
      strokeOpacity="0.22"
      strokeWidth="2.5"
    />
    <path
      d="M21 12a9 9 0 0 0-9-9"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
  </svg>
);

export const HardwarePreSignBanner = ({
  request,
}: {
  request: RequestView;
}) => {
  const { t } = useTranslation();
  const descriptor = describeHardwareDevice(request.hardwareDevice);
  const { status, unlocking, connectError, connect } = useHardwareConnection(
    descriptor,
    request.signerKind === 'hardware' && request.executionMode === 'live'
  );

  const showConnectButton =
    (descriptor.transport === 'usb' &&
      descriptor.permissionType &&
      status !== 'connected') ||
    (descriptor.keyringType === GRIDPLUS_TYPE && status !== 'connected');

  const statusLabel =
    descriptor.transport === 'qr'
      ? status === 'connected'
        ? t(`${key}.statusUsbOrQr`)
        : t(`${key}.statusQr`)
      : status === 'connected'
      ? t(`${key}.statusConnected`)
      : status === 'disconnected'
      ? t(`${key}.statusDisconnected`)
      : undefined;

  const hasRetryError = Boolean(
    request.hardwareErrorCode || request.hardwareError
  );
  const { hintKey, canReconnect } = hasRetryError
    ? resolveHardwareErrorHint(
        request.hardwareErrorCode,
        request.hardwareError,
        descriptor
      )
    : { hintKey: undefined, canReconnect: false };

  return (
    <div
      data-testid="terminal-hardware-presign"
      className="flex flex-col gap-6 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10 text-term-caption-1"
    >
      <div className="flex items-center justify-between gap-8">
        <span className="inline-flex min-w-0 items-center gap-6 font-bold text-term-title-1">
          <span className="flex h-22 w-22 shrink-0 items-center justify-center rounded-[6px] bg-term-brand-1 text-term-brand-default">
            <HardwareGlyph transport={descriptor.transport} />
          </span>
          <span className="truncate">{descriptor.brandName}</span>
        </span>

        <div className="flex shrink-0 items-center gap-8">
          {statusLabel && (
            <span
              className={cn(
                'inline-flex items-center gap-4 text-term-caption-1 font-medium',
                status === 'connected'
                  ? 'text-term-green-default'
                  : status === 'disconnected'
                  ? 'text-term-orange-default'
                  : 'text-term-text-foot'
              )}
            >
              <span
                className={cn(
                  'h-6 w-6 rounded-full',
                  status === 'connected'
                    ? 'bg-term-green-default'
                    : status === 'disconnected'
                    ? 'bg-term-orange-default'
                    : 'bg-term-brand-default'
                )}
              />
              <span>{statusLabel}</span>
            </span>
          )}
          {showConnectButton && (
            <button
              type="button"
              disabled={unlocking}
              onClick={() => void connect()}
              className="cursor-pointer rounded-[6px] bg-term-brand-2 px-8 py-4 text-term-caption-1 font-medium text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {unlocking ? t(`${key}.connecting`) : t(`${key}.connectDevice`)}
            </button>
          )}
        </div>
      </div>

      {hasRetryError ? (
        <div
          role="alert"
          data-testid="terminal-hardware-retry-hint"
          className="flex flex-col gap-6 rounded-term-element border border-solid border-term-orange-bg-2 bg-term-orange-bg-1 px-10 py-8 text-term-caption-1 text-term-orange-default"
        >
          <span>
            {hintKey
              ? t(`${key}.${hintKey}`, { brand: descriptor.brandName })
              : request.hardwareError}
          </span>
          {canReconnect && descriptor.permissionType && (
            <button
              type="button"
              onClick={() =>
                openHardwarePermissionTab(descriptor.permissionType!)
              }
              className="self-start cursor-pointer rounded-[6px] bg-term-brand-2 px-8 py-4 text-term-caption-1 font-medium text-term-brand-default hover:bg-term-brand-1"
            >
              {t(`${key}.grantUsbPermission`)}
            </button>
          )}
        </div>
      ) : (
        <p className="text-term-caption-1 text-term-text-foot">
          {t(`${key}.${descriptor.tipKey}`, { brand: descriptor.brandName })}
        </p>
      )}

      {connectError && (
        <p role="alert" className="text-term-caption-1 text-term-red-default">
          {connectError}
        </p>
      )}
    </div>
  );
};

export const HardwareOutcomeNotice = ({
  request,
}: {
  request: RequestView;
}) => {
  const { t } = useTranslation();
  if (
    request.signerKind !== 'hardware' ||
    (!request.hardwareErrorCode && !request.hardwareError)
  )
    return null;
  const descriptor = describeHardwareDevice(request.hardwareDevice);
  const { hintKey, canReconnect } = resolveHardwareErrorHint(
    request.hardwareErrorCode,
    request.hardwareError,
    descriptor
  );

  return (
    <div
      data-testid="terminal-hardware-error"
      className="mt-8 flex w-full flex-col items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 py-10 text-center text-term-caption-1"
    >
      <p className="text-term-text-body">
        {hintKey
          ? t(`${key}.${hintKey}`, { brand: descriptor.brandName })
          : request.hardwareError}
      </p>
      {canReconnect && descriptor.permissionType && (
        <button
          type="button"
          onClick={() => openHardwarePermissionTab(descriptor.permissionType!)}
          className="cursor-pointer rounded-[6px] bg-term-brand-2 px-10 py-4 text-term-caption-1 font-medium text-term-brand-default hover:bg-term-brand-1"
        >
          {t(`${key}.grantUsbPermission`)}
        </button>
      )}
    </div>
  );
};

export const HardwareSigningModal = ({
  request,
  onCancel,
}: {
  request: RequestView;
  onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const descriptor = describeHardwareDevice(request.hardwareDevice);
  const { status, unlocking, connectError, connect } = useHardwareConnection(
    descriptor,
    request.status === 'signing' && request.signerKind === 'hardware'
  );
  const [oneKeyPermissionRequested, setOneKeyPermissionRequested] = useState(
    false
  );
  const canCancel = request.hardwareStage !== 'broadcasting';

  // Mirror production CommonWaiting: open OneKey WebUSB permission recovery when
  // background signals code 901 / REQUEST_PERMISSION_WEBUSB during signing.
  useEffect(() => {
    if (
      descriptor.keyringType !== ONEKEY_TYPE ||
      request.status !== 'signing'
    ) {
      return;
    }
    const onRequestPermission = () => {
      setOneKeyPermissionRequested(true);
      openHardwarePermissionTab('onekey');
    };
    eventBus.addEventListener(ONEKEY_WEBUSB_EVENT, onRequestPermission);
    return () => {
      eventBus.removeEventListener(ONEKEY_WEBUSB_EVENT, onRequestPermission);
    };
  }, [descriptor.keyringType, request.status]);

  const stageTitle =
    request.hardwareStage === 'broadcasting'
      ? t(`${key}.stageBroadcasting`)
      : request.hardwareStage === 'connecting'
      ? t(`${key}.stageConnecting`, { brand: descriptor.brandName })
      : t(`${key}.stageConfirming`, { brand: descriptor.brandName });

  return (
    <TerminalDialog
      title={t(`${key}.modalTitle`, { brand: descriptor.brandName })}
      className="w-[420px]"
      onClose={() => {
        if (canCancel) onCancel();
      }}
    >
      {descriptor.transport === 'qr' ? (
        <HardwareQRSigner
          request={request}
          brandName={descriptor.brandName}
          keystoneUsbConnected={
            descriptor.permissionType === 'keystone' && status === 'connected'
          }
          onCancel={onCancel}
          onOpenPermission={openHardwarePermissionTab}
        />
      ) : (
        <div
          data-testid="terminal-hardware-waiting"
          className="flex flex-col items-center gap-16 p-24 text-center"
        >
          <div className="flex h-56 w-56 items-center justify-center rounded-full bg-term-brand-1 text-term-brand-default">
            <WaitingSpinner />
          </div>

          <div className="flex flex-col gap-6">
            <p className="text-term-body-16 font-bold text-term-title-1">
              {stageTitle}
            </p>
            <p className="text-term-caption-1 text-term-text-foot">
              {request.hardwareStage === 'broadcasting'
                ? t(`${key}.doNotClose`)
                : oneKeyPermissionRequested
                ? t(`${key}.errorOneKeyPermission`, {
                    brand: descriptor.brandName,
                  })
                : t(`${key}.${descriptor.tipKey}`, {
                    brand: descriptor.brandName,
                  })}
            </p>
          </div>

          {connectError && (
            <p
              role="alert"
              className="w-full rounded-term-element bg-term-red-bg-1 px-12 py-8 text-term-caption-1 text-term-red-default"
            >
              {connectError}
            </p>
          )}

          {(descriptor.permissionType ||
            descriptor.keyringType === GRIDPLUS_TYPE) &&
            request.hardwareStage !== 'broadcasting' && (
              <button
                type="button"
                disabled={unlocking}
                onClick={() => void connect()}
                className="cursor-pointer rounded-term-element bg-term-brand-2 px-14 py-8 text-term-caption-2 font-medium text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {descriptor.keyringType === GRIDPLUS_TYPE
                  ? t(`${key}.unlockGridPlus`)
                  : t(`${key}.grantUsbPermission`)}
              </button>
            )}

          <button
            type="button"
            disabled={!canCancel}
            onClick={onCancel}
            className="w-full cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
          >
            {t(`${key}.cancel`)}
          </button>
        </div>
      )}
    </TerminalDialog>
  );
};
