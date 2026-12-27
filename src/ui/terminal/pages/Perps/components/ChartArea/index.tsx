import { ReactComponent as ScrollArrow } from '@/ui/assets/arrow-right-cc.svg';
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { splitNumberByStep } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import {
  getLastTradePrice,
  subscribeLastTradePrice,
} from '../../lastTradePrice';
import { useTerminalPerpsStore as store } from '../../store';
import { formatPerpsCoin } from '../../utils';
import { PerpsTooltip } from '../common';
import { CoinSelector } from './CoinSelector';
import { TerminalTradingViewChart } from './TerminalTradingViewChart';
import styles from '../../Perps.module.css';

const ORIGINAL_TITLE = 'Rabby Wallet';

const PX_FORMAT: BigNumber.Format = {
  decimalSeparator: '.',
  groupSeparator: ',',
  groupSize: 3,
};

function formatFixedPx(value: string | number, decimals: number) {
  const bn = new BigNumber(value);
  if (!bn.isFinite()) return '-';
  return bn.abs().toFormat(decimals, PX_FORMAT);
}

type Direction = 'up' | 'down' | 'flat';

function useTickDirection(
  coin: string,
  price: number,
  initial: Direction
): Direction {
  const [state, setState] = useState<{
    coin: string;
    price: number;
    direction: Direction;
  }>({ coin, price, direction: initial });

  if (state.coin !== coin || state.price !== price) {
    let nextDirection = state.direction;
    if (state.coin !== coin || !state.price) {
      nextDirection = initial;
    } else if (price > state.price) {
      nextDirection = 'up';
    } else if (price < state.price) {
      nextDirection = 'down';
    }
    setState({ coin, price, direction: nextDirection });
  }
  return state.direction;
}

function Countdown() {
  const seconds = () => 3600 - (Math.floor(Date.now() / 1000) % 3600);
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const timer = setInterval(() => setLeft(seconds()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      {[Math.floor(left / 60), left % 60]
        .map((v) => String(v).padStart(2, '0'))
        .join(':')}
    </>
  );
}

function StatLabel({ label, tooltip }: { label: string; tooltip?: string }) {
  if (!tooltip) {
    return <span className="text-term-text-sec">{label}</span>;
  }
  return (
    <PerpsTooltip title={tooltip} placement="bottom">
      <span className="cursor-default text-term-text-sec underline decoration-dashed underline-offset-4">
        {label}
      </span>
    </PerpsTooltip>
  );
}

export function ChartArea() {
  const { t } = useTranslation();
  const coin = store((s) => s.selectedCoin);
  const marketMeta = store((s) => s.marketDataMap[coin]);
  const wsActiveAssetCtx = store((s) => s.wsActiveAssetCtx);
  const statsRef = useRef<HTMLDivElement>(null);
  const [arrows, setArrows] = useState<[boolean, boolean]>([false, false]);

  // Field-level merge matching Desktop CoinSelector (D.3)
  const currentMarket = useMemo(() => {
    const base = marketMeta || ({} as Partial<NonNullable<typeof marketMeta>>);
    if (wsActiveAssetCtx && wsActiveAssetCtx.coin === coin) {
      return { ...base, ...wsActiveAssetCtx.ctx };
    }
    return base;
  }, [marketMeta, wsActiveAssetCtx, coin]);

  const pxDecimals = marketMeta?.pxDecimals ?? 2;
  const markPx = currentMarket.markPx;
  const prevDayPx = currentMarket.prevDayPx;
  const titleBase = formatPerpsCoin(marketMeta?.displayName || coin);

  // Live document.title tracks last traded price, falling back to markPx (D.3).
  const titleMetaRef = useRef({ coin, markPx, pxDecimals, titleBase });
  titleMetaRef.current = { coin, markPx, pxDecimals, titleBase };

  useEffect(() => {
    const px = getLastTradePrice(coin) ?? markPx;
    document.title = px
      ? `$${formatFixedPx(px, pxDecimals)} | ${titleBase} | Rabby`
      : ORIGINAL_TITLE;
  }, [coin, markPx, titleBase, pxDecimals]);

  useEffect(() => {
    const unsub = subscribeLastTradePrice((latest) => {
      const { coin: c, pxDecimals: d, titleBase: tb } = titleMetaRef.current;
      if (latest.coin === c) {
        document.title = latest.price
          ? `$${formatFixedPx(latest.price, d)} | ${tb} | Rabby`
          : ORIGINAL_TITLE;
      }
    });
    return () => {
      unsub();
      document.title = ORIGINAL_TITLE;
    };
  }, []);

  const priceChange =
    markPx && prevDayPx ? Number(markPx) - Number(prevDayPx) : 0;
  const priceChangePct =
    markPx && prevDayPx && Number(prevDayPx)
      ? (priceChange / Number(prevDayPx)) * 100
      : 0;
  const isPriceUp = priceChange > 0;
  const isPriceDown = priceChange < 0;
  const changeColorClass = isPriceUp
    ? 'text-term-green-default'
    : isPriceDown
    ? 'text-term-red-default'
    : 'text-term-text-sec';

  const tickDirection = useTickDirection(
    coin,
    Number(markPx || 0),
    isPriceUp ? 'up' : isPriceDown ? 'down' : 'flat'
  );
  const priceColorClass =
    tickDirection === 'up'
      ? 'text-term-green-default'
      : tickDirection === 'down'
      ? 'text-term-red-default'
      : 'text-term-text-sec';

  useLayoutEffect(() => {
    const el = statsRef.current;
    if (!el) return;
    const measure = () =>
      setArrows([
        el.scrollLeft > 1,
        el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
      ]);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [coin]);

  const fundingNum = Number(currentMarket.funding || 0);

  return (
    <section
      aria-label="Market chart"
      className="flex h-full min-w-[540px] flex-1 flex-col overflow-hidden rounded-[6px] border border-solid border-term-line bg-term-card-bg-large"
    >
      <div className="flex h-[55px] shrink-0 items-center gap-20 border-b border-solid border-term-line px-12 whitespace-nowrap tabular-nums">
        <CoinSelector />
        <div className="flex min-w-[96px] shrink-0 flex-col items-start">
          <span
            className={cn('text-term-title-20 font-medium', priceColorClass)}
          >
            {markPx ? formatFixedPx(markPx, pxDecimals) : '-'}
          </span>
          {markPx && prevDayPx ? (
            <span className={cn('text-term-caption-1', changeColorClass)}>
              {isPriceUp ? '+' : isPriceDown ? '-' : ''}
              {formatFixedPx(priceChange, pxDecimals)} / {isPriceUp ? '+' : ''}
              {priceChangePct.toFixed(2)}%
            </span>
          ) : (
            <span className="text-term-caption-1 text-term-text-sec">-</span>
          )}
        </div>

        <div className="relative flex min-w-0 flex-1 items-center">
          {arrows[0] && (
            <button
              type="button"
              aria-label="Scroll stats left"
              onClick={() =>
                statsRef.current?.scrollBy({ left: -200, behavior: 'smooth' })
              }
              className="mr-4 shrink-0 cursor-pointer border-0 bg-transparent px-4 text-term-body-16 text-term-text-foot hover:text-term-title-1"
            >
              <ScrollArrow
                viewBox="0 0 20 20"
                className="shrink-0 block h-16 w-16 rotate-180"
              />
            </button>
          )}
          <div
            ref={statsRef}
            className={cn(
              styles.scroll,
              'flex min-w-0 flex-1 items-center gap-24 overflow-x-auto'
            )}
          >
            <div className="flex flex-col gap-2">
              <StatLabel
                label={t('page.perpsPro.chatArea.mark')}
                tooltip={t('page.perpsPro.chatArea.markTips')}
              />
              <span className="text-term-text-body">
                {markPx ? `$${formatFixedPx(markPx, pxDecimals)}` : '-'}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <StatLabel
                label={t('page.perpsPro.chatArea.oracle')}
                tooltip={t('page.perpsPro.chatArea.oracleTips')}
              />
              <span className="text-term-text-body">
                {currentMarket.oraclePx
                  ? `$${formatFixedPx(currentMarket.oraclePx, pxDecimals)}`
                  : '-'}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <StatLabel label={t('page.perpsPro.chatArea.24hVol')} />
              <span className="text-term-text-body">
                {currentMarket.dayNtlVlm
                  ? `$${splitNumberByStep(
                      Number(currentMarket.dayNtlVlm).toFixed(2)
                    )}`
                  : '-'}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <StatLabel
                label={t('page.perpsPro.chatArea.openInterest')}
                tooltip={t('page.perpsPro.chatArea.openInterestTips')}
              />
              <span className="text-term-text-body">
                {currentMarket.openInterest && markPx
                  ? `$${splitNumberByStep(
                      (
                        Number(currentMarket.openInterest) * Number(markPx)
                      ).toFixed(2)
                    )}`
                  : '-'}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <StatLabel
                label={t('page.perpsPro.chatArea.fundingCountdown')}
                tooltip={t('page.perpsPro.chatArea.fundingTips')}
              />
              {currentMarket.funding ? (
                <span>
                  <span
                    className={
                      fundingNum > 0
                        ? 'text-term-green-default'
                        : 'text-term-red-default'
                    }
                  >
                    {(fundingNum * 100).toFixed(4)}%
                  </span>
                  <span className="text-term-text-body">
                    {' '}
                    / <Countdown />
                  </span>
                </span>
              ) : (
                <span className="text-term-text-foot">-</span>
              )}
            </div>
          </div>
          {arrows[1] && (
            <button
              type="button"
              aria-label="Scroll stats right"
              onClick={() =>
                statsRef.current?.scrollBy({ left: 200, behavior: 'smooth' })
              }
              className="ml-4 shrink-0 cursor-pointer border-0 bg-transparent px-4 text-term-body-16 text-term-text-foot hover:text-term-title-1"
            >
              <ScrollArrow
                viewBox="0 0 20 20"
                className="shrink-0 block h-16 w-16"
              />
            </button>
          )}
        </div>
      </div>
      <TerminalTradingViewChart />
    </section>
  );
}
