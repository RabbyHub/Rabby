import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconEmpty } from '@/ui/assets/perps/IconHistoryEmpty.svg';
import { useTerminalPerpsStore as store } from '../../store';
import type { MarketData } from '../../types';
import { Pair, PerpsTooltip, SortIcon, numberText } from '../common';
import { terminalPerpsToast as toast } from '../PerpsToast';
import styles from '../../Perps.module.css';

const REFRESH_COOLDOWN_MS = 30_000;
const VIRTUAL_THRESHOLD = 40;
const EST_ROW_HEIGHT = 44;
const OVERSCAN = 6;
const DEFAULT_VIEWPORT_HEIGHT = 360;

const lastRefreshByLoader = new WeakMap<
  () => Promise<void>,
  { address: string; time: number }
>();

export const action =
  'cursor-pointer text-term-blue-default hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40';

const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));
export const time = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(
    d.getDate()
  )} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};

export const signedUsd = (n: number, digits = 2) =>
  (n < 0 ? '-' : '+') + '$' + numberText(Math.abs(n), digits, true);

export function useRefresh(load: () => Promise<void>) {
  const address = store((s) => s.currentAccount?.address ?? '');
  useEffect(() => {
    if (!address) return;
    const now = Date.now();
    const prev = lastRefreshByLoader.get(load);
    if (
      prev &&
      prev.address === address &&
      now - prev.time < REFRESH_COOLDOWN_MS
    ) {
      return;
    }
    lastRefreshByLoader.set(load, { address, time: now });
    let active = true;
    void load().catch((e) => {
      if (active) {
        lastRefreshByLoader.delete(load);
        toast.error(e);
      }
    });
    return () => {
      active = false;
    };
  }, [load, address]);
}

export const Coin = React.memo(function Coin({ coin }: { coin: string }) {
  const { t } = useTranslation();
  const logoUrl = store((s) => s.marketDataMap[coin]?.logoUrl);
  const displayName = store((s) => s.marketDataMap[coin]?.displayName);
  const quoteAsset = store((s) => s.marketDataMap[coin]?.quoteAsset);
  const dexId = store((s) => s.marketDataMap[coin]?.dexId);
  const market = useMemo(
    () =>
      logoUrl || displayName || quoteAsset || dexId
        ? ({ logoUrl, displayName, quoteAsset, dexId } as MarketData)
        : undefined,
    [logoUrl, displayName, quoteAsset, dexId]
  );
  return (
    <button
      className="hover:underline"
      onClick={() => {
        if (coin.startsWith('@'))
          toast.error(t('page.terminal.perps.spotTradingUnavailable'));
        else store.getState().selectCoin(coin);
      }}
    >
      <Pair coin={coin} market={market} />
    </button>
  );
});

export function Hint({
  children,
  title,
}: {
  children: React.ReactNode;
  title: React.ReactNode;
}) {
  return (
    <PerpsTooltip title={title}>
      <span className="underline decoration-dashed underline-offset-4">
        {children}
      </span>
    </PerpsTooltip>
  );
}

export function FundingTitle() {
  const { t } = useTranslation();
  return (
    <Hint
      title={
        <Trans
          i18nKey="page.perpsPro.userInfo.tab.fundingTipsBold"
          components={{
            positive: <strong className="text-term-green-default" />,
            negative: <strong className="text-term-red-default" />,
          }}
        />
      }
    >
      {t('page.perpsPro.userInfo.tab.funding')}
    </Hint>
  );
}

export function ReduceOnlyTitle() {
  const { t } = useTranslation();
  return (
    <Hint title={t('page.perpsPro.userInfo.openOrders.reduceOnly')}>
      {t('page.perpsPro.userInfo.openOrders.ro')}
    </Hint>
  );
}

export type Column<T> = {
  title: React.ReactNode;
  sort?: (row: T) => number | string;
  render: (row: T) => React.ReactNode;
};

export function CommonTable<T>({
  columns,
  rows,
  rowKey,
  initial = 0,
  ascending = false,
  empty,
  className,
  onRow,
  expanded,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  initial?: number;
  ascending?: boolean;
  empty: string;
  className?: string;
  onRow?: (row: T) => void;
  expanded?: (row: T) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const [sort, setSort] = useState({ index: initial, asc: ascending });
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const hasSort = Boolean(columns[sort.index]?.sort);

  // Key sorting on data & sort state only — callers define `columns` inline,
  // so putting `columns[sort.index].sort` in deps would re-sort 2,000 rows on
  // every parent render.
  const sorted = useMemo(() => {
    const order = columnsRef.current[sort.index]?.sort;
    if (!order || rows.length <= 1) return rows;
    return [...rows].sort((a, b) => {
      const x = order(a);
      const y = order(b);
      const diff =
        typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y);
      return sort.asc ? diff : -diff;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort.index, sort.asc, hasSort]);

  const virtualized = !expanded && sorted.length > VIRTUAL_THRESHOLD;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRafRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!virtualized || !el) return;
    const measure = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [virtualized]);

  if (sorted.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 text-center">
        <RcIconEmpty className="text-term-text-foot" />
        <div className="text-term-caption-1 text-term-text-foot">
          {t('page.perpsPro.userInfo.emptyMessage.' + empty)}
        </div>
      </div>
    );
  }

  let visibleRows = sorted;
  let topPad = 0;
  let bottomPad = 0;
  if (virtualized) {
    const start = Math.max(
      0,
      Math.floor(scrollTop / EST_ROW_HEIGHT) - OVERSCAN
    );
    const visibleCount = Math.ceil(
      (viewportHeight || DEFAULT_VIEWPORT_HEIGHT) / EST_ROW_HEIGHT
    );
    const end = Math.min(sorted.length, start + visibleCount + OVERSCAN * 2);
    visibleRows = sorted.slice(start, end);
    topPad = start * EST_ROW_HEIGHT;
    bottomPad = Math.max(0, (sorted.length - end) * EST_ROW_HEIGHT);
  }

  const handleScroll = virtualized
    ? (e: React.UIEvent<HTMLDivElement>) => {
        const nextTop = e.currentTarget.scrollTop;
        if (scrollRafRef.current !== null) return;
        scrollRafRef.current = requestAnimationFrame(() => {
          scrollRafRef.current = null;
          setScrollTop(nextTop);
        });
      }
    : undefined;

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="min-h-0 flex-1 overflow-auto"
    >
      <table
        className={cn(
          'w-full text-left font-term text-term-caption-1 whitespace-nowrap tabular-nums [&_td]:px-12 [&_td]:py-8 [&_th]:px-12 [&_th]:py-10 [&_th]:font-medium',
          className
        )}
      >
        <thead
          className={cn(
            styles.cardHeader,
            'sticky top-0 z-10 text-term-text-sec'
          )}
        >
          <tr>
            {columns.map(({ title, sort: sortable }, i) => {
              const active = sort.index === i;
              const sortOrder = active
                ? sort.asc
                  ? ('ascend' as const)
                  : ('descend' as const)
                : null;
              return (
                <th
                  key={i}
                  aria-sort={
                    !active ? undefined : sort.asc ? 'ascending' : 'descending'
                  }
                >
                  {sortable ? (
                    <button
                      type="button"
                      className={cn(
                        'group inline-flex cursor-pointer items-center border-0 bg-transparent p-0 transition-colors',
                        active
                          ? 'text-term-title-1'
                          : 'text-term-text-sec hover:text-term-title-1'
                      )}
                      onClick={() => {
                        if (scrollRef.current) scrollRef.current.scrollTop = 0;
                        setScrollTop(0);
                        setSort((prev) => ({
                          index: i,
                          asc: prev.index === i && !prev.asc,
                        }));
                      }}
                    >
                      {title}
                      <span
                        className={cn(
                          'ml-4 inline-flex h-12 w-12 items-center justify-center transition-opacity',
                          active
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        )}
                      >
                        <SortIcon order={sortOrder} />
                      </span>
                    </button>
                  ) : (
                    title
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {topPad > 0 && (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                className="border-0 p-0"
                style={{ height: topPad }}
              />
            </tr>
          )}
          {visibleRows.map((row) => {
            const extra = expanded?.(row);
            return (
              <React.Fragment key={rowKey(row)}>
                <tr
                  className={cn(
                    'hover:bg-term-card-bg-large',
                    onRow && 'cursor-pointer'
                  )}
                  onClick={(e) => {
                    if (
                      !(e.target as HTMLElement).closest(
                        'button,input,select,a'
                      )
                    )
                      onRow?.(row);
                  }}
                >
                  {columns.map((col, i) => (
                    <td key={i}>{col.render(row)}</td>
                  ))}
                </tr>
                {extra && (
                  <tr className="bg-term-card-bg-large">
                    <td colSpan={columns.length}>{extra}</td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
          {bottomPad > 0 && (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                className="border-0 p-0"
                style={{ height: bottomPad }}
              />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
