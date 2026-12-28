import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BrowserQRCodeReader } from '@zxing/browser';
import { openInternalPageInTab } from 'ui/utils';
import { cn } from '@/ui/utils/cn';
import { message } from 'antd';
import { useMount } from 'ahooks';

interface QRCodeReaderProps {
  onSuccess(text: string): void;
  onError?(): void;
  width?: number;
  height?: number;
  isUR?: boolean;
  className?: string;
  needAccessRedirect?: boolean;
}

const QRCodeReader = ({
  onSuccess,
  onError,
  width = 100,
  height = 100,
  className,
  needAccessRedirect = true,
}: QRCodeReaderProps) => {
  const [canplay, setCanplay] = useState(false);
  const codeReader = useMemo(() => {
    return new BrowserQRCodeReader(undefined, {
      delayBetweenScanSuccess: 100,
      delayBetweenScanAttempts: 50,
    });
  }, []);
  const videoEl = useRef<HTMLVideoElement>(null);
  const checkCameraPermission = async () => {
    const devices = await window.navigator.mediaDevices.enumerateDevices();
    const webcams = devices.filter((device) => device.kind === 'videoinput');
    const hasWebcamPermissions = webcams.some(
      (webcam) => webcam.label && webcam.label.length > 0
    );
    if (!hasWebcamPermissions && needAccessRedirect) {
      openInternalPageInTab('request-permission?type=camera', true, false);
    }
  };

  useMount(() => {
    checkCameraPermission();
  });
  useEffect(() => {
    const videoElem = videoEl.current!;
    // The camera can open after the reader unmounts, e.g. when its page
    // navigates away; nothing may reach the page after that.
    let unmounted = false;
    const canplayListener = () => {
      setCanplay(true);
    };
    videoElem.addEventListener('canplay', canplayListener);
    const promise = codeReader.decodeFromVideoDevice(
      undefined,
      videoElem,
      (result) => {
        if (result && !unmounted) {
          onSuccess(result.getText());
        }
      }
    );

    promise.catch((e) => {
      if (unmounted) {
        return;
      }
      message.error(
        e?.name === 'NotAllowedError'
          ? 'Please Enable camera permissions. Then scan the QR code on your device using this camera view.'
          : e?.message || 'Error'
      );
    });

    return () => {
      unmounted = true;
      videoElem.removeEventListener('canplay', canplayListener);
      promise
        .then((controls) => {
          if (controls) {
            controls.stop();
          }
        })
        .catch(console.log);
    };
  }, []);

  return (
    <video
      style={{
        display: canplay ? 'block' : 'none',
        width: `${width}px`,
        height: `${height}px`,
      }}
      ref={videoEl}
      className={cn(
        'object-cover rounded-[8px] bg-r-neutral-line [transform:scaleX(-1)]',
        className
      )}
    ></video>
  );
};

export default QRCodeReader;
