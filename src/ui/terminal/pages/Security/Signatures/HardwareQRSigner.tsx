import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import { ETHSignature } from '@keystonehq/bc-ur-registry-eth';
import { UR, URDecoder, UREncoder } from '@ngraveio/bc-ur';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import * as uuid from 'uuid';
import type {
  TerminalHardwareErrorCode,
  TerminalSigningRequestView as RequestView,
} from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { useWallet } from '@/ui/utils/WalletContext';
import { cn } from '@/ui/utils/cn';
import ConnectWiredSVG from 'ui/assets/approval/connect-wired.svg';
import ConnectQRCodeSVG from 'ui/assets/approval/connect-qrcode.svg';
import TxWarnSVG from '@/ui/assets/info-warn.svg';
import { Dots } from '@/ui/views/Approval/components/Popup/Dots';

export interface QRSignSessionData {
  terminalRequestId: string;
  signRequestId: string;
  payload: {
    type: string;
    cbor: string;
  };
}

function keystoneUsbErrorKey(code: TerminalHardwareErrorCode): string {
  switch (code) {
    case 'keystone_locked':
    case 'keystone_password_error':
      return 'page.signFooterBar.keystone.verifyPasswordError';
    case 'keystone_home_page':
      return 'page.signFooterBar.keystone.shouldOpenKeystoneHomePageError';
    case 'keystone_mismatched_wallet':
      return 'page.signFooterBar.keystone.mismatchedWalletError';
    case 'device_rejected':
      return 'page.signFooterBar.keystone.hardwareRejectError';
    case 'device_disconnected':
      return 'page.signFooterBar.ledger.notConnected';
    default:
      return 'page.signFooterBar.keystone.shouldRetry';
  }
}

const Spinner = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 16 16"
    className={cn('h-16 w-16 shrink-0 motion-safe:animate-spin', className)}
    fill="none"
    aria-hidden="true"
  >
    <circle
      cx="8"
      cy="8"
      r="6"
      stroke="currentColor"
      strokeOpacity="0.25"
      strokeWidth="2"
    />
    <path
      d="M14 8a6 6 0 0 0-6-6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const QRCodeAnimatedDisplay = ({
  type,
  cbor,
  brandName,
  size = 240,
}: {
  type: string;
  cbor: string;
  brandName: string;
  size?: number;
}) => {
  const urEncoder = useMemo(
    // Fragment size 200 matches NGRAVE ZERO and Keystone camera limits.
    () => new UREncoder(new UR(Buffer.from(cbor, 'hex'), type), 200),
    [cbor, type]
  );
  const [part, setPart] = useState(() => urEncoder.nextPart());

  useEffect(() => {
    setPart(urEncoder.nextPart());
    const timer = window.setInterval(() => {
      setPart(urEncoder.nextPart());
    }, 100);
    return () => window.clearInterval(timer);
  }, [urEncoder]);

  return (
    <div
      className="rounded-term-element border border-solid border-term-line-card-sm bg-term-qr-surface p-6"
      aria-label={brandName}
    >
      <QRCodeSVG value={part.toUpperCase()} size={size} />
    </div>
  );
};

const CameraQRScanner = ({
  signRequestId,
  brandName,
  onScanned,
  onCameraPermission,
}: {
  signRequestId: string;
  brandName: string;
  onScanned: (cborHex: string) => void;
  onCameraPermission: () => void;
}) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const decoderRef = useRef(new URDecoder());
  const onScannedRef = useRef(onScanned);
  onScannedRef.current = onScanned;

  const [canPlay, setCanPlay] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scanError, setScanError] = useState<string>();
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    decoderRef.current = new URDecoder();
    const videoElem = videoRef.current;
    if (!videoElem) return;

    let unmounted = false;
    let completed = false;
    let controls: { stop(): void } | undefined;
    const reader = new BrowserQRCodeReader(undefined, {
      delayBetweenScanSuccess: 100,
      delayBetweenScanAttempts: 50,
    });
    const onCanPlay = () => {
      if (!unmounted) setCanPlay(true);
    };
    videoElem.addEventListener('canplay', onCanPlay);

    const start = async () => {
      try {
        if (navigator.mediaDevices?.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const cameras = devices.filter((d) => d.kind === 'videoinput');
          if (cameras.length === 0) {
            if (!unmounted)
              setScanError(t('page.signFooterBar.keystone.shouldRetry'));
            return;
          }
        }
        controls = await reader.decodeFromVideoDevice(
          undefined,
          videoElem,
          (result) => {
            if (!result || unmounted || completed) return;
            try {
              decoderRef.current.receivePart(result.getText());
              setProgress(
                Math.floor(decoderRef.current.estimatedPercentComplete() * 100)
              );
              if (!decoderRef.current.isComplete()) return;
              const ur = decoderRef.current.resultUR();
              if (ur.type !== 'eth-signature') {
                decoderRef.current = new URDecoder();
                setProgress(0);
                setScanError(t('page.signFooterBar.qrcode.unknownQRCode'));
                return;
              }
              const ethSignature = ETHSignature.fromCBOR(ur.cbor);
              const signId = uuid.stringify(ethSignature.getRequestId() as any);
              if (signId !== signRequestId) {
                decoderRef.current = new URDecoder();
                setProgress(0);
                setScanError(t('page.signFooterBar.qrcode.misMatchSignId'));
                return;
              }
              completed = true;
              onScannedRef.current(ur.cbor.toString('hex'));
            } catch {
              decoderRef.current = new URDecoder();
              setProgress(0);
              setScanError(t('page.signFooterBar.qrcode.unknownQRCode'));
            }
          }
        );
        if (unmounted) controls?.stop();
      } catch (error: unknown) {
        if (unmounted) return;
        const err = error as { name?: string; message?: string } | undefined;
        if (
          err?.name === 'NotAllowedError' ||
          err?.name === 'PermissionDeniedError'
        ) {
          setPermissionDenied(true);
        }
        setScanError(
          err?.message || t('page.signFooterBar.keystone.shouldRetry')
        );
      }
    };
    void start();

    return () => {
      unmounted = true;
      videoElem.removeEventListener('canplay', onCanPlay);
      controls?.stop();
    };
  }, [signRequestId, attempt, t]);

  return (
    <div className="flex flex-col items-center gap-16">
      <div className="relative flex h-[222px] w-[222px] items-center justify-center overflow-hidden rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input p-10">
        <video
          ref={videoRef}
          className={cn(
            'h-[200px] w-[200px] object-cover [transform:scaleX(-1)]',
            canPlay ? 'block' : 'hidden'
          )}
        />
        {!canPlay && !scanError && (
          <Spinner className="h-24 w-24 text-term-brand-default" />
        )}
      </div>

      {progress > 0 ? (
        <div className="flex w-[140px] flex-col gap-4">
          <div className="h-[6px] w-full overflow-hidden rounded-full bg-term-card-bg-small">
            <div
              className="h-full w-(--qr-progress) rounded-full bg-term-brand-default transition-all"
              style={
                {
                  '--qr-progress': `${Math.min(100, progress)}%`,
                } as React.CSSProperties
              }
            />
          </div>
          <p className="text-center text-term-caption-1 text-term-text-foot">
            {progress}%
          </p>
        </div>
      ) : (
        <p className="text-center text-term-caption-2 font-medium text-term-text-body">
          {t('page.signFooterBar.qrcode.afterSignDesc', { brand: brandName })}
        </p>
      )}

      {scanError && (
        <div
          role="alert"
          className="flex w-full flex-col items-center gap-8 rounded-term-element border border-solid border-term-red-bg-2 bg-term-red-bg-1 px-12 py-8 text-center text-term-caption-1 text-term-red-default"
        >
          <span>{scanError}</span>
          <div className="flex flex-wrap items-center justify-center gap-8">
            {permissionDenied && (
              <button
                type="button"
                onClick={onCameraPermission}
                className="cursor-pointer text-term-caption-1 font-medium text-term-brand-default underline"
              >
                {t('component.ConnectStatus.connect')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setProgress(0);
                setScanError(undefined);
                setPermissionDenied(false);
                setCanPlay(false);
                setAttempt((n) => n + 1);
              }}
              className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-4 text-term-caption-1 font-medium text-term-title-1"
            >
              {t('page.signFooterBar.resend')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const HardwareQRSigner = ({
  request,
  brandName,
  keystoneUsbConnected,
  onCancel,
  onOpenPermission,
}: {
  request: RequestView;
  brandName: string;
  keystoneUsbConnected: boolean;
  onCancel: () => void;
  onOpenPermission: (type: 'keystone' | 'camera') => void;
}) => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const isKeystone = brandName.toLowerCase() === 'keystone';
  const [userPickedMethod, setUserPickedMethod] = useState<'qr' | 'usb'>();
  const method: 'qr' | 'usb' =
    userPickedMethod ?? (isKeystone && keystoneUsbConnected ? 'usb' : 'qr');
  const [step, setStep] = useState<
    'display' | 'scan' | 'received' | 'submitting'
  >('display');
  const [signSession, setSignSession] = useState<QRSignSessionData>();
  const [scannedCbor, setScannedCbor] = useState<string>();
  const [usbError, setUsbError] = useState<{
    message: string;
    needsPermission: boolean;
  }>();
  const [usbAttempt, setUsbAttempt] = useState(0);
  const autoRetriedSignIdRef = useRef<string | undefined>(undefined);
  const submittedRef = useRef(false);

  // Fetch QR signing payload strictly from the background session bound to this
  // requestId; broadcasts only trigger a refresh, never supply signing payloads.
  useEffect(() => {
    let active = true;
    const pull = async () => {
      if (typeof wallet.getTerminalQRSigningRequest !== 'function') return;
      try {
        const next = await wallet.getTerminalQRSigningRequest(
          request.requestId
        );
        if (!active || !next?.signRequestId) return;
        setSignSession((prev) =>
          prev?.signRequestId === next.signRequestId ? prev : next
        );
      } catch {
        // Retry on next update tick.
      }
    };
    void pull();
    const onUpdated = () => {
      void pull();
    };
    eventBus.addEventListener('terminalSigningUpdated', onUpdated);
    const timer = window.setInterval(onUpdated, 500);
    return () => {
      active = false;
      eventBus.removeEventListener('terminalSigningUpdated', onUpdated);
      window.clearInterval(timer);
    };
  }, [wallet, request.requestId]);

  const submitScannedSignature = useCallback(async () => {
    if (!signSession || !scannedCbor || submittedRef.current) return;
    submittedRef.current = true;
    setStep('submitting');
    setUsbError(undefined);
    try {
      const ok = await wallet.submitTerminalQRSignature(
        request.requestId,
        signSession.signRequestId,
        scannedCbor
      );
      if (!ok) {
        submittedRef.current = false;
        setUsbError({
          message: t('page.signFooterBar.keystone.shouldRetry'),
          needsPermission: false,
        });
        setStep('received');
      }
    } catch {
      submittedRef.current = false;
      setUsbError({
        message: t('page.signFooterBar.keystone.shouldRetry'),
        needsPermission: false,
      });
      setStep('received');
    }
  }, [wallet, request.requestId, signSession, scannedCbor, t]);

  // Keystone USB signing flow: background enforces single-flight and signRequestId match.
  const activeSignRequestId = signSession?.signRequestId;
  useEffect(() => {
    if (
      method !== 'usb' ||
      !activeSignRequestId ||
      step === 'submitting' ||
      typeof wallet.signTerminalKeystoneViaUSB !== 'function'
    )
      return;
    let active = true;
    const runUsb = async () => {
      const result = await wallet.signTerminalKeystoneViaUSB(
        request.requestId,
        activeSignRequestId
      );
      if (!active) return;
      if (result.ok) {
        setStep('submitting');
        return;
      }
      if (
        result.autoRetry &&
        autoRetriedSignIdRef.current !== activeSignRequestId
      ) {
        autoRetriedSignIdRef.current = activeSignRequestId;
        setUsbAttempt((n) => n + 1);
        return;
      }
      setUsbError({
        message: t(keystoneUsbErrorKey(result.errorCode), {
          brand: brandName,
        }),
        needsPermission: result.needsPermission,
      });
    };
    void runUsb();
    return () => {
      active = false;
    };
  }, [
    method,
    activeSignRequestId,
    step,
    usbAttempt,
    wallet,
    request.requestId,
    brandName,
    t,
  ]);

  if (request.hardwareStage === 'broadcasting' || step === 'submitting') {
    return (
      <div className="flex flex-col items-center px-20 pt-16 pb-24 text-center">
        <img
          src={method === 'usb' ? ConnectWiredSVG : ConnectQRCodeSVG}
          alt=""
          className="h-[140px] w-[140px]"
        />
        <div className="mt-20 flex items-center justify-center text-term-title-20 font-medium text-term-title-1">
          <span>{t('page.signFooterBar.ledger.submitting')}</span>
          <Dots />
        </div>
      </div>
    );
  }

  if (!signSession) {
    return (
      <div className="flex flex-col items-center px-20 pt-16 pb-24 text-center">
        <img src={ConnectQRCodeSVG} alt="" className="h-[140px] w-[140px]" />
        <div className="mt-20 flex items-center justify-center text-term-title-20 font-medium text-term-title-1">
          <span>{t('page.signFooterBar.keystone.siging')}</span>
          <Dots />
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="mt-24 cursor-pointer text-term-body-14 font-medium text-term-text-body underline hover:text-term-title-1"
        >
          {t('global.cancelButton')}
        </button>
      </div>
    );
  }

  if (method === 'usb') {
    if (usbError) {
      return (
        <div className="flex flex-col items-center text-center">
          <div className="flex flex-col items-center px-20 pt-24 pb-24">
            <div className="flex items-center justify-center gap-6 text-term-title-20 font-medium text-term-title-1">
              <img src={TxWarnSVG} alt="" className="h-20 w-20 shrink-0" />
              <span>{t('page.signFooterBar.qrcode.txFailed')}</span>
            </div>
            <p className="mt-12 text-term-caption-2 text-term-text-foot">
              {usbError.message}
            </p>
            {usbError.needsPermission && (
              <button
                type="button"
                onClick={() => onOpenPermission('keystone')}
                className="mt-12 cursor-pointer text-term-caption-2 font-medium text-term-brand-default underline hover:text-term-brand-4"
              >
                {t('component.ConnectStatus.connect')}
              </button>
            )}
          </div>

          <div className="w-full border-t border-solid border-term-line px-20 py-16">
            <div className="grid grid-cols-2 gap-12">
              <button
                type="button"
                onClick={onCancel}
                className="cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1"
              >
                {t('global.cancelButton')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setUsbError(undefined);
                  setUsbAttempt((n) => n + 1);
                }}
                className="cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4"
              >
                {t('page.signFooterBar.resend')}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setUserPickedMethod('qr');
                setUsbError(undefined);
              }}
              className="mt-12 w-full cursor-pointer text-term-caption-2 font-medium text-term-text-foot underline hover:text-term-title-1"
            >
              {t('page.signFooterBar.keystone.signWith', { method: 'QR Code' })}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center px-20 pt-16 pb-24 text-center">
        <img src={ConnectWiredSVG} alt="" className="h-[140px] w-[140px]" />
        <div className="mt-20 flex items-center justify-center text-term-title-20 font-medium text-term-title-1">
          <span>{t('page.signFooterBar.keystone.siging')}</span>
          <Dots />
        </div>
        <button
          type="button"
          onClick={() => {
            setUserPickedMethod('qr');
            setUsbError(undefined);
          }}
          className="mt-20 cursor-pointer text-term-caption-2 font-medium text-term-text-foot underline hover:text-term-title-1"
        >
          {t('page.signFooterBar.keystone.signWith', { method: 'QR Code' })}
        </button>
      </div>
    );
  }

  if (step === 'received') {
    return (
      <div
        data-testid="terminal-qr-received"
        className="flex flex-col items-center px-20 pt-16 pb-24 text-center"
      >
        <img src={ConnectQRCodeSVG} alt="" className="h-[140px] w-[140px]" />
        <p className="mt-20 text-term-title-20 font-medium text-term-title-1">
          {t('page.signFooterBar.qrcode.sigReceived')}
        </p>
        {usbError && (
          <p
            role="alert"
            className="mt-12 w-full rounded-term-element bg-term-red-bg-1 px-12 py-8 text-center text-term-caption-1 text-term-red-default"
          >
            {usbError.message}
          </p>
        )}
        <button
          type="button"
          onClick={() => void submitScannedSignature()}
          className="mt-24 w-[200px] cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4"
        >
          {t('page.signFooterBar.submitTx')}
        </button>
      </div>
    );
  }

  if (step === 'display') {
    const showSwitchToUsb = isKeystone && keystoneUsbConnected;
    const rawDesc = isKeystone
      ? t('page.signFooterBar.keystone.qrcodeDesc')
      : t('page.signFooterBar.qrcode.qrcodeDesc', { brand: brandName });
    const descLines = rawDesc.split(/<br\s*\/?>(?:<\/br>)?/i);

    return (
      <div className="flex flex-col items-center px-20 pt-16 pb-20 text-center">
        <QRCodeAnimatedDisplay
          type={signSession.payload.type}
          cbor={signSession.payload.cbor}
          brandName={brandName}
          size={showSwitchToUsb ? 180 : 240}
        />
        <p className="mt-16 text-term-caption-2 font-medium text-term-text-body">
          {descLines.map((line, i) => (
            <React.Fragment key={i}>
              {i > 0 && <br />}
              {line}
            </React.Fragment>
          ))}
        </p>
        {usbError && (
          <p
            role="alert"
            className="mt-12 w-full rounded-term-element bg-term-red-bg-1 px-12 py-8 text-center text-term-caption-1 text-term-red-default"
          >
            {usbError.message}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setUsbError(undefined);
            setStep('scan');
          }}
          className="mt-16 w-[180px] cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4"
        >
          {t('page.signFooterBar.qrcode.getSig')}
        </button>
        {showSwitchToUsb && (
          <button
            type="button"
            onClick={() => {
              setUserPickedMethod('usb');
              setUsbError(undefined);
            }}
            className="mt-16 cursor-pointer text-term-caption-2 font-medium text-term-text-foot underline hover:text-term-title-1"
          >
            {t('page.signFooterBar.keystone.signWith', { method: 'USB' })}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center px-20 pt-16 pb-20">
      <CameraQRScanner
        key={signSession.signRequestId}
        signRequestId={signSession.signRequestId}
        brandName={brandName}
        onScanned={(cborHex) => {
          setScannedCbor(cborHex);
          setStep('received');
        }}
        onCameraPermission={() => onOpenPermission('camera')}
      />
    </div>
  );
};
