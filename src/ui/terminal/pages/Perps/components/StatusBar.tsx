import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ReactComponent as Twitter } from '@/ui/assets/perps/IconTwitter.svg';
import { ReactComponent as Docs } from '@/ui/assets/perps/IconDocument.svg';
import { ReactComponent as Settings } from '@/ui/assets/perps/IconPerpsSettings.svg';
import { openInTab, splitNumberByStep } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import { useTerminalPerpsStore as store } from '../store';
import { getTerminalPerpsSDK } from '../sdk';
import { usePerpsNav } from '../hooks/useTerminalPerpsModalNav';
import { formatPerpsCoin } from '../utils';
import { PerpsTooltip } from './common';

function readTopMarkets() {
  const { marketData, wsActiveAssetCtx } = store.getState();
  return marketData
    .map((m) =>
      wsActiveAssetCtx?.coin === m.name ? { ...m, ...wsActiveAssetCtx.ctx } : m
    )
    .filter((m) => Number(m.markPx || 0) > 0)
    .sort((a, b) => Number(b.dayNtlVlm || 0) - Number(a.dayNtlVlm || 0))
    .slice(0, 20);
}

function tickerSignature(list: ReturnType<typeof readTopMarkets>) {
  return list
    .map((m) => `${m.name}:${m.markPx || ''}:${m.prevDayPx || ''}`)
    .join('|');
}

function Ticker() {
  const hasMarkets = store((s) => s.marketData.length > 0);
  const [top, setTop] = useState(readTopMarkets);
  const sigRef = useRef(tickerSignature(top));

  useEffect(() => {
    const sync = () => {
      const next = readTopMarkets();
      const nextSig = tickerSignature(next);
      if (nextSig !== sigRef.current) {
        sigRef.current = nextSig;
        setTop(next);
      }
    };
    sync();
    const timer = setInterval(sync, 1000);
    return () => clearInterval(timer);
  }, [hasMarkets]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const hoveredRef = useRef(false);
  const halfWidthRef = useRef(0);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) {
      halfWidthRef.current = 0;
      return;
    }
    const measure = () => {
      halfWidthRef.current = content.scrollWidth / 2;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [top.length]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !top.length) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let last = 0;
    let offset = 0;
    const step = (now: number) => {
      const half = halfWidthRef.current;
      if (!hoveredRef.current && half > 0 && last > 0) {
        offset = (offset + Math.min(64, now - last) * 0.021) % half;
        content.style.transform = `translate3d(-${offset}px, 0, 0)`;
      }
      last = now;
      frame = requestAnimationFrame(step);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      if (media.matches) {
        offset = 0;
        content.style.transform = 'translate3d(0, 0, 0)';
      } else {
        last = 0;
        frame = requestAnimationFrame(step);
      }
    };
    restart();
    media.addEventListener('change', restart);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener('change', restart);
    };
  }, [top.length]);

  if (!top.length) return <div className="min-w-0 flex-1" />;

  return (
    <div
      ref={viewportRef}
      onMouseEnter={() => {
        hoveredRef.current = true;
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
      }}
      className="min-w-0 flex-1 overflow-hidden whitespace-nowrap tabular-nums"
    >
      <div ref={contentRef} className="flex w-max will-change-transform">
        {[0, 1].map((copy) => (
          <div
            key={copy}
            aria-hidden={!!copy}
            className="flex shrink-0 gap-24 pr-24"
          >
            {top.map((m) => {
              const mark = Number(m.markPx || 0);
              const prev = Number(m.prevDayPx || 0);
              const pct = mark && prev ? ((mark - prev) / prev) * 100 : 0;
              const pair = `${formatPerpsCoin(m.displayName || m.name)}-${
                m.quoteAsset || 'USDC'
              }`;
              return (
                <button
                  type="button"
                  key={m.name}
                  tabIndex={copy ? -1 : 0}
                  onClick={() => store.getState().selectCoin(m.name)}
                  className="flex cursor-pointer items-center gap-6 border-0 bg-transparent p-0 text-term-caption-1 text-term-text-body hover:text-term-title-1"
                >
                  <span>{pair}</span>
                  <span
                    className={
                      pct > 0
                        ? 'text-term-green-default'
                        : pct < 0
                        ? 'text-term-red-default'
                        : 'text-term-text-sec'
                    }
                  >
                    {pct > 0 ? '+' : ''}
                    {pct.toFixed(2)}%
                  </span>
                  <span className="text-term-text-foot">
                    {splitNumberByStep(mark)}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function StatusBar() {
  const { t } = useTranslation();
  const { openModal } = usePerpsNav();
  const enabled = store((s) => s.showPopularTradings);
  const initialized = store((s) => s.isInitialized);
  const ws = initialized ? getTerminalPerpsSDK().ws : undefined;
  const subscribe = useCallback(
    (update: () => void) => {
      if (!ws) return () => undefined;
      ws.on('open', update);
      ws.on('close', update);
      return () => {
        ws.off('open', update);
        ws.off('close', update);
      };
    },
    [ws]
  );
  const online = useSyncExternalStore(subscribe, () => !!ws?.isConnected);
  return (
    <section
      aria-label="Market status"
      className="flex h-32 shrink-0 items-center gap-12 overflow-hidden rounded-[6px] border border-solid border-term-line-card-lg bg-term-card-bg-large px-12"
    >
      <span
        className={cn(
          'flex h-20 items-center gap-4 rounded-[4px] border border-solid px-6',
          online
            ? 'border-term-green-4 bg-term-green-bg-1 text-term-green-default'
            : 'border-term-red-4 bg-term-red-bg-1 text-term-red-default'
        )}
      >
        <span className="h-4 w-4 rounded-full bg-current" />
        {t(
          online
            ? 'page.perpsPro.statusBar.online'
            : 'page.perpsPro.statusBar.offline'
        )}
      </span>
      {enabled && <Ticker />}
      <div className="ml-auto flex items-center gap-12 text-term-text-foot [&>button:hover]:text-term-title-1">
        <PerpsTooltip title={t('page.perpsPro.statusBar.settings')}>
          <button
            type="button"
            aria-label={t('page.perpsPro.statusBar.settings')}
            className="inline-flex items-center justify-center cursor-pointer border-0 bg-transparent p-0 text-inherit hover:text-term-title-1"
            onClick={() => openModal({ type: 'settingsDrawer' })}
          >
            <Settings viewBox="0 0 16 16" />
          </button>
        </PerpsTooltip>
        <span className="h-12 border-l border-solid border-term-line" />
        <PerpsTooltip title="Twitter">
          <button
            type="button"
            aria-label="Twitter"
            className="inline-flex items-center justify-center cursor-pointer border-0 bg-transparent p-0 text-inherit hover:text-term-title-1"
            onClick={() => openInTab('https://twitter.com/Rabby_io', false)}
          >
            <Twitter viewBox="0 0 20 20" />
          </button>
        </PerpsTooltip>
        <PerpsTooltip title="Hyperliquid Discord">
          <button
            type="button"
            aria-label="Hyperliquid Discord"
            className="inline-flex items-center justify-center cursor-pointer border-0 bg-transparent p-0 text-inherit hover:text-term-title-1"
            onClick={() => openInTab('https://discord.gg/hyperliquid', false)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M5 5 9 4l1 2h4l1-2 4 1q4 5 4 13l-5 3-2-3H8l-2 3-5-3Q1 10 5 5m3 5a2 2.5 0 1 0 .01 5A2 2.5 0 1 0 8 10m8 0a2 2.5 0 1 0 .01 5A2 2.5 0 1 0 16 10"
              />
            </svg>
          </button>
        </PerpsTooltip>
        <PerpsTooltip title="Docs">
          <button
            type="button"
            aria-label="Docs"
            className="inline-flex items-center justify-center cursor-pointer border-0 bg-transparent p-0 text-inherit hover:text-term-title-1"
            onClick={() => openInTab('https://support.rabby.io/', false)}
          >
            <Docs viewBox="0 0 20 20" />
          </button>
        </PerpsTooltip>
      </div>
    </section>
  );
}
