import React, { useEffect, useRef, useState } from 'react';
import { Popover } from 'antd';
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

const NAME_SENTINEL = '__RABBY_ACCOUNT_NAME__';

const formatChunkedAddress = (
  address: string
): {
  lines: Array<Array<{ text: string; highlight: boolean }>>;
} | null => {
  const trimmed = address.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
    return null;
  }
  // 前 8 位（含 0x）与后 6 位高亮，中间 28 位按 4 位一组切分为 7 组，两行均衡排版（20 / 22 字符）
  const head = trimmed.slice(0, 8);
  const middle = trimmed.slice(8, 36);
  const tail = trimmed.slice(36);
  const chunks: Array<{ text: string; highlight: boolean }> = [
    { text: head, highlight: true },
  ];
  for (let i = 0; i < middle.length; i += 4) {
    chunks.push({
      text: middle.slice(i, i + 4),
      highlight: false,
    });
  }
  chunks.push({ text: tail, highlight: true });
  return {
    lines: [chunks.slice(0, 4), chunks.slice(4)],
  };
};

const ReceivePopoverContent = ({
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
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [copied, setCopied] = useState(false);
  const [watchConfirmed, setWatchConfirmed] = useState(false);
  const [safeChains, setSafeChains] = useState<Chain[] | null>(null);
  const [safeChainsLoading, setSafeChainsLoading] = useState(false);

  const isWatch = accountType === KEYRING_CLASS.WATCH;
  const isGnosis = accountType === KEYRING_CLASS.GNOSIS;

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
  const chunkedAddress = formatChunkedAddress(address);
  const headerTitle = accountName
    ? t('page.terminal.assets.receiveInto', { name: accountName })
    : t('page.terminal.assets.receive');

  const renderHeaderTitle = () => {
    if (!accountName) {
      return (
        <span className="font-medium text-term-title-1">
          {t('page.terminal.assets.receive')}
        </span>
      );
    }
    const template = t('page.terminal.assets.receiveInto', {
      name: NAME_SENTINEL,
    });
    const idx = template.indexOf(NAME_SENTINEL);
    if (idx === -1) {
      return <span className="font-medium text-term-title-1">{template}</span>;
    }
    const before = template.slice(0, idx);
    const after = template.slice(idx + NAME_SENTINEL.length);
    return (
      <>
        {before ? (
          <span className="font-normal text-term-text-foot">{before}</span>
        ) : null}
        <span className="font-medium text-term-title-1">{accountName}</span>
        {after ? (
          <span className="font-normal text-term-text-foot">{after}</span>
        ) : null}
      </>
    );
  };

  return (
    <section
      aria-label={headerTitle}
      className="flex max-h-[calc(100dvh-140px)] w-[276px] max-w-[calc(100vw-32px)] flex-col font-term text-term-title-1"
    >
      <div className="flex shrink-0 items-center justify-between gap-8 px-16 pt-14 pb-0">
        <h3
          title={headerTitle}
          className="m-0 min-w-0 truncate text-term-body-14"
        >
          {renderHeaderTitle()}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('page.terminal.assets.close')}
          className="grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
        >
          <RcIconCloseCC className="h-14 w-14" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-14 overflow-y-auto overscroll-contain p-16 pt-14">
        {needsWatchConfirmation ? (
          <>
            <div className="flex flex-col items-center gap-10 rounded-term-element border border-solid border-term-orange-disable bg-term-orange-bg-1 p-14 text-center">
              <CautionTriangleIcon className="h-28 w-28 text-term-orange-default" />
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

            <div className="flex items-center gap-8">
              <button
                type="button"
                onClick={onClose}
                className="flex h-[36px] flex-1 cursor-pointer items-center justify-center rounded-term-element border border-solid border-term-line-card-sm bg-term-brand-2 text-term-body-14 font-medium text-term-title-1 transition-colors hover:border-term-brand-disable"
              >
                {t('global.Cancel')}
              </button>
              <button
                type="button"
                onClick={() => setWatchConfirmed(true)}
                className="flex h-[36px] flex-1 cursor-pointer items-center justify-center rounded-term-element border border-solid border-term-line-card-sm bg-transparent text-term-body-14 font-medium text-term-text-body transition-colors hover:border-term-brand-4 hover:text-term-title-1"
              >
                {t('global.Confirm')}
              </button>
            </div>
          </>
        ) : (
          <>
            {isWatch ? (
              <div className="flex items-start gap-8 rounded-term-element border border-solid border-term-orange-disable bg-term-orange-bg-1 px-10 py-8 text-term-caption-1 text-term-orange-default">
                <CautionTriangleIcon className="mt-2 h-14 w-14 shrink-0" />
                <span>
                  {t('page.terminal.assets.receiveWatchBanner')}
                  <AskHint question="watchReceive" />
                </span>
              </div>
            ) : null}

            {isGnosis ? (
              <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-orange-disable bg-term-orange-bg-1 px-10 py-8">
                <div className="flex items-start gap-8 text-term-caption-1 font-medium text-term-orange-default">
                  <CautionTriangleIcon className="mt-2 h-14 w-14 shrink-0" />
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

            <div className="mx-auto rounded-term-card bg-term-qr-surface p-12">
              <QRCodeSVG value={address} size={148} />
            </div>

            <div
              title={address}
              className="flex flex-col items-center gap-2 text-center font-mono text-term-caption-2 leading-[21px] tracking-[0.01em] tabular-nums"
            >
              {chunkedAddress ? (
                chunkedAddress.lines.map((line, lineIdx) => (
                  <div
                    key={lineIdx}
                    className="flex flex-wrap items-center justify-center gap-x-[6px]"
                  >
                    {line.map((chunk, chunkIdx) => (
                      <span
                        key={chunkIdx}
                        className={
                          chunk.highlight
                            ? 'font-bold text-term-title-1'
                            : 'font-normal text-term-text-foot'
                        }
                      >
                        {chunk.text}
                      </span>
                    ))}
                  </div>
                ))
              ) : (
                <span className="break-all text-term-text-body">{address}</span>
              )}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="flex h-[36px] w-full cursor-pointer items-center justify-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-brand-2 text-term-body-14 font-medium text-term-title-1 transition-colors hover:border-term-brand-disable hover:bg-term-brand-disable"
            >
              {copied ? (
                <RcIconCheckCC className="h-14 w-14 text-term-green-default" />
              ) : null}
              <span>
                {copied
                  ? t('page.terminal.assets.copied')
                  : t('page.terminal.assets.copyAddress')}
              </span>
            </button>
          </>
        )}
      </div>
    </section>
  );
};

export const ReceivePopover = ({
  open,
  onOpenChange,
  address,
  accountName,
  accountType,
  children,
}: {
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  address: string;
  accountName?: string;
  accountType?: string;
  children: React.ReactElement;
}) => {
  const effectiveOpen = Boolean(open && address);

  useEffect(() => {
    if (!effectiveOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [effectiveOpen, onOpenChange]);

  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      arrow={false}
      open={effectiveOpen}
      onOpenChange={(next) => {
        if (!address) {
          onOpenChange(false);
          return;
        }
        onOpenChange(next);
      }}
      destroyOnHidden
      classNames={{
        root: 'filter-none',
        container:
          'overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop p-0 shadow-term-pop',
      }}
      content={
        address ? (
          <ReceivePopoverContent
            address={address}
            accountName={accountName}
            accountType={accountType}
            onClose={() => onOpenChange(false)}
          />
        ) : null
      }
    >
      {children}
    </Popover>
  );
};
