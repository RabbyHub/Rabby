import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import BigNumber from 'bignumber.js';
import {
  formatUsdValue,
  openInTab,
  splitNumberByStep,
  useWallet,
} from '@/ui/utils';
import { usePreferenceStore } from '@/ui/state/preference';
import { getTerminalPerpsSDK } from '../../sdk';
import { useTerminalPerpsStore as store } from '../../store';
import type {
  MarketData,
  OpenOrder,
  Position,
  SizeDisplayUnit,
} from '../../types';
import { baseName } from '../common';
import { terminalPerpsToast as toast } from '../PerpsToast';
import { candleFeed, intervals, resolutions } from './candles';

const channel = 'rabby-tradingview-bridge-v1';
const origin = process.env.DEBUG
  ? 'https://tradingview-test.vercel.app'
  : 'https://tradingview.rabby.io';
const src =
  origin +
  '/?source=rabby&version=' +
  encodeURIComponent(process.env.release || '0');
const widgetConfig = {
  disabled_features: [
    'symbol_search_hot_key',
    'header_symbol_search',
    'header_saveload',
    'header_quick_search',
    'header_settings',
    'header_layouttoggle',
    'legend_inplace_edit',
    'volume_force_overlay',
    'widget_logo',
    'header_compare',
    'right_toolbar',
    'trading_account_manager',
    'header_screenshot',
  ],
  enabled_features: [
    'iframe_loading_compatibility_mode',
    'hide_left_toolbar_by_default',
  ],
  favorites: { intervals: ['15', '60', '240', '1D', '1W'] },
  time_frames: [],
};
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC';

function firstPositiveValue(
  ...values: Array<string | number | undefined | null>
): string | number | undefined {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const bn = new BigNumber(value || 0);
    if (bn.isFinite() && bn.gt(0)) return value;
  }
  return undefined;
}

function firstNonZeroValue(
  ...values: Array<string | number | undefined | null>
): string | number | undefined {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const bn = new BigNumber(value || 0);
    if (bn.isFinite() && !bn.isZero()) return value;
  }
  return undefined;
}

function isTriggerOrder(order: OpenOrder): boolean {
  const orderType = String(order.orderType || '').toLowerCase();
  return (
    Boolean(order.isTrigger) ||
    orderType.includes('trigger') ||
    orderType.includes('stop') ||
    orderType.includes('take profit')
  );
}

export function buildChartLineTagInfo({
  symbol,
  market,
  position,
  orders,
  unit,
  pxDecimals,
}: {
  symbol: string;
  market?: MarketData;
  position?: Position;
  orders: OpenOrder[];
  unit: SizeDisplayUnit;
  pxDecimals: number;
}) {
  const quote = market?.quoteAsset || 'USDC';
  const base = baseName(symbol, market);
  const markPrice = Number(market?.markPx || 0);

  const formatSignedUsdValue = (value?: BigNumber) => {
    if (!value || !value.isFinite()) return '';
    const prefix = value.gt(0) ? '+' : value.lt(0) ? '-' : '';
    return `${prefix}${formatUsdValue(value.abs().toFixed())}`;
  };

  const getPositionTpslExpectedPnl = (
    triggerPx?: string | number
  ): BigNumber | undefined => {
    if (!position) return undefined;
    const triggerPrice = new BigNumber(triggerPx || 0);
    const entryPrice = new BigNumber(position.entryPx || 0);
    const signedSize = new BigNumber(position.szi || 0);
    if (
      !triggerPrice.isFinite() ||
      triggerPrice.lte(0) ||
      !entryPrice.isFinite() ||
      entryPrice.lte(0) ||
      !signedSize.isFinite() ||
      signedSize.isZero()
    ) {
      return undefined;
    }
    const size = signedSize.abs();
    return signedSize.gt(0)
      ? triggerPrice.minus(entryPrice).times(size)
      : entryPrice.minus(triggerPrice).times(size);
  };

  const formatSize = (size?: string | number, price?: string | number) => {
    const sizeBn = new BigNumber(size || 0).abs();
    if (!sizeBn.isFinite() || sizeBn.isZero()) return '';
    if (unit === 'usd') {
      const sizePrice = Number(price || markPrice || 0);
      if (!Number.isFinite(sizePrice) || sizePrice <= 0) return '';
      return `${splitNumberByStep(
        sizeBn.times(sizePrice).toFixed(2)
      )} ${quote}`;
    }
    return `${splitNumberByStep(sizeBn.toString())} ${base}`;
  };

  const currentOrders = orders
    .filter(
      (order) =>
        order.coin === symbol &&
        !String(order.orderType || '')
          .toLowerCase()
          .includes('twap')
    )
    .map((order) => {
      const trigger = isTriggerOrder(order);
      const linePrice = Number(
        (trigger
          ? firstPositiveValue(order.triggerPx, order.limitPx)
          : firstPositiveValue(order.limitPx, order.triggerPx)) || 0
      );
      const orderSize =
        firstPositiveValue(order.sz, order.origSz) ??
        (trigger ? firstNonZeroValue(position?.szi) : undefined);
      const expectedPnl = order.isPositionTpsl
        ? getPositionTpslExpectedPnl(linePrice)
        : undefined;
      return {
        id: order.oid,
        oid: order.oid,
        side: order.side,
        orderType: order.orderType,
        tpslType:
          order.orderType === 'Take Profit Market'
            ? 'tp'
            : order.orderType === 'Stop Market'
            ? 'sl'
            : undefined,
        triggerCondition: order.triggerCondition,
        isTrigger: order.isTrigger,
        isPositionTpsl: order.isPositionTpsl,
        reduceOnly: order.reduceOnly,
        price: linePrice,
        limitPx: order.limitPx,
        triggerPx: order.triggerPx,
        sz: order.sz,
        origSz: order.origSz,
        size: formatSize(orderSize, linePrice),
        expectedPnl: expectedPnl?.toFixed(),
        expectedPnlText: formatSignedUsdValue(expectedPnl),
      };
    });

  const liquidationPrice = Number(
    Number(position?.liquidationPx || 0).toFixed(pxDecimals)
  );
  const entryPrice = Number(position?.entryPx || 0);

  return {
    entryPrice,
    liquidationPrice,
    currentOrders,
    position: position
      ? {
          entryPrice,
          avgPrice: entryPrice,
          pnl: position.unrealizedPnl,
          unrealizedPnl: position.unrealizedPnl,
          size: formatSize(position.szi, market?.markPx),
          sz: formatSize(position.szi, market?.markPx),
          szi: position.szi,
          liquidationPrice,
          liquidationPx: liquidationPrice,
        }
      : undefined,
  };
}

function useChartState() {
  const symbol = store((s) => s.selectedCoin);
  const position = store(
    (s) =>
      s.clearinghouseState?.assetPositions.find(
        (p) => p.position.coin === symbol
      )?.position
  );
  const orders = store((s) => s.openOrders);
  const unit = store((s) => s.sizeDisplayUnit);
  const interval = store((s) => s.candleInterval);
  const quoteAsset = store((s) => s.marketDataMap[symbol]?.quoteAsset);
  const displayName = store((s) => s.marketDataMap[symbol]?.displayName);
  const basePxDecimals = store((s) => s.marketDataMap[symbol]?.pxDecimals ?? 2);
  const scaledPxDecimals = store((s) => {
    const m = s.marketDataMap[symbol];
    const mark = Number(m?.markPx);
    return mark > 0
      ? Math.max(
          0,
          Math.min(m.pxDecimals, 4 - Math.floor(Math.log10(0.95 * mark)))
        )
      : m?.pxDecimals ?? 2;
  });
  const needsLiveMark = Boolean(position) && unit === 'usd';
  const liveMarkPx = store((s) =>
    needsLiveMark ? s.marketDataMap[symbol]?.markPx : undefined
  );
  const market = useMemo(
    () =>
      ({
        quoteAsset,
        displayName,
        pxDecimals: basePxDecimals,
        markPx: liveMarkPx,
      } as MarketData),
    [quoteAsset, displayName, basePxDecimals, liveMarkPx]
  );
  const language = (usePreferenceStore((s) => s.locale) || 'en')
    .toLowerCase()
    .split(/[-_]/)[0];
  const locale =
    language === 'de'
      ? 'de_DE'
      : language === 'th'
      ? 'th_TH'
      : [
          'zh',
          'ja',
          'ko',
          'fr',
          'es',
          'it',
          'ru',
          'tr',
          'pt',
          'vi',
          'id',
        ].includes(language)
      ? language
      : 'en';
  const resolution =
    resolutions.find((r) => intervals[r] === interval?.toLowerCase()) || '15';
  const pxDecimals = scaledPxDecimals;

  const lineTagInfo = useMemo(
    () =>
      buildChartLineTagInfo({
        symbol,
        market,
        position,
        orders,
        unit,
        pxDecimals,
      }),
    [symbol, market, position, orders, unit, pxDecimals]
  );

  return {
    symbol,
    theme: 'dark',
    isDarkTheme: true,
    timezone,
    locale,
    resolution,
    pxDecimals,
    lineTagInfo,
    widgetConfig,
  };
}

export const TerminalTradingViewChart = React.memo(
  function TerminalTradingViewChart() {
    const wallet = useWallet();
    const state = useChartState();
    const { symbol, resolution, pxDecimals, lineTagInfo, locale } = state;
    const frame = useRef<HTMLIFrameElement>(null);
    const latest = useRef(state);
    const feedRef = useRef<ReturnType<typeof candleFeed> | null>(null);
    const lastPriceLinesSigRef = useRef<string>('');
    const [generation, reload] = useState(0);
    const initialized = store((s) => s.isInitialized);

    useLayoutEffect(() => {
      latest.current = state;
    });

    function command(name: string, payload?: unknown) {
      frame.current?.contentWindow?.postMessage(
        { channel, kind: 'command', command: name, payload },
        origin
      );
    }

    useEffect(() => {
      lastPriceLinesSigRef.current = '';
      command('setSymbolInterval', { symbol, resolution });
    }, [symbol, resolution]);
    useEffect(() => {
      command('setPriceScale', { pxDecimals });
    }, [pxDecimals]);
    useEffect(() => {
      const sig = JSON.stringify(lineTagInfo);
      if (sig === lastPriceLinesSigRef.current) return;
      lastPriceLinesSigRef.current = sig;
      command('setPriceLines', lineTagInfo);
    }, [lineTagInfo]);
    useEffect(() => {
      command('setLocale', { locale });
    }, [locale]);

    // Swap candle feed cleanly per coin without tearing down the iframe (D.5).
    useLayoutEffect(() => {
      if (!initialized) return;
      const target = frame.current?.contentWindow;
      if (!target) return;
      const feed = candleFeed(symbol, (subscriberUID, bar) =>
        target.postMessage(
          {
            channel,
            kind: 'event',
            event: 'realtimeBar',
            payload: { subscriberUID, bar },
          },
          origin
        )
      );
      feedRef.current = feed;
      return () => {
        if (feedRef.current === feed) feedRef.current = null;
        feed.dispose();
      };
    }, [symbol, generation, initialized]);

    useLayoutEffect(() => {
      if (!initialized) return;
      const { ws } = getTerminalPerpsSDK();
      const target = frame.current!.contentWindow!;
      let active = true,
        loaded = false,
        recover = !navigator.onLine;
      const waiters = new Set<() => void>();

      function precision(sym: string) {
        return new Promise<number>((resolve) => {
          const finish = () => {
            clearTimeout(timer);
            unsubscribe();
            waiters.delete(finish);
            resolve(latest.current.pxDecimals);
          };
          const timer = setTimeout(finish, 3000);
          const unsubscribe = store.subscribe((s) => {
            if (s.marketDataMap[sym]?.markPx) queueMicrotask(finish);
          });
          waiters.add(finish);
          if (store.getState().marketDataMap[sym]?.markPx) finish();
        });
      }

      const disconnect = () => {
        recover = true;
      };
      const restore = () => {
        if (!active || !recover) return;
        recover = false;
        if (loaded) command('resetData');
        else {
          active = false;
          reload((n) => n + 1);
        }
      };

      async function receive(event: MessageEvent) {
        const msg = event.data;
        if (
          !active ||
          event.origin !== origin ||
          event.source !== target ||
          msg?.channel !== channel
        )
          return;
        if (msg.kind === 'event') {
          if (
            msg.event === 'intervalChanged' &&
            resolutions.includes(msg.payload?.resolution)
          ) {
            const candleInterval = intervals[
              msg.payload.resolution
            ].toUpperCase();
            if (candleInterval !== store.getState().candleInterval) {
              store.setState({ candleInterval });
              void wallet
                .setPerpsCandleInterval(candleInterval)
                .catch(toast.error);
            }
          }
          if (
            msg.event === 'openExternalUrl' &&
            typeof msg.payload?.url === 'string'
          ) {
            try {
              const parsed = new URL(msg.payload.url);
              if (
                parsed.protocol === 'https:' &&
                (parsed.hostname === 'tradingview.com' ||
                  parsed.hostname.endsWith('.tradingview.com'))
              ) {
                openInTab(parsed.toString(), false);
              }
            } catch {
              /* ignore invalid URL */
            }
          }
          return;
        }
        if (msg.kind !== 'request') return;
        const answer = (result?: unknown, error?: string) => {
          if (active && frame.current?.contentWindow === target)
            target.postMessage(
              {
                channel,
                kind: 'response',
                id: msg.id,
                ok: !error,
                result,
                error,
              },
              origin
            );
        };
        try {
          const p = msg.params || {};
          const currentSymbol = latest.current.symbol;
          if (p.symbol && p.symbol !== currentSymbol)
            throw new Error('Stale chart symbol');
          const feed = feedRef.current;
          switch (msg.method) {
            case 'getState':
              return answer(latest.current);
            case 'onReady':
              return answer({
                supports_search: false,
                supports_group_request: false,
                supports_marks: false,
                supports_timescale_marks: false,
                supports_time: false,
                supported_resolutions: resolutions,
              });
            case 'resolveSymbol':
              return answer({
                name: currentSymbol,
                ticker: currentSymbol,
                description: currentSymbol,
                type: 'crypto',
                session: '24x7',
                timezone,
                minmov: 1,
                pricescale: 10 ** (await precision(currentSymbol)),
                has_intraday: true,
                has_weekly_and_monthly: true,
                supported_resolutions: resolutions,
                intraday_multipliers: resolutions.slice(0, 7),
                data_status: 'streaming',
                volume_precision: 2,
              });
            case 'getBars': {
              if (!resolutions.includes(p.resolution) || !feed)
                throw new Error('Invalid resolution');
              const result = await feed.history(
                intervals[p.resolution],
                p.periodParams
              );
              loaded = true;
              return answer(result);
            }
            case 'subscribeBars':
              if (
                !resolutions.includes(p.resolution) ||
                typeof p.subscriberUID !== 'string' ||
                !feed
              )
                throw new Error('Invalid subscription');
              feed.subscribe(p.subscriberUID, intervals[p.resolution]);
              return answer({ ok: true });
            case 'unsubscribeBars':
              feed?.remove(p.subscriberUID);
              return answer({ ok: true });
            default:
              throw new Error('Unsupported chart method');
          }
        } catch (e) {
          answer(undefined, String(e));
        }
      }

      const closeMenu = () => command('closeDisplayMenu');
      ws.on('close', disconnect);
      ws.on('open', restore);
      window.addEventListener('message', receive);
      window.addEventListener('offline', disconnect);
      window.addEventListener('online', restore);
      document.addEventListener('pointerdown', closeMenu, true);
      return () => {
        active = false;
        waiters.forEach((f) => f());
        ws.off('close', disconnect);
        ws.off('open', restore);
        window.removeEventListener('message', receive);
        window.removeEventListener('offline', disconnect);
        window.removeEventListener('online', restore);
        document.removeEventListener('pointerdown', closeMenu, true);
      };
    }, [generation, wallet, initialized]);

    return initialized ? (
      <iframe
        key={generation}
        title="tradingview-advanced-chart"
        ref={frame}
        src={src}
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups"
        allowFullScreen
        className="min-h-0 w-full flex-1 border-0"
      />
    ) : (
      <div className="min-h-0 flex-1 animate-pulse bg-term-card-bg-input" />
    );
  }
);
