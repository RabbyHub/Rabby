import { useTerminalPerpsStore as store } from '../../../store';
import { useWallet } from '@/ui/utils';
import React, { useCallback, useMemo } from 'react';
import {
  OrderSide,
  TradingPosition as Position,
  PositionSize,
  TPSLConfig,
  SizeDisplayUnit,
  OrderSideInfo,
} from '../../../types';
import {
  resolveCrossMarginAvailableAfterMaintenance,
  resolveProjectedLiquidationPrice,
} from '../../../utils';
import { useMemoizedFn } from 'ahooks';
import BigNumber from 'bignumber.js';
import { splitNumberByStep } from '@/ui/utils';
import { calcAmountFromPercentage } from '../utils';
import { useTranslation } from 'react-i18next';

/**
 * @param readOnly Skip the hook's write-back effects. Set it when the caller
 * only reads derived numbers — the confirmation dialog's live cells each
 * instantiate this hook, and without it every one of them would re-run the
 * reduce-only reset below and dispatch on mount.
 */
export const useTradingState = ({ readOnly = false } = {}) => {
  const { t } = useTranslation();

  const wallet = useWallet();
  const clearinghouseState = store((s) => s.clearinghouseState);
  const selectedCoin = store((s) => s.selectedCoin);
  const currentPerpsAccount = store((s) => s.currentAccount);
  const marketDexId = store((s) => s.marketDataMap[s.selectedCoin]?.dexId);
  const marketQuoteAsset = store(
    (s) => s.marketDataMap[s.selectedCoin]?.quoteAsset
  );
  const marketSzDecimals = store(
    (s) => s.marketDataMap[s.selectedCoin]?.szDecimals
  );
  const marketPxDecimals = store(
    (s) => s.marketDataMap[s.selectedCoin]?.pxDecimals
  );
  const marketMaxLeverage = store(
    (s) => s.marketDataMap[s.selectedCoin]?.maxLeverage
  );
  const marketMaxUsdValueSize = store(
    (s) => s.marketDataMap[s.selectedCoin]?.maxUsdValueSize
  );
  const markPrice = store((s) =>
    Number(
      (s.wsActiveAssetCtx?.coin === s.selectedCoin
        ? s.wsActiveAssetCtx.ctx.markPx
        : undefined) ||
        s.marketDataMap[s.selectedCoin]?.markPx ||
        0
    )
  );
  const midPrice = store((s) =>
    Number(
      (s.wsActiveAssetCtx?.coin === s.selectedCoin
        ? s.wsActiveAssetCtx.ctx.midPx
        : undefined) ||
        s.marketDataMap[s.selectedCoin]?.midPx ||
        0
    )
  );
  const wsActiveAssetData = store((s) => s.wsActiveAssetData);
  const positionSize = store((s) => s.positionSize);
  const percentage = store((s) => s.percentage);
  const tpslConfig = store((s) => s.tpslConfig);
  const reduceOnly = store((s) => s.reduceOnly);
  const sizeDisplayUnit = store((s) => s.sizeDisplayUnit);
  const dexClearinghouseStates = store((s) => s.clearinghouseStateByDex);
  const tokenToAvailableAfterMaintenance = store(
    (s) => s.spotState.tokenToAvailableAfterMaintenance
  );
  const userAbstraction = store((s) => s.userAbstraction);
  const resetForm = store((s) => s.resetTradingState);
  const currentMarketData = useMemo(
    () =>
      marketSzDecimals !== undefined
        ? {
            dexId: marketDexId ?? '',
            quoteAsset: marketQuoteAsset ?? 'USDC',
            szDecimals: marketSzDecimals,
            pxDecimals: marketPxDecimals ?? 2,
            maxLeverage: marketMaxLeverage ?? 25,
            maxUsdValueSize: marketMaxUsdValueSize,
          }
        : null,
    [
      marketDexId,
      marketQuoteAsset,
      marketSzDecimals,
      marketPxDecimals,
      marketMaxLeverage,
      marketMaxUsdValueSize,
    ]
  );
  const setPositionSize = useMemoizedFn(
    (size: React.SetStateAction<PositionSize>) =>
      store.setState((s) => {
        const next = typeof size === 'function' ? size(s.positionSize) : size;
        if (
          next.amount === s.positionSize.amount &&
          next.notionalValue === s.positionSize.notionalValue &&
          next.inputSource === s.positionSize.inputSource
        ) {
          return s;
        }
        return { positionSize: next };
      })
  );
  const setPercentage = useMemoizedFn((percentage: number) =>
    store.setState({ percentage })
  );
  const setTpslConfig = useMemoizedFn(
    (config: React.SetStateAction<TPSLConfig>) =>
      store.setState((s) => ({
        tpslConfig:
          typeof config === 'function' ? config(s.tpslConfig) : config,
      }))
  );
  const setReduceOnly = useMemoizedFn((value: React.SetStateAction<boolean>) =>
    store.setState((s) => ({
      reduceOnly: typeof value === 'function' ? value(s.reduceOnly) : value,
    }))
  );
  const setSizeDisplayUnit = useMemoizedFn((unit: SizeDisplayUnit) =>
    store.getState().setQuoteUnit(wallet, unit)
  );
  // Get current position for selected coin
  const currentPosition: Position | null = React.useMemo(() => {
    const position = clearinghouseState?.assetPositions?.find(
      (item) => item.position.coin === selectedCoin
    );
    if (!position || !Number(position.position.szi)) return null;

    const p = position.position;
    return {
      size: Math.abs(Number(p.szi || 0)),
      side: Number(p.szi || 0) > 0 ? ('Long' as const) : ('Short' as const),
      entryPrice: Number(p.entryPx || 0),
      leverage: Number(p.leverage.value || 1),
      marginUsed: Number(p.marginUsed || 0),
      liquidationPrice: Number(p.liquidationPx || 0),
      unrealizedPnl: Number(p.unrealizedPnl || 0),
    };
  }, [clearinghouseState, selectedCoin]);

  const szDecimals = currentMarketData?.szDecimals ?? 4;
  const pxDecimals = currentMarketData?.pxDecimals ?? 2;
  const maxLeverage = currentMarketData?.maxLeverage || 25;
  const leverage = wsActiveAssetData?.leverage.value || maxLeverage;
  const leverageType = wsActiveAssetData?.leverage.type || 'isolated';

  // Scoped to the selected market's DEX and collateral token. Summing every
  // DEX's `crossMarginSummary` instead collapses a unified account down to the
  // perp DEXs' own equity — its collateral sits in the spot account — and
  // pushes the estimate right up against the mark.
  const crossMarginAvailable = React.useMemo(
    () =>
      resolveCrossMarginAvailableAfterMaintenance({
        dexState: dexClearinghouseStates?.[currentMarketData?.dexId ?? ''],
        quoteAsset: currentMarketData?.quoteAsset,
        tokenToAvailableAfterMaintenance,
        userAbstraction,
      }),
    [
      dexClearinghouseStates,
      currentMarketData?.dexId,
      currentMarketData?.quoteAsset,
      tokenToAvailableAfterMaintenance,
      userAbstraction,
    ]
  );

  // Available balance - direction-agnostic min of buy/sell available.
  const availableToBuy = wsActiveAssetData?.availableToTrade?.[0];
  const availableToSell = wsActiveAssetData?.availableToTrade?.[1];
  const availableBalance = React.useMemo(() => {
    const buy = Number(availableToBuy || 0);
    const sell = Number(availableToSell || 0);
    return Math.min(buy, sell);
  }, [availableToBuy, availableToSell]);

  const rawMaxBuyTradeSize = wsActiveAssetData?.maxTradeSzs[0];
  const rawMaxSellTradeSize = wsActiveAssetData?.maxTradeSzs[1];

  // Override with position size when reduceOnly
  const maxBuyTradeSize = reduceOnly
    ? currentPosition?.side === 'Short'
      ? currentPosition.size.toString()
      : '0'
    : rawMaxBuyTradeSize;
  const maxSellTradeSize = reduceOnly
    ? currentPosition?.side === 'Long'
      ? currentPosition.size.toString()
      : '0'
    : rawMaxSellTradeSize;

  // Calculate trade amount (notional value)
  const tradeUsdAmount = React.useMemo(() => {
    return Number(positionSize.notionalValue) || 0;
  }, [positionSize.notionalValue]);

  // Calculate margin required
  const marginRequired = React.useMemo(() => {
    return tradeUsdAmount / leverage;
  }, [tradeUsdAmount, leverage]);

  // Calculate trade size (in base asset) — reference value for shared validation
  const tradeSize = React.useMemo(() => {
    if (!tradeUsdAmount) return '0';
    return positionSize.amount;
  }, [positionSize.amount, tradeUsdAmount]);

  // Direction-specific trade sizes (percentage mode uses direction-specific max)
  const buyTradeSize = useMemo(() => {
    if (positionSize.inputSource === 'slider' && percentage > 0) {
      return calcAmountFromPercentage(percentage, maxBuyTradeSize, szDecimals);
    }
    return tradeSize;
  }, [
    positionSize.inputSource,
    percentage,
    maxBuyTradeSize,
    szDecimals,
    tradeSize,
  ]);

  const sellTradeSize = useMemo(() => {
    if (positionSize.inputSource === 'slider' && percentage > 0) {
      return calcAmountFromPercentage(percentage, maxSellTradeSize, szDecimals);
    }
    return tradeSize;
  }, [
    positionSize.inputSource,
    percentage,
    maxSellTradeSize,
    szDecimals,
    tradeSize,
  ]);

  // Calculate net new size for a given direction (after closing existing opposite position)
  const calcNetNewSize = useCallback(
    (direction: 'Long' | 'Short', dirSize: number) => {
      if (dirSize === 0 || !currentPosition) return dirSize;
      const posSize = currentPosition.size;
      const posSide = currentPosition.side;
      // Same direction: all is new opening
      if (
        (direction === 'Long' && posSide === 'Long') ||
        (direction === 'Short' && posSide === 'Short')
      ) {
        return dirSize;
      }
      // Opposite direction: first closes existing, remainder is new opening
      return Math.max(0, dirSize - posSize);
    },
    [currentPosition]
  );

  const projectedPosition = React.useMemo(
    () =>
      currentPosition
        ? {
            entryPx: String(currentPosition.entryPrice),
            marginUsed: String(currentPosition.marginUsed),
            szi: String(
              currentPosition.side === 'Long'
                ? currentPosition.size
                : -currentPosition.size
            ),
          }
        : null,
    [currentPosition]
  );

  const quoteAsset = currentMarketData?.quoteAsset || 'USDC';
  // Calculate liquidation price and cost for a direction
  // orderPrice: optional override (e.g. limitPrice), defaults to markPrice
  const calcDirectionInfo = useCallback(
    (
      direction: 'Long' | 'Short',
      dirTradeSize: string,
      orderPrice?: number | string
    ) => {
      const pxBN = new BigNumber(orderPrice ?? markPrice);
      const sizeBN = new BigNumber(dirTradeSize || 0);
      if (!pxBN.gt(0) || !leverage || sizeBN.isZero()) {
        return { liqPrice: '', liqPriceNum: null, cost: `0 ${quoteAsset}` };
      }

      const netNew = calcNetNewSize(direction, sizeBN.toNumber());
      const netNewBN = new BigNumber(netNew);

      // Cost
      let cost = `0 ${quoteAsset}`;
      if (!reduceOnly && netNewBN.gt(0)) {
        const netNewMargin = netNewBN.times(pxBN).dividedBy(leverage);
        cost = `${splitNumberByStep(netNewMargin.toFixed(2))} ${quoteAsset}`;
      }

      const projected = resolveProjectedLiquidationPrice({
        baseSize: sizeBN.toFixed(),
        crossMarginAvailableAfterMaintenance: crossMarginAvailable,
        currentPosition: projectedPosition,
        entryPrice: pxBN.toFixed(),
        leverage,
        marginMode: leverageType,
        maxLeverage,
        pxDecimals,
        side: direction === 'Long' ? 'buy' : 'sell',
        // The pro panel keeps quoting while the typed size exceeds what the
        // balance can fund (submission is blocked elsewhere), so price the
        // order as if the margin were there instead of showing `-`.
        assumeSufficientMargin: true,
      });
      if (!projected) {
        return { liqPrice: '-', liqPriceNum: null, cost };
      }
      return {
        liqPrice: `${splitNumberByStep(
          projected.liquidationPrice
        )} ${quoteAsset}`,
        liqPriceNum: projected.liquidationPriceNum,
        cost,
      };
    },
    [
      crossMarginAvailable,
      markPrice,
      leverageType,
      leverage,
      reduceOnly,
      maxLeverage,
      pxDecimals,
      calcNetNewSize,
      projectedPosition,
      quoteAsset,
    ]
  );

  const buyDirInfo = useMemo(() => calcDirectionInfo('Long', buyTradeSize), [
    calcDirectionInfo,
    buyTradeSize,
  ]);
  const sellDirInfo = useMemo(() => calcDirectionInfo('Short', sellTradeSize), [
    calcDirectionInfo,
    sellTradeSize,
  ]);

  const maxBuyDisplay = maxBuyTradeSize || '0';
  const maxSellDisplay = maxSellTradeSize || '0';

  // Build OrderSideInfo for both sides
  const buyInfo: OrderSideInfo = useMemo(
    () => ({
      liqPrice: buyDirInfo.liqPrice,
      liqPriceNum: buyDirInfo.liqPriceNum,
      cost: buyDirInfo.cost,
      max: maxBuyDisplay,
    }),
    [buyDirInfo, maxBuyDisplay]
  );

  const sellInfo: OrderSideInfo = useMemo(
    () => ({
      liqPrice: sellDirInfo.liqPrice,
      liqPriceNum: sellDirInfo.liqPriceNum,
      cost: sellDirInfo.cost,
      max: maxSellDisplay,
    }),
    [sellDirInfo, maxSellDisplay]
  );

  React.useEffect(() => {
    if (readOnly) return;
    if (!currentPosition && reduceOnly) {
      setReduceOnly(false);
    }
  }, [currentPosition, readOnly, setReduceOnly, reduceOnly]);

  // Calculate margin usage percentage
  const marginUsage = React.useMemo(() => {
    if (reduceOnly) {
      return '-';
    }
    if (!availableBalance || availableBalance === 0) return '0.0%';
    const usage = (marginRequired / availableBalance) * 100;
    return `${Math.min(usage, 100).toFixed(1)}%`;
  }, [marginRequired, availableBalance, reduceOnly]);

  const handleTPSLEnabledChange = useMemoizedFn((enabled: boolean) => {
    setTpslConfig({ ...tpslConfig, enabled });
  });

  // Validate TP/SL for a specific direction (called when button is clicked)
  const validateTpslForSide = useMemoizedFn(
    (
      side: OrderSide,
      customOrderPrice?: number | string
    ): {
      valid: boolean;
      errors: { tp?: string; sl?: string };
    } => {
      if (!tpslConfig.enabled) return { valid: true, errors: {} };

      const errors: { tp?: string; sl?: string } = {};
      const orderPrice = Number(customOrderPrice ?? markPrice);
      const isLong = side === OrderSide.BUY;

      // Get the trigger price for this direction
      const tpTrigger = isLong
        ? Number(tpslConfig.takeProfit.buyTriggerPrice)
        : Number(tpslConfig.takeProfit.sellTriggerPrice);
      const slTrigger = isLong
        ? Number(tpslConfig.stopLoss.buyTriggerPrice)
        : Number(tpslConfig.stopLoss.sellTriggerPrice);

      // Check if TP/SL has a value configured but trigger price resolved to <= 0
      const tpHasValue = !!tpslConfig.takeProfit.value;
      const slHasValue = !!tpslConfig.stopLoss.value;
      const tpIsNonPriceMode = tpslConfig.takeProfit.settingMode !== 'price';
      const slIsNonPriceMode = tpslConfig.stopLoss.settingMode !== 'price';

      // TP validation
      if (tpHasValue && tpIsNonPriceMode && !tpTrigger) {
        errors.tp = t('page.perpsPro.tradingPanel.tpTriggerPriceIsZero', {
          side: isLong
            ? t('page.perpsPro.tradingPanel.sideLongBuy')
            : t('page.perpsPro.tradingPanel.sideShortSell'),
        });
      } else if (tpTrigger) {
        if (isLong && tpTrigger <= orderPrice) {
          errors.tp = t(
            'page.perpsPro.tradingPanel.tpTriggerMoreThanOrderPrice'
          );
        }
        if (!isLong && tpTrigger >= orderPrice) {
          errors.tp = t(
            'page.perpsPro.tradingPanel.tpTriggerLessThanOrderPrice'
          );
        }
      }

      // SL validation
      if (slHasValue && slIsNonPriceMode && !slTrigger) {
        errors.sl = t('page.perpsPro.tradingPanel.slTriggerPriceIsZero', {
          side: isLong
            ? t('page.perpsPro.tradingPanel.sideLongBuy')
            : t('page.perpsPro.tradingPanel.sideShortSell'),
        });
      } else if (slTrigger) {
        if (isLong && slTrigger >= orderPrice) {
          errors.sl = t(
            'page.perpsPro.tradingPanel.slTriggerLessThanOrderPrice'
          );
        }
        if (!isLong && slTrigger <= orderPrice) {
          errors.sl = t(
            'page.perpsPro.tradingPanel.slTriggerMoreThanOrderPrice'
          );
        }
      }

      return {
        valid: Object.keys(errors).length === 0,
        errors,
      };
    }
  );

  const tpslConfigHasError = useMemo(() => {
    return (
      tpslConfig.enabled &&
      Boolean(tpslConfig.takeProfit.error || tpslConfig.stopLoss.error)
    );
  }, [
    tpslConfig.enabled,
    tpslConfig.takeProfit.error,
    tpslConfig.stopLoss.error,
  ]);

  return {
    currentPerpsAccount,
    leverageType,
    selectedCoin,
    positionSize,
    setPositionSize,
    currentPosition,
    markPrice,
    midPrice,
    szDecimals,
    pxDecimals,
    maxLeverage,
    leverage,
    availableBalance,
    reduceOnly,
    setReduceOnly,
    tradeUsdAmount,
    marginRequired,
    tradeSize,
    buyEstLiqPrice: buyDirInfo.liqPrice,
    sellEstLiqPrice: sellDirInfo.liqPrice,
    buyInfo,
    sellInfo,
    maxBuyTradeSize,
    maxSellTradeSize,
    marginUsage,
    currentMarketData,
    percentage,
    setPercentage,
    tpslConfig,
    tpslConfigHasError,
    setTpslConfig,
    handleTPSLEnabledChange,
    resetForm,
    validateTpslForSide,
    sizeDisplayUnit,
    setSizeDisplayUnit,
    reduceOnlyBuyDisabled: reduceOnly && currentPosition?.side === 'Long',
    reduceOnlySellDisabled: reduceOnly && currentPosition?.side === 'Short',
    calcDirectionInfo,
    buyTradeSize,
    sellTradeSize,
    quoteAsset,
  };
};
