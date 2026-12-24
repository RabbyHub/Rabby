import { useOrderSubmit } from '../hooks/useOrderSubmit';
import React, { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/ui/utils';
import { LimitOrderType, OrderSide } from '../../../types';
import { useTerminalPerpsOrders } from '../../../hooks/useTerminalPerpsTrading';
import { useMemoizedFn } from 'ahooks';
import { calculateScaleOrdersWithSkew } from '../../../utils';
import { validateAmountInput } from '../utils';
import { OrderSideAndFunds } from '../components/OrderSideAndFunds';
import { LimitOrderTypeSelector } from '../components/LimitOrderTypeSelector';
import { useTradingState } from '../hooks/useTradingState';
import { formatPercent, validatePriceInput } from '../../../utils';

import { calculateMaxScaleTotalSize } from '../utils';

import { PerpsCheckbox } from '../components/PanelControls';
import { PanelInput } from '../components/PanelControls';
import { TradingButton } from '../components/TradingButtons';
import { formatPerpsCoin } from '../../../utils';
import { useOrderConfirm } from '../modal/OrderConfirmProvider';
import { OrderConfirmScaleTable } from '../modal/OrderConfirmScaleTable';
import { PerpsTooltip } from '../../common';

export const ScaleTradingContainer: React.FC = () => {
  const { t } = useTranslation();

  // Scale keeps its own orderSide state (excluded from redesign)
  const [orderSide, setOrderSide] = React.useState<OrderSide>(OrderSide.BUY);
  const switchOrderSide = React.useCallback((side: OrderSide) => {
    setOrderSide(side);
  }, []);

  const {
    selectedCoin,
    positionSize,
    setPositionSize,
    currentPosition,
    markPrice,
    szDecimals,
    quoteAsset,
    leverage,
    availableBalance,
    reduceOnly,
    setReduceOnly,
    tradeSize,
    maxBuyTradeSize,
    maxSellTradeSize,
    currentMarketData,
  } = useTradingState();

  const maxTradeSize =
    orderSide === OrderSide.BUY ? maxBuyTradeSize : maxSellTradeSize;
  const [startPrice, setStartPrice] = React.useState('');
  const [endPrice, setEndPrice] = React.useState('');
  const [numGrids, setNumGrids] = React.useState('5');
  const [sizeSkew, setSizeSkew] = React.useState('1.00');
  const [limitOrderType, setLimitOrderType] = React.useState<LimitOrderType>(
    'Gtc'
  );

  useEffect(() => {
    setStartPrice('');
    setEndPrice('');
    setNumGrids('5');
    setSizeSkew('1.00');
  }, [selectedCoin]);

  // Calculate maxTradeSize for scale orders based on scale parameters
  const scaleMaxTradeSize = React.useMemo(() => {
    if (
      !startPrice ||
      !endPrice ||
      !numGrids ||
      Number(numGrids) <= 1 ||
      !sizeSkew ||
      Number(sizeSkew) <= 0 ||
      !availableBalance ||
      !leverage ||
      reduceOnly
    ) {
      return maxTradeSize;
    }

    const calculatedMaxSize = calculateMaxScaleTotalSize(
      availableBalance,
      leverage,
      startPrice,
      endPrice,
      Number(numGrids),
      Number(sizeSkew),
      szDecimals
    );

    return calculatedMaxSize;
  }, [
    reduceOnly,
    startPrice,
    endPrice,
    numGrids,
    sizeSkew,
    availableBalance,
    leverage,
    szDecimals,
    maxTradeSize,
  ]);

  const { openScale } = useTerminalPerpsOrders();

  const scaleOrders = useMemo(() => {
    try {
      return calculateScaleOrdersWithSkew({
        coin: selectedCoin,
        szDecimals,
        isBuy: orderSide === OrderSide.BUY,
        totalSize: tradeSize,
        startPrice,
        endPrice,
        sizeSkew: Number(sizeSkew),
        numGrids: Number(numGrids),
        reduceOnly,
        limitOrderType,
      });
    } catch (error) {
      return [];
    }
  }, [
    selectedCoin,
    orderSide,
    tradeSize,
    startPrice,
    endPrice,
    numGrids,
    sizeSkew,
    szDecimals,
    limitOrderType,
    reduceOnly,
  ]);

  // Form validation
  const validation = React.useMemo(() => {
    let error: string = '';
    const notionalNum = Number(positionSize.notionalValue) || 0;
    const tradeSize = Number(positionSize.amount) || 0;

    if (notionalNum === 0) {
      return { isValid: false, error: '' };
    }

    if (Number(numGrids) < 2 || Number(numGrids) > 100) {
      error = t('page.perpsPro.tradingPanel.atLeastTwoOrders');
      return { isValid: false, error };
    }

    if (startPrice && endPrice && Number(startPrice) === Number(endPrice)) {
      error = t('page.perpsPro.tradingPanel.startAndEndPriceMustBeDifferent');
      return { isValid: false, error };
    }
    if (
      !scaleOrders.length ||
      Number(sizeSkew) < 0.01 ||
      Number(sizeSkew) > 100
    )
      return { isValid: false, error: '' };
    // Check minimum order size ($10)
    const someOrderSizeIsLessThan10 = scaleOrders.some(
      (order) => Number(order.sz) * Number(order.limitPx) < 10
    );
    if (someOrderSizeIsLessThan10) {
      error = t('page.perpsPro.tradingPanel.minimumOrderSize');
      return { isValid: false, error };
    }

    if (scaleMaxTradeSize && tradeSize > Number(scaleMaxTradeSize)) {
      error = reduceOnly
        ? t('page.perpsPro.tradingPanel.reduceOnlyTooLarge')
        : t('page.perpsPro.tradingPanel.insufficientBalance');
      return { isValid: false, error };
    }

    // Check maximum position size
    const maxUsdValue = Number(currentMarketData?.maxUsdValueSize || 1000000);
    if (notionalNum > maxUsdValue) {
      error =
        t('page.perpsPro.tradingPanel.maximumOrderSize', {
          amount: `$${maxUsdValue}`,
        }) || `Maximum order size is $${maxUsdValue}`;
      return { isValid: false, error };
    }

    return {
      isValid: error === '',
      error,
    };
  }, [
    numGrids,
    sizeSkew,
    scaleOrders,
    positionSize.notionalValue,
    scaleMaxTradeSize,
    reduceOnly,
    currentMarketData,
    startPrice,
    endPrice,
    t,
    positionSize.amount,
  ]);

  const requestConfirm = useOrderConfirm();

  const {
    runAsync: handleOpenOrderRequest,
    loading: handleOpenOrderLoading,
  } = useOrderSubmit(openScale);

  const orderSummary = React.useMemo(() => {
    const scaleOrdersValue = scaleOrders.reduce((acc, order) => {
      return acc + Number(order.sz) * Number(order.limitPx);
    }, 0);

    const marginRequired = scaleOrdersValue / leverage;
    return {
      orderValue:
        scaleOrdersValue > 0
          ? `${formatNumber(scaleOrdersValue)} ${quoteAsset}`
          : `0 ${quoteAsset}`,
      marginRequired: `${formatNumber(marginRequired)} ${quoteAsset}`,
      marginUsage: `${formatNumber(
        marginRequired
      )} ${quoteAsset} (${formatPercent(
        availableBalance > 0 ? marginRequired / availableBalance : 0,
        1
      )})`,
    };
  }, [quoteAsset, scaleOrders, leverage, availableBalance]);

  // Scale always confirms: no `dontShowAgainText`, so the dialog omits the
  // opt-out row and nothing is persisted for it.
  const handlePlaceOrder = useMemoizedFn(() => {
    requestConfirm({
      type: 'scale',
      content: () => ({
        title: t('page.perpsPro.orderConfirm.orderPreview'),
        children: (
          <OrderConfirmScaleTable
            coin={selectedCoin}
            quoteAsset={quoteAsset}
            isBuy={orderSide === OrderSide.BUY}
            orders={scaleOrders}
            // "Cost" means margin everywhere else in this panel
            // (`OrderInfoGrid` renders `netNew * px / leverage` under it), and
            // the panel's own label for the notional is "Order Value". Showing
            // the notional here would overstate what leaves the balance by the
            // leverage multiple, in the one dialog that can't be turned off.
            cost={orderSummary.marginRequired}
          />
        ),
      }),
      submit: () =>
        handleOpenOrderRequest({
          coin: selectedCoin,
          isBuy: orderSide === OrderSide.BUY,
          totalSize: tradeSize,
          szDecimals,
          startPrice,
          endPrice,
          numGrids: Number(numGrids),
          sizeSkew: Number(sizeSkew),
          reduceOnly,
          limitOrderType,
        }),
    });
  });

  const handleStartPriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (validatePriceInput(value, szDecimals)) {
      setStartPrice(value);
    }
  };

  const handleEndPriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (validatePriceInput(value, szDecimals)) {
      setEndPrice(value);
    }
  };

  const validateNumberInput = (value: string) => {
    return /^[0-9]*$/.test(value);
  };

  const handleNumGridsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (validateNumberInput(value)) {
      if (Number(value) > 100) {
        setNumGrids('100');
        return;
      }
      setNumGrids(value);
    }
  };

  const validateSizeSkewInput = (value: string) => {
    if (value === '') {
      return true;
    }
    // 0.01 - 100.00，限制两位小数，最大100，不允许负号输入
    return /^(100(\.00?)?|(\d{1,2})(\.\d{0,2})?)$/.test(value);
  };

  const handleSizeSkewChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (validateSizeSkewInput(value)) {
      setSizeSkew(value);
    }
  };

  return (
    <div className="flex flex-col gap-[12px]">
      <OrderSideAndFunds
        availableBalance={availableBalance}
        quoteAsset={quoteAsset}
      />

      <div className="flex flex-col gap-[6px] mt-[6px]">
        <span className="text-term-text-foot text-term-caption-1">
          {t('page.perpsPro.tradingPanel.startPrice')}
        </span>
        <PanelInput
          value={startPrice}
          onChange={handleStartPriceChange}
          className="text-left"
          suffix={
            <span className="text-term-body-14 text-term-title-1">
              {quoteAsset}
            </span>
          }
        />
      </div>

      <div className="flex flex-col gap-[6px] mt-[6px]">
        <span className="text-term-text-foot text-term-caption-1">
          {t('page.perpsPro.tradingPanel.endPrice')}
        </span>
        <PanelInput
          value={endPrice}
          onChange={handleEndPriceChange}
          className="text-left"
          suffix={
            <span className="text-term-body-14 text-term-title-1">
              {quoteAsset}
            </span>
          }
        />
      </div>

      <div className="flex flex-col gap-[6px] mt-[6px]">
        <span className="text-term-text-foot text-term-caption-1">
          {t('page.perpsPro.tradingPanel.size')}
        </span>
        <PanelInput
          value={positionSize.amount}
          onChange={(e) => {
            const val = e.target.value;
            if (validateAmountInput(val, szDecimals)) {
              const notionalValue =
                val && markPrice ? (Number(val) * markPrice).toFixed(2) : '';
              setPositionSize({
                amount: val,
                notionalValue,
                inputSource: 'amount',
              });
            }
          }}
          className="text-left"
          suffix={
            <span className="text-term-body-14 text-term-title-1">
              {formatPerpsCoin(selectedCoin)}
            </span>
          }
        />
      </div>

      <div className="flex flex-col gap-[6px] mt-[6px]">
        <span className="text-term-text-foot text-term-caption-1">
          {t('page.perpsPro.tradingPanel.orderCount')}
        </span>
        <PanelInput
          value={numGrids}
          onChange={handleNumGridsChange}
          className="text-left"
        />
      </div>

      <div className="flex flex-col gap-[6px] mt-[6px]">
        <PerpsTooltip title={t('page.perpsPro.tradingPanel.sizeSkewTooltip')}>
          <span className="w-fit text-term-text-foot underline decoration-dashed">
            {t('page.perpsPro.tradingPanel.sizeSkew')}
          </span>
        </PerpsTooltip>
        <PanelInput
          value={sizeSkew}
          onChange={handleSizeSkewChange}
          className="text-left"
        />
      </div>

      {/* Action Radio */}
      <div className="flex flex-col gap-[6px]">
        <span className="text-term-text-foot text-term-caption-1">
          {t('page.perpsPro.tradingPanel.action')}
        </span>
        <div className="flex items-center gap-[16px]">
          <PerpsCheckbox
            variant="radio"
            checked={orderSide === OrderSide.BUY}
            onChange={() => switchOrderSide(OrderSide.BUY)}
            title={t('page.perpsPro.tradingPanel.Buy')}
          />
          <PerpsCheckbox
            variant="radio"
            checked={orderSide === OrderSide.SELL}
            onChange={() => switchOrderSide(OrderSide.SELL)}
            title={t('page.perpsPro.tradingPanel.Sell')}
          />
        </div>
      </div>

      {/* Reduce Only + TIF */}
      <div className="flex items-center justify-between">
        <PerpsCheckbox
          checked={reduceOnly}
          onChange={setReduceOnly}
          tooltipText={t(
            currentPosition
              ? 'page.perpsPro.tradingPanel.reduceOnlyTips'
              : 'page.perpsPro.tradingPanel.reduceOnlyNoPositionTips'
          )}
          title={t('page.perpsPro.tradingPanel.reduceOnly')}
          disabled={!currentPosition}
        />
        <LimitOrderTypeSelector
          value={limitOrderType}
          onChange={setLimitOrderType}
        />
      </div>

      {/* Place Order */}
      <TradingButton
        loading={handleOpenOrderLoading}
        onClick={handlePlaceOrder}
        disabled={!validation.isValid}
        error={validation.error}
        isValid={validation.isValid}
        orderSide={orderSide}
        titleText={t('page.perpsPro.tradingPanel.placeOrder')}
      />

      {/* Order Summary */}
      <div className="space-y-[6px]">
        <div className="flex items-center justify-between">
          <span className="text-term-text-foot text-term-caption-2">
            {t('page.perpsPro.tradingPanel.orderValue')}
          </span>
          <span className="text-term-text-body text-term-caption-2">
            {orderSummary.orderValue}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-term-text-foot text-term-caption-2">
            {t('page.perpsPro.tradingPanel.marginUsage')}
          </span>
          <span className="text-term-text-body text-term-caption-2">
            {orderSummary.marginUsage}
          </span>
        </div>
      </div>
    </div>
  );
};
