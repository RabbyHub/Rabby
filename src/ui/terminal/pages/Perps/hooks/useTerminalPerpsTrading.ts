import { useTranslation } from 'react-i18next';
import { playSound } from '@/ui/utils/sound';
import { terminalPerpsToast as toast } from '../components/PerpsToast';
import {
  calculateMaxScaleTotalSize,
  limitMaximum,
} from '../components/TradingPanel/utils';
import BigNumber from 'bignumber.js';
import type {
  OrderResponse,
  CancelOrderParams,
  ExchangeClient,
  LimitOrderParams,
  MarketOrderParams,
  PlaceTPSlLimitOrderParams,
  PlaceTPSlMarketOrderParams,
  TwapCancelParams,
  TwapOrderParams,
  UpdateIsolatedMarginParams,
  UpdateLeverageParams,
} from '@rabby-wallet/hyperliquid-sdk';
import {
  PERPS_BUILDER_INFO_PRO as builder,
  PERPS_MINI_USD_VALUE,
  PERPS_MIN_SWAP_AMOUNT,
  STABLECOIN_SLIPPAGE,
} from '@/constant/perps';
import { useWallet } from '@/ui/utils';
import { useTerminalPerpsStore as store } from '../store';
import type { TerminalPerpsState } from '../store';
import { assertCurrentSDK } from '../sdk';
import type {
  MarginMode,
  OrderSide,
  Position,
  PositionTriggers,
} from '../types';
import {
  calcAmountFromPercentage,
  calcOrderCost,
  calcMaxTradeSize,
  resolveProjectedLiquidationPrice,
  resolveCrossMarginAvailableAfterMaintenance,
  formatPerpsCoin,
  getErrorMessage,
  removeTrailingZeros,
  calculateScaleOrdersWithSkew,
  formatPerpsSz,
  getCoinDex,
  isBuilderFeeNotApprovedError,
} from '../utils';
import type { ScaleParams } from '../utils';
import {
  assertExchangeResult,
  getTradingSession,
  useTerminalPerpsState,
} from './useTerminalPerpsState';

import {
  collectPositionTpSlOrders,
  validatePositionTpSlTrigger,
  validatePartialTpSlTrigger,
} from '../positionTpSl';

export type PositionSnapshot = ReadonlyMap<
  string,
  Pick<Position, 'szi' | 'entryPx'>
>;
export const snapshotPositions = (positions: Position[]): PositionSnapshot =>
  new Map(positions.map(({ coin, szi, entryPx }) => [coin, { szi, entryPx }]));
export function assertPosition(p: Pick<Position, 'coin' | 'szi' | 'entryPx'>) {
  const live = store
    .getState()
    .clearinghouseState?.assetPositions.find((x) => x.position.coin === p.coin)
    ?.position;
  if (
    !live ||
    live.szi !== p.szi ||
    live.entryPx !== p.entryPx ||
    !Number.isFinite(Number(live.szi)) ||
    !Number(live.szi)
  )
    throw new Error('Position changed. Review again.');
  return live;
}
function markPrice(coin: string) {
  const s = store.getState();
  return positive(
    (s.wsActiveAssetCtx?.coin === coin
      ? s.wsActiveAssetCtx.ctx.markPx
      : undefined) ||
      s.marketDataMap[coin]?.markPx ||
      ''
  ).toFixed();
}
function currentMarket(state: TerminalPerpsState, coin = state.selectedCoin) {
  const market = state.marketDataMap[coin];
  const position = state.clearinghouseState?.assetPositions.find(
    (p) => p.position.coin === coin
  )?.position;
  const data =
    state.wsActiveAssetData?.coin === coin
      ? state.wsActiveAssetData
      : undefined;
  const leverage =
    data?.leverage.value ??
    position?.leverage.value ??
    market?.maxLeverage ??
    1;
  const effectiveMarginMode: MarginMode = market?.onlyIsolated
    ? 'isolated'
    : data?.leverage.type ??
      position?.leverage.type ??
      state.marginModePreferences[coin] ??
      'isolated';

  return { market, position, leverage, effectiveMarginMode };
}
export function deriveTradingState(state: TerminalPerpsState) {
  const {
    selectedCoin: coin,
    wsActiveAssetData: data,
    wsActiveAssetCtx: ctx,
    positionSize,
    reduceOnly,
    percentage,
  } = state;
  const { market, position, leverage, effectiveMarginMode } = currentMarket(
    state
  );
  const signed = Number(position?.szi ?? 0);
  const markPrice = Number(ctx?.ctx.markPx || market?.markPx || 0);
  const midPrice = liveMid(state, coin);
  const price = ['limit', 'stopLimit', 'takeLimit'].includes(state.orderType)
    ? Number(state.limitPrice)
    : midPrice;
  const decimals = market?.szDecimals ?? 0;
  const dex = market && state.clearinghouseStateByDex[market.dexId];
  const crossFree = resolveCrossMarginAvailableAfterMaintenance({
    dexState: dex,
    quoteAsset: market?.quoteAsset,
    tokenToAvailableAfterMaintenance:
      state.spotState.tokenToAvailableAfterMaintenance,
    userAbstraction: state.userAbstraction,
  });
  function sideInfo(side: OrderSide) {
    const isBuy = side === 'buy';
    const i = isBuy ? 0 : 1;
    const opposite = isBuy ? signed < 0 : signed > 0;
    const closable = opposite ? Math.abs(signed) : 0;
    const maxTradeSize = reduceOnly
      ? String(closable)
      : data?.maxTradeSzs[i] ??
        calcMaxTradeSize(
          data?.availableToTrade[i] ?? 0,
          leverage,
          price,
          decimals
        );
    const size =
      positionSize.inputSource === 'slider'
        ? calcAmountFromPercentage(percentage, maxTradeSize, decimals)
        : positionSize.inputSource === 'notional'
        ? formatPerpsSz(
            new BigNumber(positionSize.notionalValue).div(price).toFixed(),
            decimals
          )
        : formatPerpsSz(positionSize.amount, decimals);
    const cost = calcOrderCost(size, price, leverage, closable);

    const liqPrice =
      resolveProjectedLiquidationPrice({
        currentPosition: position,
        entryPrice: String(price),
        baseSize: size,
        marginMode: effectiveMarginMode,
        leverage,
        maxLeverage: market?.maxLeverage ?? 1,
        crossMarginAvailableAfterMaintenance: crossFree,
        side,
        pxDecimals: market?.pxDecimals ?? 2,
        assumeSufficientMargin: true,
      })?.liquidationPriceNum ?? null;
    return { size: removeTrailingZeros(size), cost, maxTradeSize, liqPrice };
  }
  return {
    buyInfo: sideInfo('buy'),
    sellInfo: sideInfo('sell'),
    effectiveMarginMode,
    leverage,
    markPrice,
    midPrice,
    position,
    market,
  };
}

export function useTerminalPerpsTradingState(coin?: string) {
  return currentMarket(store(), coin);
}

type Open<T> = Omit<T, 'builder' | 'slippage'>;
function positive(amount: string) {
  const value = new BigNumber(amount);
  if (!value.gt(0) || !value.isFinite())
    throw new Error('Enter a positive amount');
  return value;
}

function liveMid(state: TerminalPerpsState, coin: string) {
  const ctx = state.wsActiveAssetCtx;
  return Number(
    (ctx?.coin === coin ? ctx.ctx.midPx : state.marketDataMap[coin]?.midPx) || 0
  );
}
function slippage() {
  const value = store.getState().marketSlippage;
  if (!Number.isFinite(value) || value <= 0 || value >= 1)
    throw new Error('Invalid slippage');
  return value;
}
function formatTriggerPx(px?: string) {
  return px ? new BigNumber(px).toFixed() : undefined;
}
type LimitCheck = { limitPx: string; conditional: boolean };
function checkDirection(
  coin: string,
  isBuy: boolean,
  size: string,
  reduceOnly = false,
  check?: LimitCheck | ScaleParams
) {
  const state = store.getState();
  const market = state.marketDataMap[coin];
  const amount = positive(size);
  if (!coin || !market || !amount.eq(formatPerpsSz(size, market.szDecimals)))
    throw new Error('Invalid market or lot size');
  const position = state.clearinghouseState?.assetPositions.find(
    (p) => p.position.coin === coin
  )?.position;
  const signed = Number(position?.szi ?? 0);
  if (reduceOnly) {
    if (
      !Number.isFinite(signed) ||
      (isBuy ? signed >= 0 : signed <= 0) ||
      amount.gt(Math.abs(signed))
    )
      throw new Error('Reduce only must decrease the open position');
    return;
  }
  const data = state.wsActiveAssetData;
  if (
    !data ||
    data.coin !== coin ||
    data.user?.toLowerCase() !== state.currentAccount?.address.toLowerCase()
  )
    throw new Error('Waiting for trade limits');

  const decimals = market.szDecimals;
  const balance = Math.min(...data.availableToTrade.map(Number));
  const leverage = data.leverage.value;
  const closable = Math.max(0, isBuy ? -signed : signed);
  const price =
    check && 'limitPx' in check
      ? positive(check.limitPx)
      : positive(data.markPx);
  const max = new BigNumber(
    !check
      ? data.maxTradeSzs[isBuy ? 0 : 1]
      : 'limitPx' in check
      ? limitMaximum(
          balance,
          leverage,
          price.toNumber(),
          decimals,
          closable,
          check.conditional
        )
      : balance > 0 &&
        leverage > 0 &&
        check.numGrids > 1 &&
        (check.sizeSkew ?? 1) > 0
      ? calculateMaxScaleTotalSize(
          balance,
          leverage,
          check.startPrice,
          check.endPrice,
          check.numGrids,
          check.sizeSkew ?? 1,
          decimals
        )
      : data.maxTradeSzs[isBuy ? 0 : 1]
  );
  if (!max.isFinite() || amount.gt(max))
    throw new Error('Order exceeds the maximum size for this direction');
  if (
    amount.times(price).lt(PERPS_MINI_USD_VALUE) &&
    (!check || 'limitPx' in check)
  )
    throw new Error('Minimum order is $10');
}

export type EntryKind =
  | 'market'
  | 'limit'
  | 'conditionalMarket'
  | 'conditionalLimit'
  | 'scale'
  | 'twap';
export function verifyEntryResult(
  kind: EntryKind,
  result: unknown,
  expectedCount = 1
) {
  validateResult(result);
  const data = (result as {
    response?: {
      data?: {
        status?: { running?: { twapId: number }; error?: string };
        statuses?: {
          filled?: { totalSz?: string; avgPx?: string };
          resting?: { oid?: number };
        }[];
      };
    };
  }).response?.data;
  const statuses = data?.statuses ?? [];
  const first = statuses[0];
  const hasFill = (s?: { filled?: { totalSz?: string; avgPx?: string } }) =>
    Boolean(s?.filled?.totalSz && s?.filled?.avgPx);
  const hasRest = (s?: { resting?: { oid?: number } }) =>
    Boolean(s?.resting?.oid);
  const confirmed =
    kind === 'twap'
      ? Boolean(data?.status?.running?.twapId)
      : kind === 'market'
      ? hasFill(first)
      : kind === 'limit'
      ? hasFill(first) || hasRest(first)
      : kind === 'scale'
      ? statuses.length >= expectedCount && statuses.every((s) => hasRest(s))
      : hasRest(first);
  if (!confirmed)
    throw new Error(data?.status?.error || 'Unconfirmed Hyperliquid order');
  return hasFill(first)
    ? (first.filled as { totalSz: string; avgPx: string })
    : undefined;
}

function validateResult(result: unknown) {
  assertExchangeResult(result);
  const response = (result as {
    response?: {
      type?: string;
      data?: {
        statuses?: unknown[];
        error?: string;
        status?: { error?: string };
      };
    };
  }).response;
  const error = response?.data?.error || response?.data?.status?.error;
  if (error) throw new Error(error);
  if (response?.type === 'order' || response?.type === 'cancel') {
    const statuses = response.data?.statuses;
    if (!statuses?.length) throw new Error('Missing order results');
    for (const item of statuses) {
      if (item && typeof item === 'object' && 'error' in item)
        throw new Error(String(item.error));
    }
  }
}

export function useTerminalPerpsOrders(onError?: (message: string) => void) {
  const wallet = useWallet();
  const { t } = useTranslation();
  const { ensureLoginApproveSign } = useTerminalPerpsState();
  // Called by click handlers. Re-read the limits on that side at submission time.
  async function run<T>(
    execute: (client: ExchangeClient) => Promise<T>,
    needsBuilder = true,
    validate?: () => void,
    bindMarket = false
  ) {
    const initial = store.getState();
    try {
      const { exchange, sdk } = getTradingSession();
      validate?.();
      if (needsBuilder) await ensureLoginApproveSign();
      assertCurrentSDK(sdk);
      const current = store.getState();
      if (
        current.currentAccount !== initial.currentAccount ||
        (bindMarket && current.selectedCoin !== initial.selectedCoin) ||
        !current.isLogin
      )
        throw new Error('Trading session changed');
      validate?.();
      const result = await execute(exchange);
      assertCurrentSDK(sdk);
      validateResult(result);
      return result;
    } catch (error) {
      if (
        store.getState().currentAccount === initial.currentAccount &&
        isBuilderFeeNotApprovedError(error)
      )
        store.setState({ needApproveBuilderFee: true });
      onError?.(getErrorMessage(error));
      throw error;
    }
  }
  type Order = {
    coin: string;
    isBuy: boolean;
    size: string;
    reduceOnly?: boolean;
    limitPx?: string;
    triggerPx?: string;
    tpsl?: string;
  };
  const entry = <T>(
    kind: EntryKind,
    p: Order,
    execute: (ex: ExchangeClient) => Promise<T>,
    check?: LimitCheck | ScaleParams,
    expectedCount = 1
  ) =>
    run(
      execute,
      true,
      () => {
        const state = store.getState();
        if (!p.reduceOnly && !state.hasPermission)
          throw new Error(t('page.perpsPro.tradingPanel.notAvailableInRegion'));
        if (!p.reduceOnly && state.selectedCoin !== p.coin)
          throw new Error('Market changed');
        checkDirection(p.coin, p.isBuy, p.size, p.reduceOnly, check);
      },
      !p.reduceOnly
    ).then((result) => {
      const filled = verifyEntryResult(kind, result, expectedCount);
      const { coin, isBuy, size } = p;
      const state = store.getState();
      if (kind === 'limit' || kind === 'market') {
        void state
          .refreshDex(state.marketDataMap[coin].dexId)
          .catch(toast.error);
        if (filled && state.soundEnabled) playSound('/sounds/order-filled.mp3');
      }
      if (p.reduceOnly)
        void state.fetchUserHistoricalOrders().catch(toast.error);
      const key = filled
        ? 'openPositionSuccess'
        : kind === 'limit'
        ? 'openLimitOrderSuccess'
        : kind === 'conditionalMarket'
        ? 'openTPSlMarketOrderSuccess'
        : kind === 'conditionalLimit'
        ? 'openTPSlLimitOrderSuccess'
        : kind === 'scale'
        ? 'openScaleOrderSuccess'
        : 'openTWAPOrderSuccess';
      toast.success({
        title: t(
          filled
            ? 'page.perps.toast.orderFilled'
            : 'page.perps.toast.orderPlaced'
        ),
        description: t('page.perps.toast.' + key, {
          direction:
            filled && kind === 'limit'
              ? isBuy
                ? 'Bought'
                : 'Sold'
              : isBuy
              ? 'Long'
              : 'Short',
          coin: formatPerpsCoin(coin),
          size: filled?.totalSz ?? size,
          price: filled?.avgPx ?? p.triggerPx ?? p.limitPx,
          tpsl: p.tpsl === 'tp' ? 'Take profit' : 'Stop loss',
        }),
      });
      return result;
    });
  const openMarket = (p: Open<MarketOrderParams>) =>
    entry('market', p, (ex) =>
      ex.marketOrderOpen({
        ...p,
        midPx: positive(String(liveMid(store.getState(), p.coin))).toFixed(),
        tpTriggerPx: formatTriggerPx(p.tpTriggerPx),
        slTriggerPx: formatTriggerPx(p.slTriggerPx),
        slippage: slippage(),
        builder,
      })
    );
  const openLimit = (p: Open<LimitOrderParams>) => {
    const limitPx = positive(p.limitPx).toFixed();
    return entry(
      'limit',
      { ...p, limitPx },
      (ex) =>
        ex.limitOrderOpen({
          ...p,
          limitPx,
          tpTriggerPx: formatTriggerPx(p.tpTriggerPx),
          slTriggerPx: formatTriggerPx(p.slTriggerPx),
          builder,
        }),
      {
        limitPx,
        conditional: false,
      }
    );
  };
  const openTpSlMarket = (p: Open<PlaceTPSlMarketOrderParams>) => {
    const triggerPx = positive(p.triggerPx).toFixed();
    return entry('conditionalMarket', { ...p, triggerPx }, (ex) =>
      ex.placeTPSlMarketOrder({ ...p, triggerPx, builder })
    );
  };
  const openTpSlLimit = (p: Open<PlaceTPSlLimitOrderParams>) => {
    const triggerPx = positive(p.triggerPx).toFixed();
    const limitPx = positive(p.limitPx).toFixed();
    return entry(
      'conditionalLimit',
      { ...p, triggerPx, limitPx },
      (ex) => ex.placeTPSlLimitOrder({ ...p, triggerPx, limitPx, builder }),
      { limitPx, conditional: true }
    );
  };
  const openScale = (p: ScaleParams) =>
    entry(
      'scale',
      { ...p, size: p.totalSize },
      (ex) => {
        const orders = calculateScaleOrdersWithSkew(p);
        if (
          p.numGrids < 2 ||
          (p.sizeSkew ?? 1) < 0.01 ||
          (p.sizeSkew ?? 1) > 100 ||
          orders.some((o) =>
            positive(o.limitPx).times(positive(o.sz)).lt(PERPS_MINI_USD_VALUE)
          )
        )
          throw new Error('Each scale order must be at least $10');
        return ex.multiOrder({ orders, grouping: 'na', builder });
      },
      p,
      p.numGrids
    );
  const openTwap = (p: Open<TwapOrderParams>) =>
    entry('twap', { ...p, size: p.sz }, (ex) => {
      const state = store.getState();
      const mid = liveMid(state, p.coin);
      if (
        !Number.isInteger(p.durationMins) ||
        p.durationMins < 5 ||
        p.durationMins > 1440 ||
        !(mid > 0) ||
        Number(
          (Number(p.sz) / (p.durationMins * 2 + 1)).toFixed(
            state.marketDataMap[p.coin].szDecimals
          )
        ) *
          mid <
          10
      )
        throw new Error(t('page.perpsPro.tradingPanel.minimumSuborderSize'));
      return ex.placeTwapOrder({ ...p, sz: removeTrailingZeros(p.sz) });
    });

  // The SDK can throw for just one rejected leg after accepting its siblings.
  // Always reconcile before handing control back to an editable form.
  async function withOpenOrders<T>(submit: () => Promise<T>) {
    const account = store.getState().currentAccount;
    try {
      return await submit();
    } finally {
      if (account === store.getState().currentAccount)
        await store.getState().refreshOpenOrders().catch(toast.error);
    }
  }
  const cancelOrders = (orders: CancelOrderParams[]) =>
    withOpenOrders(async () => {
      if (!orders.length) throw new Error('No open orders');
      const result = await run((ex) => ex.cancelOrder(orders), false);
      // The wire protocol returns literal strings despite the SDK declaration.
      const statuses: unknown[] = result.response?.data?.statuses;
      if (
        !Array.isArray(statuses) ||
        statuses.length !== orders.length ||
        !statuses.every((item) => item === 'success')
      )
        throw new Error(t('page.perps.toast.cancelOrderError'));
      toast.success(
        t(
          orders.length === 1
            ? 'page.perps.toast.cancelOrderSuccess'
            : 'page.perps.toast.cancelAllOrderSuccess',
          { count: orders.length }
        )
      );
      return result;
    });
  const cancelOrder = (p: CancelOrderParams) => cancelOrders([p]);
  const cancelAllOrders = (coin?: string) =>
    cancelOrders(
      store
        .getState()
        .openOrders.filter(
          (o) => !o.coin.includes('@') && (!coin || o.coin === coin)
        )
        .map(({ coin, oid }) => ({ coin, oid }))
    );
  const cancelTwap = async (p: TwapCancelParams) => {
    const result = await run((ex) => ex.cancelTwapOrder(p), false);
    if (result.response?.data?.status !== 'success')
      throw new Error(t('page.perps.toast.cancelOrderError'));
    toast.success(t('page.perps.toast.cancelTWAPOrderSuccess'));
    return result;
  };
  type CloseLeg = { coin: string; isBuy: boolean };
  async function filledOrder(
    execute: (ex: ExchangeClient) => Promise<OrderResponse>,
    legs: CloseLeg[],
    validate?: () => void
  ) {
    const state = store.getState();
    try {
      const result = await run(execute, true, validate);
      const statuses = result.response?.data?.statuses;
      if (!Array.isArray(statuses) || statuses.length !== legs.length)
        throw new Error('Missing fills');
      const fills = statuses.map(({ filled }) => {
        if (!filled) throw new Error('Unconfirmed Hyperliquid fill');
        positive(filled.totalSz);
        positive(filled.avgPx);
        return filled;
      });
      fills.forEach(({ totalSz, avgPx }, i) => {
        const { coin, isBuy } = legs[i];
        toast.success({
          title: t('page.perps.toast.orderFilled'),
          description: t('page.perps.toast.openPositionSuccess', {
            direction: isBuy ? 'Bought' : 'Sold',
            coin: formatPerpsCoin(coin),
            size: totalSz,
            price: avgPx,
          }),
        });
      });
      if (store.getState().soundEnabled) playSound('/sounds/order-filled.mp3');
      return result;
    } finally {
      if (state.currentAccount === store.getState().currentAccount) {
        for (const dex of new Set(
          legs.map(
            ({ coin }) => state.marketDataMap[coin]?.dexId ?? getCoinDex(coin)
          )
        ))
          void state.refreshDex(dex).catch(toast.error);
        void state.fetchUserHistoricalOrders().catch(toast.error);
      }
    }
  }
  const closeMarket = (p: Open<MarketOrderParams>) => {
    const position = store
      .getState()
      .clearinghouseState?.assetPositions.find(
        (x) => x.position.coin === p.coin
      )?.position;
    return filledOrder(
      (ex) =>
        ex.marketOrderClose({
          ...p,
          midPx: String(liveMid(store.getState(), p.coin) || markPrice(p.coin)),
          reduceOnly: true,
          builder,
        }),
      [p],
      () => {
        if (!position) throw new Error('Position changed');
        assertPosition(position);
        checkDirection(p.coin, p.isBuy, p.size, true);
      }
    );
  };
  const closeAllPositions = (snapshot: PositionSnapshot) => {
    const confirmed = new Map(snapshot);
    const legs: CloseLeg[] = [];
    return filledOrder((ex) => {
      const clearing = store.getState().clearinghouseState;
      if (
        !clearing ||
        !confirmed.size ||
        clearing.assetPositions.length !== confirmed.size
      )
        throw new Error('Positions changed. Review again.');
      for (const {
        position: { coin, szi, entryPx },
      } of clearing.assetPositions) {
        const expected = confirmed.get(coin);
        if (
          !expected ||
          expected.szi !== szi ||
          expected.entryPx !== entryPx ||
          !Number.isFinite(Number(szi)) ||
          !Number(szi)
        )
          throw new Error('Positions changed. Review again.');
        confirmed.delete(coin);
        legs.push({ coin, isBuy: Number(szi) < 0 });
      }
      return ex.closeAllPositions(clearing, undefined, builder);
    }, legs);
  };
  const reversePosition = (position: Position) => {
    const { coin, szi } = position;
    const size = new BigNumber(szi).abs().times(2).toFixed();
    const isBuy = Number(szi) < 0;
    return filledOrder(
      (ex) =>
        ex.marketOrderClose({
          coin,
          size,
          midPx: markPrice(coin),
          isBuy,
          reduceOnly: false,
          builder,
        }),
      [{ coin, isBuy }],
      () => {
        if (!store.getState().hasPermission)
          throw new Error(t('page.perpsPro.tradingPanel.notAvailableInRegion'));
        assertPosition(position);
      }
    );
  };
  const updateMargin = async (p: UpdateIsolatedMarginParams) => {
    if (!Number.isFinite(p.value) || !p.value)
      throw new Error('Invalid margin change');
    const result = await run((ex) => ex.updateIsolatedMargin(p), false);
    const state = store.getState();
    void state
      .refreshDex(state.marketDataMap[p.coin]?.dexId ?? getCoinDex(p.coin))
      .catch(toast.error);
    toast.success({
      title: t('page.perps.toast.marginUpdated'),
      description: t(
        p.value > 0
          ? 'page.perpsDetail.PerpsEditMarginPopup.addMarginSuccess'
          : 'page.perpsDetail.PerpsEditMarginPopup.reduceMarginSuccess'
      ),
    });
    return result;
  };
  const updateMarginModeLeverage = async (p: UpdateLeverageParams) => {
    const prevMode = currentMarket(store.getState(), p.coin)
      .effectiveMarginMode;
    const result = await run(
      (ex) => ex.updateLeverage(p),
      true,
      () => {
        const state = store.getState();
        const { market, position, effectiveMarginMode } = currentMarket(
          state,
          p.coin
        );
        if (
          !state.hasPermission ||
          !market ||
          !Number.isInteger(p.leverage) ||
          p.leverage < 1 ||
          p.leverage > market.maxLeverage ||
          (market.onlyIsolated && p.isCross) ||
          (position && p.isCross !== (effectiveMarginMode === 'cross'))
        )
          throw new Error('Trading unavailable');
      }
    );
    const mode = p.isCross ? 'cross' : 'isolated';
    if (mode !== prevMode) {
      store.setState((s) => ({
        marginModePreferences: { ...s.marginModePreferences, [p.coin]: mode },
      }));
      void wallet
        .setPerpsMarginModePreference(p.coin, mode)
        .catch(() => undefined);
    }
    return result;
  };

  type Trigger = {
    triggerPx: string;
    tpsl: 'tp' | 'sl';
    size?: string;
    oid?: number;
  };
  function submitTriggers(
    position: Position,
    legs: Trigger[],
    execute: (ex: ExchangeClient) => Promise<OrderResponse>,
    singleModify = false
  ) {
    return withOpenOrders(async () => {
      const result = await run(execute, true, () => {
        const live = assertPosition(position);
        const { coin, szi } = live;
        const direction = Number(szi) > 0 ? 'Long' : 'Short';
        const mark = markPrice(coin);
        const active = collectPositionTpSlOrders(store.getState().openOrders, {
          coin,
          direction,
        });
        if (
          !legs.length ||
          new Set(legs.map((l) => l.tpsl)).size !== legs.length
        )
          throw new Error('Invalid trigger orders');
        for (const leg of legs) {
          const kind = leg.tpsl === 'tp' ? 'takeProfit' : 'stopLoss';
          const inputs = {
            kind,
            direction,
            triggerPrice: positive(leg.triggerPx).toFixed(),
            markPrice: mark,
          } as const;
          const invalid =
            leg.size !== undefined
              ? validatePartialTpSlTrigger(inputs)
              : validatePositionTpSlTrigger({
                  ...inputs,
                  liquidationPrice: live.liquidationPx || '',
                });
          if (invalid)
            throw new Error(t('page.perpsPro.positionTpSl.contextChanged'));
          if (leg.size !== undefined) {
            checkDirection(coin, direction === 'Short', leg.size, true);
            if (positive(leg.size).times(mark).lt(PERPS_MINI_USD_VALUE))
              throw new Error('Minimum order is $10');
          }
          const matching = active.filter(
            (o) =>
              o.kind === kind &&
              o.scope === (leg.size !== undefined ? 'partial' : 'position')
          );
          if (
            leg.oid !== undefined
              ? !matching.some((o) => o.oid === leg.oid)
              : leg.size === undefined && matching.length
          )
            throw new Error('Orders changed. Review again.');
        }
      });
      const statuses = result.response?.data?.statuses;
      if (singleModify && String(result.response?.type) === 'default')
        return result;
      if (
        !Array.isArray(statuses) ||
        statuses.length !== legs.length ||
        !statuses.every(
          (item) =>
            item?.resting?.oid ||
            item?.filled?.totalSz ||
            String(item) === 'success'
        )
      )
        throw new Error('Unconfirmed trigger order');
      return result;
    });
  }
  function partialOrder(
    ex: ExchangeClient,
    position: Position,
    leg: Trigger & { size: string }
  ) {
    const { coin } = position,
      isBuy = Number(position.szi) < 0;
    const triggerPx = positive(leg.triggerPx).toFixed();
    return {
      coin,
      isBuy,
      sz: leg.size,
      limitPx: ex.getSlippagePx(
        triggerPx,
        0.08,
        isBuy,
        store.getState().marketDataMap[coin].szDecimals
      ),
      reduceOnly: true,
      orderType: { trigger: { isMarket: true, triggerPx, tpsl: leg.tpsl } },
    };
  }
  const placePartialTpSlOrders = (
    position: Position,
    legs: (Trigger & { size: string })[]
  ) =>
    submitTriggers(position, legs, (ex) =>
      ex.multiOrder({
        orders: legs.map((leg) => partialOrder(ex, position, leg)),
        builder,
      })
    );
  const modifyOrder = (
    position: Position,
    leg: Trigger & { size: string; oid: number }
  ) =>
    submitTriggers(
      position,
      [leg],
      (ex) =>
        ex.modifyOrder({ ...partialOrder(ex, position, leg), oid: leg.oid }),
      true
    );
  const modifyPositionTpSl = (
    position: Position,
    legs: (Trigger & { oid: number })[]
  ) =>
    submitTriggers(position, legs, (ex) => {
      const side = (type: 'tp' | 'sl') => {
        const item = legs.find((l) => l.tpsl === type);
        return (
          item && {
            oid: item.oid,
            triggerPx: positive(item.triggerPx).toFixed(),
          }
        );
      };
      return ex.updateTpslByOrderId({
        coin: position.coin,
        isBuy: Number(position.szi) > 0,
        tp: side('tp'),
        sl: side('sl'),
      });
    });
  const setPositionTpSl = (position: Position, config: PositionTriggers) => {
    const legs: Trigger[] = [];
    if (config.enabled && config.tpTriggerPx)
      legs.push({ tpsl: 'tp', triggerPx: config.tpTriggerPx });
    if (config.enabled && config.slTriggerPx)
      legs.push({ tpsl: 'sl', triggerPx: config.slTriggerPx });
    return submitTriggers(position, legs, (ex) =>
      ex.bindTpslByOrderId({
        coin: position.coin,
        isBuy: Number(position.szi) > 0,
        builder,
        tpTriggerPx: formatTriggerPx(config.tpTriggerPx),
        slTriggerPx: formatTriggerPx(config.slTriggerPx),
      })
    );
  };
  const spotStableCoinSwap = (
    coin: 'USDT' | 'USDH' | 'USDE',
    isBuy: boolean,
    amount: string,
    midPx: string
  ) =>
    run((ex) => {
      const mid = positive(midPx);
      const input = positive(amount);
      if (input.lt(PERPS_MIN_SWAP_AMOUNT))
        throw new Error('Below the stablecoin swap minimum');
      const limitPx = mid
        .times(isBuy ? 1 + STABLECOIN_SLIPPAGE : 1 - STABLECOIN_SLIPPAGE)
        .decimalPlaces(4)
        .toFixed();
      const size = (isBuy ? input.div(mid) : input).toFixed(
        2,
        BigNumber.ROUND_DOWN
      );
      return ex.stableCoinOrder({ coin, isBuy, size, limitPx });
    }, true);
  return {
    openMarket,
    openLimit,
    openTpSlMarket,
    openTpSlLimit,
    openScale,
    openTwap,
    modifyOrder,
    placePartialTpSlOrders,
    modifyPositionTpSl,
    cancelOrders,
    cancelOrder,
    cancelAllOrders,
    cancelTwap,
    closeMarket,
    closeAllPositions,
    reversePosition,
    updateMargin,
    updateMarginModeLeverage,
    setPositionTpSl,
    spotStableCoinSwap,
  };
}
