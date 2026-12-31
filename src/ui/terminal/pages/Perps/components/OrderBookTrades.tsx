import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { splitNumberByStep, useWallet } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import { publishLastTradePrice } from '../lastTradePrice';
import { getTerminalBboSDK, getTerminalPerpsSDK } from '../sdk';
import { useTerminalPerpsStore as store } from '../store';
import type { OrderBookLevel, TradeItem } from '../types';
import {
  baseName,
  Menu,
  numberText,
  PerpsTooltip,
  surface,
  tabClass,
} from './common';
import styles from '../Perps.module.css';

type Levels = OrderBookLevel[][];
type Mode = 'Both' | 'Bids' | 'Asks';

const PERP_MAX_DECIMALS_GLOBAL = 6;

const columns =
  'grid grid-cols-[1fr_1.1fr_1.1fr] items-center gap-4 px-12 text-right tabular-nums [&>:first-child]:text-left';

function syncBboPrices(levels: Levels) {
  const bids1 = levels[0]?.[0]?.px || '';
  const bids5 = levels[0]?.[4]?.px || '';
  const asks1 = levels[1]?.[0]?.px || '';
  const asks5 = levels[1]?.[4]?.px || '';
  const prev = store.getState().bboPrices;
  if (
    prev.bids1 === bids1 &&
    prev.bids5 === bids5 &&
    prev.asks1 === asks1 &&
    prev.asks5 === asks5
  ) {
    return;
  }
  store.setState({ bboPrices: { bids1, bids5, asks1, asks5 } });
}

function formatCompact(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2)}K`;
  return `${sign}${splitNumberByStep(abs.toFixed(Math.min(decimals, 6)))}`;
}

// Desktop parity (D.6): tick options based on 6 - szDecimals and price magnitude.
export function getPerpTickOptions(
  currentPrice: number,
  szDecimals: number
): Array<{ price: string; nSigFigs?: number; mantissa?: number }> {
  if (!(currentPrice > 0)) return [{ price: '—' }];
  const maxAllowedDecimals = Math.max(0, PERP_MAX_DECIMALS_GLOBAL - szDecimals);
  const magnitude = Math.floor(Math.log10(currentPrice));
  const options: Array<{
    price: string;
    nSigFigs?: number;
    mantissa?: number;
  }> = [];
  for (let sigFigs = 5; sigFigs >= 2; sigFigs--) {
    const exponent = magnitude - sigFigs + 1;
    if (-exponent > maxAllowedDecimals) continue;
    const baseTick = Math.pow(10, exponent);
    if (sigFigs === 5) {
      for (const mult of [1, 2, 5] as const) {
        options.push({
          price: String(parseFloat((baseTick * mult).toPrecision(10))),
          nSigFigs: 5,
          mantissa: mult === 1 ? undefined : mult,
        });
      }
    } else {
      options.push({
        price: String(parseFloat(baseTick.toPrecision(10))),
        nSigFigs: sigFigs,
      });
    }
  }
  return options.length ? options : [{ price: '—' }];
}

const ORDERBOOK_FLUSH_MS = 100;
const MAX_VISIBLE_TRADES = 100;

const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));
function formatTradeTime(ms: number) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(
    d.getSeconds()
  )}`;
}

function useOrderBookLevels(
  coin: string,
  enabled: boolean,
  isDefaultAgg: boolean,
  nSigFigs?: number,
  mantissa?: number
) {
  const initialized = store((s) => s.isInitialized);
  const [levels, setLevels] = useState<Levels>([[], []]);
  const [hasLoaded, setHasLoaded] = useState(false);

  useEffect(() => {
    setLevels([[], []]);
    setHasLoaded(false);
    if (!initialized || !enabled || !coin) return;
    const { ws } = getTerminalPerpsSDK();
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    let lastCommit = 0;
    let latestBook: Levels = [[], []];
    const commit = () => {
      if (!active) return;
      lastCommit = performance.now();
      setLevels(latestBook);
      setHasLoaded(true);
      if (isDefaultAgg) syncBboPrices(latestBook);
    };
    const flush = () => {
      if (!active) return;
      if (isDefaultAgg) syncBboPrices(latestBook);
      if (frame !== undefined || timer !== undefined) return;
      const elapsed = performance.now() - lastCommit;
      if (lastCommit === 0 || elapsed >= ORDERBOOK_FLUSH_MS) {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          commit();
        });
      } else {
        timer = setTimeout(() => {
          timer = undefined;
          commit();
        }, ORDERBOOK_FLUSH_MS - elapsed);
      }
    };
    const handler = (snapshot: { coin?: string; levels?: Levels }) => {
      if (snapshot.coin && snapshot.coin !== coin) return;
      if (!snapshot.levels) return;
      latestBook = snapshot.levels;
      flush();
    };
    const sub =
      typeof ws.subscribeToFastL2 === 'function'
        ? ws.subscribeToFastL2(
            { coin, nSigFigs: nSigFigs || 5, mantissa },
            handler
          )
        : ws.subscribeToL2Book({ coin, nSigFigs, mantissa }, handler);
    return () => {
      active = false;
      sub.unsubscribe();
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [initialized, enabled, isDefaultAgg, coin, nSigFigs, mantissa]);

  return { levels, hasLoaded };
}

function depth(rows: OrderBookLevel[], count: number, quote: boolean) {
  let baseTotal = 0;
  let quoteTotal = 0;
  return rows.slice(0, count).map(({ px, sz }, index) => {
    const baseSize = Number(sz);
    const quoteSize = baseSize * Number(px);
    baseTotal += baseSize;
    quoteTotal += quoteSize;
    return {
      px,
      index,
      amount: quote ? quoteSize : baseSize,
      total: quote ? quoteTotal : baseTotal,
      baseTotal,
      quoteTotal,
    };
  });
}

const CenterPrice = React.memo(function CenterPrice({
  coin,
  decimals,
  latestTrade,
}: {
  coin: string;
  decimals: number;
  latestTrade?: TradeItem;
}) {
  const mark = store((s) =>
    Number(
      (s.wsActiveAssetCtx?.coin === coin
        ? s.wsActiveAssetCtx.ctx.markPx
        : undefined) ||
        s.marketDataMap[coin]?.markPx ||
        0
    )
  );
  return (
    <div className="flex h-40 shrink-0 items-center gap-8 px-12">
      {latestTrade?.px ? (
        <button
          type="button"
          onClick={() => store.getState().clickPrice(latestTrade.px)}
          className={cn(
            'cursor-pointer border-0 bg-transparent p-0 text-term-title-20 font-medium tabular-nums hover:underline',
            latestTrade.side === 'B'
              ? 'text-term-green-default'
              : 'text-term-red-default'
          )}
        >
          {splitNumberByStep(latestTrade.px)}
        </button>
      ) : (
        <span className="text-term-subtitle-18 font-medium text-term-title-1 tabular-nums">
          {mark > 0 ? numberText(mark, decimals) : '—'}
        </span>
      )}
      {mark > 0 && (
        <button
          type="button"
          onClick={() => store.getState().clickPrice(String(mark))}
          className="cursor-pointer border-0 bg-transparent p-0 text-term-body-14 text-term-text-sec tabular-nums hover:text-term-title-1"
        >
          {numberText(mark, decimals)}
        </button>
      )}
    </div>
  );
});

type HoverState = {
  ask: boolean;
  index: number;
  top: number;
  left: number;
  alignLeft: boolean;
};

const Book = React.memo(function Book({
  coin,
  mode,
  quote,
  base,
  decimals,
  szDecimals,
  isDefaultAgg,
  nSigFigs,
  mantissa,
  latestTrade,
}: {
  coin: string;
  mode: Mode;
  quote: boolean;
  base: string;
  decimals: number;
  szDecimals: number;
  isDefaultAgg: boolean;
  nSigFigs?: number;
  mantissa?: number;
  latestTrade?: TradeItem;
}) {
  const { t } = useTranslation();
  const { levels, hasLoaded } = useOrderBookLevels(
    coin,
    true,
    isDefaultAgg,
    nSigFigs,
    mantissa
  );
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(420);
  const [hover, setHover] = useState<HoverState | null>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setHeight(entry.contentRect.height)
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);

  const centerHeight = mode === 'Both' ? 40 : 0;
  const count = Math.max(
    1,
    Math.floor((height - centerHeight) / (mode === 'Both' ? 40 : 20))
  );
  const bids = useMemo(() => depth(levels[0] || [], count, quote), [
    levels,
    count,
    quote,
  ]);
  const asks = useMemo(() => depth(levels[1] || [], count, quote), [
    levels,
    count,
    quote,
  ]);
  // Desktop parity (D.6): depth bar always uses base-coin total over visible side(s) only.
  const maxBase = useMemo(() => {
    let max = 0;
    if (mode !== 'Bids') {
      for (const r of asks) if (r.baseTotal > max) max = r.baseTotal;
    }
    if (mode !== 'Asks') {
      for (const r of bids) if (r.baseTotal > max) max = r.baseTotal;
    }
    return max;
  }, [mode, asks, bids]);

  const handleRowHover = (
    ask: boolean,
    index: number,
    el: HTMLButtonElement
  ) => {
    const container = ref.current;
    if (!container) return;
    const rowRect = el.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const alignLeft = containerRect.left >= 190;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const centerTop = rowRect.top + rowRect.height / 2;
    setHover({
      ask,
      index,
      top: Math.min(Math.max(centerTop, 44), Math.max(44, vh - 44)),
      left: alignLeft
        ? containerRect.left - 10
        : containerRect.left + containerRect.width + 10,
      alignLeft,
    });
  };

  function renderRows(ask: boolean) {
    const list = ask ? asks : bids;
    return (
      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-hidden',
          ask && 'flex-col-reverse'
        )}
        onMouseLeave={() => setHover(null)}
      >
        {!hasLoaded
          ? Array.from({ length: Math.min(count, 10) }).map((_, i) => (
              <div
                key={i}
                className={cn(columns, 'h-20 w-full shrink-0 opacity-40')}
              >
                <span className="h-10 w-40 rounded-[3px] bg-term-card-bg-small" />
                <span className="ml-auto h-10 w-36 rounded-[3px] bg-term-card-bg-small" />
                <span className="ml-auto h-10 w-44 rounded-[3px] bg-term-card-bg-small" />
              </div>
            ))
          : list.map(({ index, amount, px, total, baseTotal }) => (
              <button
                key={index}
                type="button"
                onMouseEnter={(e) =>
                  handleRowHover(ask, index, e.currentTarget)
                }
                onClick={() => store.getState().clickPrice(px)}
                className={cn(
                  columns,
                  'group relative h-20 w-full shrink-0 cursor-pointer border-0 bg-transparent text-term-text-body',
                  hover?.ask === ask &&
                    hover.index >= index &&
                    'bg-term-card-bg-small'
                )}
              >
                <span
                  className={cn(
                    'group-hover:text-term-title-1',
                    ask ? 'text-term-red-default' : 'text-term-green-default'
                  )}
                >
                  {numberText(px, decimals)}
                </span>
                <span>{formatCompact(amount, quote ? 2 : szDecimals)}</span>
                <span>{formatCompact(total, quote ? 2 : szDecimals)}</span>
                <span
                  className={cn(
                    'absolute inset-y-0 right-0 w-(--term-depth)',
                    ask ? 'bg-term-red-bg-1' : 'bg-term-green-bg-1'
                  )}
                  style={
                    {
                      '--term-depth':
                        (maxBase ? (baseTotal / maxBase) * 100 : 0) + '%',
                    } as React.CSSProperties
                  }
                />
              </button>
            ))}
      </div>
    );
  }

  const hoveredRow = hover ? (hover.ask ? asks : bids)[hover.index] : undefined;
  const hoverOverlay =
    hover &&
    hoveredRow &&
    hoveredRow.baseTotal > 0 &&
    typeof document !== 'undefined'
      ? createPortal(
          <div
            className={cn(
              surface,
              'pointer-events-none fixed z-[1050] min-w-[180px] p-12'
            )}
            style={{
              left: hover.left,
              top: hover.top,
              transform: hover.alignLeft
                ? 'translate(-100%, -50%)'
                : 'translate(0, -50%)',
            }}
          >
            <div className="grid grid-cols-2 gap-6 tabular-nums">
              <span>{t('page.perpsPro.orderBook.avgPrice')}</span>
              <span className="text-right text-term-title-1">
                {numberText(
                  hoveredRow.quoteTotal / hoveredRow.baseTotal,
                  decimals
                )}
              </span>
              <span>{t('page.perpsPro.orderBook.sumBase', { base })}</span>
              <span className="text-right">
                {formatCompact(hoveredRow.baseTotal, szDecimals)}
              </span>
              <span>{t('page.perpsPro.orderBook.sumUsd')}</span>
              <span className="text-right">
                {formatCompact(hoveredRow.quoteTotal, 2)}
              </span>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={ref} className="flex min-h-0 flex-1 flex-col">
      {mode !== 'Bids' && renderRows(true)}
      <CenterPrice coin={coin} decimals={decimals} latestTrade={latestTrade} />
      {mode !== 'Asks' && renderRows(false)}
      {hoverOverlay}
    </div>
  );
});

function Trades({
  tape,
  szDecimals,
}: {
  tape: TradeItem[];
  szDecimals: number;
}) {
  const { t } = useTranslation();
  const visible =
    tape.length > MAX_VISIBLE_TRADES ? tape.slice(0, MAX_VISIBLE_TRADES) : tape;
  return (
    <div className={cn(styles.scroll, 'min-h-0 flex-1 overflow-auto')}>
      {visible.map((trade, idx) => (
        <button
          type="button"
          onClick={() => store.getState().clickPrice(trade.px)}
          key={`${trade.tid}-${idx}`}
          className={cn(
            columns,
            'h-20 w-full cursor-pointer border-0 bg-transparent text-term-text-body hover:bg-term-card-bg-small'
          )}
        >
          <span
            className={
              trade.side === 'B'
                ? 'text-term-green-default'
                : 'text-term-red-default'
            }
          >
            {splitNumberByStep(trade.px)}
          </span>
          <span>{formatCompact(Number(trade.sz), szDecimals)}</span>
          <span>{formatTradeTime(trade.time)}</span>
        </button>
      ))}
      {!tape.length && (
        <div className="p-24 text-center text-term-text-foot">
          {t('page.perpsPro.orderBook.noTrades')}
        </div>
      )}
    </div>
  );
}

export function OrderBookTrades() {
  const { t } = useTranslation();
  const wallet = useWallet();
  const initialized = store((s) => s.isInitialized);
  const coin = store((s) => s.selectedCoin);
  const decimals = store((s) => s.marketDataMap[coin]?.pxDecimals ?? 2);
  const szDecimals = store((s) => s.marketDataMap[coin]?.szDecimals ?? 2);
  const displayName = store((s) => s.marketDataMap[coin]?.displayName);
  const quoteAsset = store((s) => s.marketDataMap[coin]?.quoteAsset || 'USDC');
  const hasMark = store(
    (s) =>
      Number(
        (s.wsActiveAssetCtx?.coin === coin
          ? s.wsActiveAssetCtx.ctx.markPx
          : undefined) ||
          s.marketDataMap[coin]?.markPx ||
          0
      ) > 0
  );

  const [tradesTab, setTradesTab] = useState(false);
  const [mode, setMode] = useState<Mode>('Both');
  const [tick, setTick] = useState(0);

  // Continuously subscribe to trades across BOTH Order Book & Trades tabs (D.6),
  // caching latest 300 trades and publishing last trade price for tab title + center row.
  const [tape, setTape] = useState<TradeItem[]>([]);
  const [latestTrade, setLatestTrade] = useState<TradeItem | undefined>();
  const bufferRef = useRef<TradeItem[]>([]);
  const tradesTabRef = useRef(tradesTab);
  tradesTabRef.current = tradesTab;
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    bufferRef.current = [];
    setTape([]);
    setLatestTrade(undefined);
    setTick(0);
    if (!initialized || !coin) return;
    const { ws } = getTerminalPerpsSDK();
    const sub = ws.subscribeToTrades(coin, (rows) => {
      if (!Array.isArray(rows) || !rows.length || rows[0]?.coin !== coin)
        return;
      const incoming = [...rows].reverse();
      if (incoming[0]?.px) publishLastTradePrice(coin, incoming[0].px);
      bufferRef.current = [...incoming, ...bufferRef.current].slice(0, 300);
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          setLatestTrade(bufferRef.current[0]);
          if (tradesTabRef.current) {
            setTape(bufferRef.current);
          }
        });
      }
    });
    return () => {
      sub.unsubscribe();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [initialized, coin]);

  // Only subscribe a separate BBO stream when the main OrderBook isn't
  // streaming default-aggregation L2 (tick > 0 uses the dedicated BBO socket
  // to avoid channel conflict; Trades tab reuses the primary socket).
  const needsSeparateBbo = initialized && !!coin && (tick > 0 || tradesTab);
  const useSecondarySocket = tick > 0 && !tradesTab;
  useEffect(() => {
    if (!needsSeparateBbo) return;
    let frame: number | undefined;
    let latestBook: Levels | null = null;
    const sdk =
      useSecondarySocket && typeof getTerminalBboSDK === 'function'
        ? getTerminalBboSDK()
        : getTerminalPerpsSDK();
    if (!sdk?.ws?.subscribeToL2Book) return;
    const sub = sdk.ws.subscribeToL2Book({ coin }, (book) => {
      if (book.coin !== coin || !book.levels) return;
      latestBook = book.levels;
      if (frame === undefined) {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          if (latestBook) syncBboPrices(latestBook);
        });
      }
    });
    return () => {
      sub.unsubscribe();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [needsSeparateBbo, useSecondarySocket, coin]);

  // Compute tick options only when crossing the 0 -> positive markPx boundary per coin.
  const options = useMemo(() => {
    if (!hasMark) return [{ price: '—' }];
    const s = store.getState();
    const currentMark = Number(
      (s.wsActiveAssetCtx?.coin === coin
        ? s.wsActiveAssetCtx.ctx.markPx
        : undefined) ||
        s.marketDataMap[coin]?.markPx ||
        0
    );
    return getPerpTickOptions(currentMark, szDecimals);
  }, [hasMark, szDecimals, coin]);
  const aggregation = options[tick] || options[0];
  const quote = store((s) => s.quoteUnit === 'usd');
  const base = baseName(
    coin,
    displayName ? ({ displayName } as never) : undefined
  );
  const label = (key: string) => t('page.perpsPro.orderBook.' + key);

  return (
    <section
      aria-label="Order book and trades"
      className="flex h-full w-[clamp(260px,18vw,320px)] shrink-0 flex-col overflow-hidden rounded-[6px] border border-solid border-term-line bg-term-card-bg-large"
    >
      <div className="grid h-32 shrink-0 grid-cols-2 justify-items-center border-b border-solid border-term-line">
        <button
          type="button"
          className={tabClass(!tradesTab)}
          onClick={() => setTradesTab(false)}
        >
          {label('title')}
        </button>
        <button
          type="button"
          className={tabClass(tradesTab)}
          onClick={() => {
            setTape(bufferRef.current);
            setTradesTab(true);
          }}
        >
          {label('trades')}
        </button>
      </div>
      {!tradesTab && (
        <div className="flex h-32 shrink-0 items-center gap-12 px-12">
          {(['Both', 'Bids', 'Asks'] as const).map((item) => (
            <PerpsTooltip key={item} title={label('view' + item)}>
              <button
                type="button"
                aria-label={label('view' + item)}
                aria-pressed={mode === item}
                className={cn(
                  'grid h-16 w-14 cursor-pointer grid-cols-2 gap-2 border-0 bg-transparent p-0',
                  mode !== item && 'opacity-40 hover:opacity-100'
                )}
                onClick={() => setMode(item)}
              >
                <span
                  className={
                    item === 'Bids'
                      ? 'bg-term-green-default'
                      : 'bg-term-red-default'
                  }
                />
                <span className="bg-term-card-bg-small" />
                <span
                  className={
                    item === 'Asks'
                      ? 'bg-term-red-default'
                      : 'bg-term-green-default'
                  }
                />
                <span className="bg-term-card-bg-small" />
              </button>
            </PerpsTooltip>
          ))}
          <Menu label={quote ? quoteAsset : base} className="ml-auto">
            {(close) => (
              <div className="grid gap-8">
                {(['base', 'usd'] as const).map((unit) => (
                  <button
                    type="button"
                    key={unit}
                    onClick={() => {
                      close();
                      store.getState().setQuoteUnit(wallet, unit);
                    }}
                  >
                    {unit === 'base' ? base : quoteAsset}
                  </button>
                ))}
              </div>
            )}
          </Menu>
          <Menu label={aggregation.price}>
            {(close) => (
              <div className="grid gap-8">
                {options.map((opt, i) => (
                  <button
                    type="button"
                    key={opt.price}
                    onClick={() => {
                      setTick(i);
                      close();
                    }}
                  >
                    {opt.price}
                  </button>
                ))}
              </div>
            )}
          </Menu>
        </div>
      )}
      <div
        className={cn(
          columns,
          'h-24 shrink-0 whitespace-nowrap text-term-text-sec'
        )}
      >
        <span>
          {label('price')} ({quoteAsset})
        </span>
        <span>
          {label('size')} ({tradesTab || !quote ? base : quoteAsset})
        </span>
        <span>
          {tradesTab
            ? label('time')
            : label('sum') + ' (' + (quote ? quoteAsset : base) + ')'}
        </span>
      </div>
      {tradesTab ? (
        <Trades tape={tape} szDecimals={szDecimals} />
      ) : (
        <Book
          key={`${coin}-${aggregation.price}`}
          coin={coin}
          decimals={decimals}
          szDecimals={szDecimals}
          mode={mode}
          base={base}
          quote={quote}
          isDefaultAgg={tick === 0}
          latestTrade={latestTrade}
          {...aggregation}
        />
      )}
    </section>
  );
}
