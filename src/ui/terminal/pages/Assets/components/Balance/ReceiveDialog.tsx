import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { RcIconCheckCC, RcIconCloseCC } from 'ui/assets/terminal';
import { KEYRING_CLASS } from '@/constant';
import type { Chain } from '@/types/chain';
import { useWallet } from '@/ui/utils';
import { findChain, waitForLocalMainnetList } from '@/utils/chain';
import { AskHint } from '../../../../feedback/AskHint';

const CautionTriangleIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M10 2.8L17.6 16.4H2.4L10 2.8Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M10 7.6V11.6M10 14V14.2"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export const ReceiveDialog = ({
  address,
  accountName,
  accountType,
  onClose,
}: {
  address: string;
  accountName?: string;
  accountType?: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [copied, setCopied] = useState(false);
  const [watchConfirmed, setWatchConfirmed] = useState(false);
  const [safeChains, setSafeChains] = useState<Chain[] | null>(null);
  const [safeChainsLoading, setSafeChainsLoading] = useState(false);

  const isWatch = accountType === KEYRING_CLASS.WATCH;
  const isGnosis = accountType === KEYRING_CLASS.GNOSIS;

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

  // Reset copy feedback and Watch confirmation whenever the active account changes.
  useEffect(() => {
    setCopied(false);
    setWatchConfirmed(false);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [address, accountType]);

  // Query deployed chains for Gnosis Safe accounts so users never send on undeployed networks.
  useEffect(() => {
    if (!isGnosis || !address) {
      setSafeChains(null);
      setSafeChainsLoading(false);
      return;
    }
    let active = true;
    setSafeChains(null);
    setSafeChainsLoading(true);
    (async () => {
      try {
        if (typeof waitForLocalMainnetList === 'function') {
          await waitForLocalMainnetList().catch(() => undefined);
        }
        const ids = await wallet.getGnosisNetworkIds(address);
        if (!active) return;
        const seen = new Set<string>();
        const resolved: Chain[] = [];
        for (const id of ids || []) {
          const chain = findChain({ networkId: id });
          if (chain && !seen.has(chain.enum)) {
            seen.add(chain.enum);
            resolved.push(chain);
          }
        }
        setSafeChains(resolved);
      } catch {
        if (active) {
          setSafeChains([]);
        }
      } finally {
        if (active) {
          setSafeChainsLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [address, isGnosis, wallet]);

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

  const needsWatchConfirmation = isWatch && !watchConfirmed;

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
      className="m-auto max-h-[calc(100dvh-32px)] w-[380px] max-w-[calc(100vw-32px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop p-0 font-term text-term-title-1 shadow-term-pop backdrop:bg-term-mask"
    >
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-12 p-20 pb-0">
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
            className="grid h-32 w-32 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto overscroll-contain p-20 pt-16">
          {needsWatchConfirmation ? (
            <>
              <div className="flex flex-col items-center gap-12 rounded-term-element border border-solid border-term-orange-disable bg-term-orange-bg-1 p-16 text-center">
                <CautionTriangleIcon className="h-32 w-32 text-term-orange-default" />
                <div className="flex flex-col gap-4">
                  <p className="m-0 text-term-body-14 font-bold text-term-title-1">
                    {t('page.receive.watchModeAlert1')}
                  </p>
                  <p className="m-0 text-term-caption-2 text-term-text-body">
                    {t('page.receive.watchModeAlert2')}
                    <AskHint question="watchReceive" />
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-10">
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="flex h-[40px] flex-1 cursor-pointer items-center justify-center rounded-term-card border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90"
                >
                  {t('global.Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => setWatchConfirmed(true)}
                  className="flex h-[40px] flex-1 cursor-pointer items-center justify-center rounded-term-card border border-solid border-term-brand-4 bg-transparent text-term-body-14 font-bold text-term-brand-default transition-colors hover:bg-term-brand-1"
                >
                  {t('global.Confirm')}
                </button>
              </div>
            </>
          ) : (
            <>
              {isWatch ? (
                <div className="flex items-start gap-8 rounded-term-element border border-solid border-term-orange-disable bg-term-orange-bg-1 px-12 py-10 text-term-caption-2 text-term-orange-default">
                  <CautionTriangleIcon className="mt-2 h-16 w-16 shrink-0" />
                  <span>
                    {t('page.terminal.assets.receiveWatchBanner')}
                    <AskHint question="watchReceive" />
                  </span>
                </div>
              ) : null}

              {isGnosis ? (
                <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-orange-disable bg-term-orange-bg-1 px-12 py-10">
                  <div className="flex items-start gap-8 text-term-caption-2 font-medium text-term-orange-default">
                    <CautionTriangleIcon className="mt-2 h-16 w-16 shrink-0" />
                    <span>
                      {t('page.terminal.assets.receiveSafeWarning')}
                      <AskHint question="safeReceive" />
                    </span>
                  </div>
                  {safeChainsLoading ? (
                    <div className="h-24 rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse" />
                  ) : safeChains && safeChains.length > 0 ? (
                    <div className="flex flex-col gap-6">
                      <span className="text-term-caption-1 text-term-text-foot">
                        {t('page.receive.supportedChain')}
                      </span>
                      <div className="flex flex-wrap gap-6">
                        {safeChains.map((chain) => (
                          <span
                            key={chain.enum}
                            className="inline-flex items-center gap-4 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-caption-1 font-medium text-term-text-body"
                          >
                            {chain.logo ? (
                              <img
                                src={chain.logo}
                                alt={chain.name}
                                className="h-14 w-14 shrink-0 rounded-full object-contain"
                              />
                            ) : null}
                            <span>{chain.name}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="mx-auto rounded-term-card bg-term-qr-surface p-14">
                <QRCodeSVG value={address} size={172} />
              </div>

              <div className="rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 py-10 font-mono text-term-caption-1 break-all text-term-text-body">
                {address}
              </div>

              <button
                type="button"
                onClick={handleCopy}
                className="flex h-[40px] w-full cursor-pointer items-center justify-center gap-6 rounded-term-card border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90"
              >
                {copied ? <RcIconCheckCC className="h-16 w-16" /> : null}
                <span>
                  {copied
                    ? t('page.terminal.assets.copied')
                    : t('page.terminal.assets.copyAddress')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
};
