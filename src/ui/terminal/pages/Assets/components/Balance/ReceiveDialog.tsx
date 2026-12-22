import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { RcIconCheckCC, RcIconCloseCC } from 'ui/assets/terminal';

export const ReceiveDialog = ({
  address,
  accountName,
  onClose,
}: {
  address: string;
  accountName?: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [copied, setCopied] = useState(false);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      if (!mountedRef.current) {
        return;
      }
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        if (mountedRef.current) {
          setCopied(false);
        }
      }, 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('page.terminal.assets.receive')}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      className="m-auto w-[380px] max-w-[calc(100vw-32px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-title-1 backdrop:bg-term-mask"
    >
      <div className="flex flex-col gap-16 bg-term-card-bg-large p-20">
        <div className="flex items-center justify-between gap-12">
          <div className="min-w-0">
            <h3 className="m-0 text-term-subtitle-17 font-bold text-term-title-1">
              {t('page.terminal.assets.receive')}
            </h3>
            {accountName ? (
              <p className="m-0 mt-2 truncate text-term-caption-1 text-term-text-foot">
                {accountName}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('page.terminal.assets.close')}
            className="grid h-32 w-32 shrink-0 place-items-center rounded-term-element text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        <div className="mx-auto rounded-term-card bg-white p-14">
          <QRCodeSVG value={address} size={172} />
        </div>

        <div className="rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 py-10 font-mono text-term-caption-1 break-all text-term-text-body">
          {address}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="flex h-[40px] w-full items-center justify-center gap-6 rounded-term-card border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90"
        >
          {copied ? <RcIconCheckCC className="h-16 w-16" /> : null}
          <span>
            {copied
              ? t('page.terminal.assets.copied')
              : t('page.terminal.assets.copyAddress')}
          </span>
        </button>
      </div>
    </dialog>
  );
};
