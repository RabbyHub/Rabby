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
import QRCode from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import * as uuid from 'uuid';
import type {
  TerminalHardwareErrorCode,
  TerminalSigningRequestView as RequestView,
} from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { useWallet } from '@/ui/utils/WalletContext';
import { cn } from '@/ui/utils/cn';

const key = 'page.terminal.security.signaturesPage.hardwareUi';

export interface QRSignSessionData {
  terminalRequestId: string;
  signRequestId: string;
  payload: {
    type: string;
    cbor: string;
  };
}

type UsbErrorKey =
  | 'errorKeystoneLocked'
  | 'errorKeystoneHomePage'
  | 'errorKeystoneMismatchedWallet'
  | 'errorKeystonePassword'
  | 'errorDeviceRejected'
  | 'errorDisconnected'
  | 'usbSignFailed';

function keystoneUsbErrorKey(code: TerminalHardwareErrorCode): UsbErrorKey {
  switch (code) {
    case 'keystone_locked':
      return 'errorKeystoneLocked';
    case 'keystone_home_page':
      return 'errorKeystoneHomePage';
    case 'keystone_mismatched_wallet':
      return 'errorKeystoneMismatchedWallet';
    case 'keystone_password_error':
      return 'errorKeystonePassword';
    case 'device_rejected':
      return 'errorDeviceRejected';
    case 'device_disconnected':
      return 'errorDisconnected';
    default:
      return 'usbSignFailed';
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
}: {
  type: string;
  cbor: string;
  brandName: string;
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
      className="rounded-term-card border border-solid border-term-line-card-sm bg-term-qr-surface p-12"
      aria-label={brandName}
    >
      <QRCode value={part.toUpperCase()} size={224} />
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
            if (!unmounted) setScanError(t(`${key}.cameraNotFound`));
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
                setScanError(t(`${key}.qrUnknownCode`));
                return;
              }
              const ethSignature = ETHSignature.fromCBOR(ur.cbor);
              const signId = uuid.stringify(ethSignature.getRequestId() as any);
              if (signId !== signRequestId) {
                decoderRef.current = new URDecoder();
                setProgress(0);
                setScanError(t(`${key}.qrMismatchId`));
                return;
              }
              completed = true;
              onScannedRef.current(ur.cbor.toString('hex'));
            } catch {
              decoderRef.current = new URDecoder();
              setProgress(0);
              setScanError(t(`${key}.qrUnknownCode`));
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
          setScanError(t(`${key}.cameraPermissionDenied`));
        } else if (err?.name === 'NotFoundError') {
          setScanError(t(`${key}.cameraNotFound`));
        } else {
          setScanError(err?.message || t(`${key}.cameraUnavailable`));
        }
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
    <div className="flex flex-col items-center gap-12">
      <div className="relative flex h-[224px] w-[224px] items-center justify-center overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-card-bg-input">
        <video
          ref={videoRef}
          className={cn(
            'h-[224px] w-[224px] object-cover [transform:scaleX(-1)]',
            canPlay ? 'block' : 'hidden'
          )}
        />
        {!canPlay && !scanError && (
          <div className="flex flex-col items-center gap-8 px-16 text-center text-term-caption-1 text-term-text-foot">
            <Spinner className="h-20 w-20 text-term-brand-default" />
            <span>{t(`${key}.cameraStarting`)}</span>
          </div>
        )}
      </div>

      {progress > 0 ? (
        <div className="flex w-full max-w-[224px] flex-col gap-4">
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
            {t(`${key}.qrScanningProgress`, { percent: progress })}
          </p>
        </div>
      ) : (
        <p className="text-center text-term-caption-1 text-term-text-foot">
          {t(`${key}.qrScanInstruction`, { brand: brandName })}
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
                className="cursor-pointer rounded-term-element bg-term-brand-2 px-10 py-4 text-term-caption-1 font-medium text-term-brand-default hover:bg-term-brand-1"
              >
                {t(`${key}.grantCameraPermission`)}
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
              {t(`${key}.retryScan`)}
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
  const autoRetriedSignIdRef = useRef<string>();
  const submittedRef = useRef(false);

  const canCancel = request.hardwareStage !== 'broadcasting';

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
          message: t(`${key}.qrSubmitFailed`),
          needsPermission: false,
        });
        setStep('received');
      }
    } catch {
      submittedRef.current = false;
      setUsbError({
        message: t(`${key}.qrSubmitFailed`),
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
        message: t(`${key}.${keystoneUsbErrorKey(result.errorCode)}`, {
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
      <div className="flex flex-col items-center gap-16 p-24 text-center">
        <div className="flex h-48 w-48 items-center justify-center rounded-full bg-term-brand-1 text-term-brand-default">
          <Spinner className="h-24 w-24" />
        </div>
        <div className="flex flex-col gap-4">
          <p className="text-term-body-16 font-bold text-term-title-1">
            {request.hardwareStage === 'broadcasting'
              ? t(`${key}.stageBroadcasting`)
              : t(`${key}.qrSubmitting`)}
          </p>
          <p className="text-term-caption-1 text-term-text-foot">
            {t(`${key}.doNotClose`)}
          </p>
        </div>
      </div>
    );
  }

  if (!signSession) {
    return (
      <div className="flex flex-col items-center gap-16 p-24 text-center">
        <div className="flex h-48 w-48 items-center justify-center rounded-full bg-term-brand-1 text-term-brand-default">
          <Spinner className="h-24 w-24" />
        </div>
        <p className="text-term-body-14 font-medium text-term-title-1">
          {t(`${key}.qrPreparing`, { brand: brandName })}
        </p>
        <button
          type="button"
          disabled={!canCancel}
          onClick={onCancel}
          className="w-full cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
        >
          {t(`${key}.cancel`)}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-16 p-16">
      {isKeystone && keystoneUsbConnected && step !== 'received' && (
        <div
          role="tablist"
          className="grid grid-cols-2 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small p-4"
        >
          {(['qr', 'usb'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={method === tab}
              onClick={() => {
                setUserPickedMethod(tab);
                setUsbError(undefined);
                setStep('display');
              }}
              className={cn(
                'cursor-pointer rounded-[5px] py-6 text-term-caption-2 font-medium transition-colors',
                method === tab
                  ? 'bg-term-tab-active font-bold text-term-bg-1'
                  : 'bg-transparent text-term-text-foot hover:text-term-title-1'
              )}
            >
              {t(`${key}.method.${tab}`)}
            </button>
          ))}
        </div>
      )}

      {method === 'usb' ? (
        <div className="flex flex-col items-center gap-16 py-8 text-center">
          {!usbError ? (
            <>
              <div className="flex h-48 w-48 items-center justify-center rounded-full bg-term-brand-1 text-term-brand-default">
                <Spinner className="h-24 w-24" />
              </div>
              <div className="flex flex-col gap-4">
                <p className="text-term-body-16 font-bold text-term-title-1">
                  {t(`${key}.stageConfirming`, { brand: brandName })}
                </p>
                <p className="text-term-caption-1 text-term-text-foot">
                  {t(`${key}.keystoneUsbTip`)}
                </p>
              </div>
            </>
          ) : (
            <div
              role="alert"
              className="flex w-full flex-col gap-10 rounded-term-element border border-solid border-term-red-bg-2 bg-term-red-bg-1 px-12 py-12 text-center text-term-caption-1 text-term-red-default"
            >
              <span className="font-medium">{usbError.message}</span>
              <div className="flex flex-wrap items-center justify-center gap-8">
                <button
                  type="button"
                  onClick={() => {
                    setUsbError(undefined);
                    setUsbAttempt((n) => n + 1);
                  }}
                  className="cursor-pointer rounded-term-element bg-term-brand-default px-12 py-6 text-term-caption-1 font-bold text-term-title-1"
                >
                  {t(`${key}.retryUsb`)}
                </button>
                {usbError.needsPermission && (
                  <button
                    type="button"
                    onClick={() => onOpenPermission('keystone')}
                    className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 py-6 text-term-caption-1 font-medium text-term-title-1"
                  >
                    {t(`${key}.grantUsbPermission`)}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="grid w-full grid-cols-2 gap-12">
            <button
              type="button"
              onClick={() => {
                setUserPickedMethod('qr');
                setUsbError(undefined);
              }}
              className="cursor-pointer rounded-term-element bg-term-brand-2 py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1"
            >
              {t(`${key}.switchToQr`)}
            </button>
            <button
              type="button"
              disabled={!canCancel}
              onClick={onCancel}
              className="cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
            >
              {t(`${key}.cancel`)}
            </button>
          </div>
        </div>
      ) : step === 'received' ? (
        <div
          data-testid="terminal-qr-received"
          className="flex flex-col items-center gap-16 py-8 text-center"
        >
          <div className="flex h-48 w-48 items-center justify-center rounded-full bg-term-green-bg-1 text-term-green-default">
            <svg
              viewBox="0 0 24 24"
              className="h-24 w-24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <div className="flex flex-col gap-4">
            <p className="text-term-body-16 font-bold text-term-title-1">
              {t(`${key}.qrReceivedTitle`)}
            </p>
            <p className="text-term-caption-1 text-term-text-foot">
              {t(`${key}.qrReceivedDesc`)}
            </p>
          </div>
          {usbError && (
            <p
              role="alert"
              className="w-full rounded-term-element bg-term-red-bg-1 px-12 py-8 text-center text-term-caption-1 text-term-red-default"
            >
              {usbError.message}
            </p>
          )}
          <div className="grid w-full grid-cols-2 gap-12 pt-4">
            <button
              type="button"
              onClick={() => void submitScannedSignature()}
              className="cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4"
            >
              {t(`${key}.submitSignature`)}
            </button>
            <button
              type="button"
              disabled={!canCancel}
              onClick={onCancel}
              className="cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
            >
              {t(`${key}.cancel`)}
            </button>
          </div>
        </div>
      ) : step === 'display' ? (
        <div className="flex flex-col items-center gap-12">
          <QRCodeAnimatedDisplay
            type={signSession.payload.type}
            cbor={signSession.payload.cbor}
            brandName={brandName}
          />
          <p className="text-center text-term-caption-1 text-term-text-foot">
            {t(`${key}.qrDisplayInstruction`, { brand: brandName })}
          </p>
          {usbError && (
            <p
              role="alert"
              className="w-full rounded-term-element bg-term-red-bg-1 px-12 py-8 text-center text-term-caption-1 text-term-red-default"
            >
              {usbError.message}
            </p>
          )}
          <div className="grid w-full grid-cols-2 gap-12 pt-4">
            <button
              type="button"
              onClick={() => {
                setUsbError(undefined);
                setStep('scan');
              }}
              className="cursor-pointer rounded-term-element bg-term-brand-default py-10 text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4"
            >
              {t(`${key}.scanSignature`)}
            </button>
            <button
              type="button"
              disabled={!canCancel}
              onClick={onCancel}
              className="cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
            >
              {t(`${key}.cancel`)}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-12">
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
          <div className="grid w-full grid-cols-2 gap-12 pt-4">
            <button
              type="button"
              onClick={() => setStep('display')}
              className="cursor-pointer rounded-term-element bg-term-brand-2 py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1"
            >
              {t(`${key}.backToQr`)}
            </button>
            <button
              type="button"
              disabled={!canCancel}
              onClick={onCancel}
              className="cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent py-10 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
            >
              {t(`${key}.cancel`)}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
