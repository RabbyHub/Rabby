import { triggerError } from '../utils';
import { useOrderSubmit } from '../hooks/useOrderSubmit';
import React, { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsOrders } from '../../../hooks/useTerminalPerpsTrading';
import { useMemoizedFn } from 'ahooks';
import { OrderSideAndFunds } from '../components/OrderSideAndFunds';
import { PositionSizeInputAndSlider } from '../components/PositionSizeInputAndSlider';
import { useTradingState } from '../hooks/useTradingState';
import { validatePriceInput } from '../../../utils';

import { useClickedPrice } from '../hooks/useClickedPrice';
import { PerpsCheckbox } from '../components/PanelControls';
import { PanelInput } from '../components/PanelControls';
import { TradingButtons } from '../components/TradingButtons';
import { OrderInfoGrid } from '../components/OrderInfoGrid';
import { calcAmountFromPercentage } from '../utils';
import { useDirectionMaxGate } from '../hooks/useDirectionMaxGate';
import { terminalPerpsToast as perpsToast } from '../../PerpsToast';
import {
  useOrderConfirm,
  ValidationReportedError,
} from '../modal/OrderConfirmProvider';
import { LiveLiquidation } from '../modal/OrderConfirmLiveValues';
import { buildTakeOrStopConfirmContent } from './takeOrStopConfirmContent';

interface TakeOrStopMarket {
  takeOrStop: 'tp' | 'sl';
}

/**
 * The order exactly as it will be sent, snapshotted when the button is clicked.
 * `size` is re-derived from streaming maxes in slider mode, so the dialog and
 * the submit have to read it from the same snapshot or they drift apart while
 * the dialog is up.
 */
interface ConditionalMarketOrder {
  isBuy: boolean;
  size: string;
  triggerPx: string;
  reduceOnly: boolean;
}

export const TakeOrStopMarketTradingContainer: React.FC<TakeOrStopMarket> = ({
  takeOrStop,
}) => {
  const { t } = useTranslation();

  const {
    selectedCoin,
    positionSize,
    setPositionSize,
    currentPosition,
    markPrice,
    midPrice,
    szDecimals,
    pxDecimals,
    availableBalance,
    quoteAsset,
    reduceOnly,
    setReduceOnly,
    tradeSize,
    buyInfo,
    sellInfo,
    maxBuyTradeSize,
    maxSellTradeSize,
    currentMarketData,
    percentage,
    setPercentage,
    sizeDisplayUnit,
    setSizeDisplayUnit,
    reduceOnlyBuyDisabled,
    reduceOnlySellDisabled,
  } = useTradingState();
  const [triggerPrice, setTriggerPrice] = React.useState('');

  useEffect(() => {
    setTriggerPrice('');
  }, [selectedCoin]);

  const isStopLoss = takeOrStop === 'sl';

  // Form validation (direction-agnostic; the per-side max gate lives at the buttons)
  const validation = useMemo(() => {
    const tradeSize = Number(positionSize.amount) || 0;
    const notionalNum = tradeSize * Number(markPrice || 0);

    if (!triggerPrice || Number(triggerPrice) <= 0) {
      return { isValid: false, error: '' };
    }

    if (notionalNum === 0) {
      return { isValid: false, error: '' };
    }

    // Check minimum order size ($10)
    if (notionalNum > 0 && notionalNum < 10) {
      return {
        isValid: false,
        error: t('page.perpsPro.tradingPanel.minimumOrderSize'),
      };
    }

    // Check maximum position size
    const maxUsdValue = Number(currentMarketData?.maxUsdValueSize || 1000000);
    if (notionalNum > maxUsdValue) {
      return {
        isValid: false,
        error:
          t('page.perpsPro.tradingPanel.maximumOrderSize', {
            amount: `$${maxUsdValue}`,
          }) || `Maximum order size is $${maxUsdValue}`,
      };
    }

    return { isValid: true, error: '' };
  }, [positionSize.amount, markPrice, currentMarketData, triggerPrice, t]);

  const checkDirectionMax = useDirectionMaxGate({
    positionSize,
    maxBuyTradeSize,
    maxSellTradeSize,
  });

  const { openTpSlMarket } = useTerminalPerpsOrders();

  const getDirectionTradeSize = (isBuy: boolean): string => {
    if (positionSize.inputSource === 'slider') {
      const dirMax = isBuy ? maxBuyTradeSize : maxSellTradeSize;
      return calcAmountFromPercentage(percentage, dirMax, szDecimals);
    }
    return tradeSize;
  };

  const buildOrder = useMemoizedFn(
    (isBuy: boolean): ConditionalMarketOrder => ({
      isBuy,
      size: getDirectionTradeSize(isBuy),
      triggerPx: triggerPrice,
      reduceOnly,
    })
  );

  /**
   * Runs at click time so the confirmation dialog never opens on an order that
   * would be rejected the moment it is confirmed.
   */
  const checkTriggerDirection = useMemoizedFn(
    (isBuy: boolean, triggerPx: string) => {
      const messageKey = triggerError(
        isStopLoss,
        isBuy,
        Number(triggerPx),
        midPrice
      );
      if (!messageKey) return true;
      perpsToast.error({
        title: t('page.perps.toast.orderError'),
        description: t(messageKey),
      });
      return false;
    }
  );

  const submitOrder = useMemoizedFn(async (order: ConditionalMarketOrder) => {
    // Backstop: the click-time check ran before the dialog opened, but it
    // compares the trigger against a streaming mid price. If mid crosses the
    // trigger while the dialog is up, this would submit a stop that fires
    // immediately as a market order.
    if (!checkTriggerDirection(order.isBuy, order.triggerPx)) {
      throw new ValidationReportedError('Invalid trigger direction');
    }
    await openTpSlMarket({
      coin: selectedCoin,
      isBuy: order.isBuy,
      size: order.size,
      triggerPx: order.triggerPx,
      reduceOnly: order.reduceOnly,
      tpsl: takeOrStop,
    });
  });

  // One request per side so each button keeps its own loading state.
  const { runAsync: submitBuyOrder, loading: buyLoading } = useOrderSubmit(
    submitOrder
  );

  const { runAsync: submitSellOrder, loading: sellLoading } = useOrderSubmit(
    submitOrder
  );

  const requestConfirm = useOrderConfirm();

  const handlePlaceOrder = useMemoizedFn((isBuy: boolean) => {
    if (!checkDirectionMax(isBuy)) return;
    const order = buildOrder(isBuy);
    if (!checkTriggerDirection(isBuy, order.triggerPx)) return;
    requestConfirm({
      type: 'conditional',
      content: () =>
        buildTakeOrStopConfirmContent({
          t,
          isBuy,
          selectedCoin,
          quoteAsset,
          triggerPrice: order.triggerPx,
          priceText: t('page.perpsPro.orderConfirm.marketPrice'),
          markPrice,
          pxDecimals,
          amount: order.size,
          // Matches the size input's own price, so a USD-entered size is shown
          // back as the figure the user typed.
          amountPrice: markPrice,
          // Always shown; the cell renders `-` when there is no liquidation
          // price. A conditional market order fills at the mark, so both the
          // price and its distance follow it — hence no `orderPrice`.
          liqPriceCell: (
            <LiveLiquidation
              direction={isBuy ? 'Long' : 'Short'}
              size={order.size}
              pxDecimals={pxDecimals}
              variant="price"
            />
          ),
          liqDistanceCell: (
            <LiveLiquidation
              direction={isBuy ? 'Long' : 'Short'}
              size={order.size}
              pxDecimals={pxDecimals}
              variant="distance"
            />
          ),
          reduceOnly: order.reduceOnly,
        }),
      dontShowAgainText: t('page.perpsPro.orderConfirm.dontShowAgain', {
        orderType: t('page.perpsPro.orderConfirm.orderTypeName.conditional'),
      }),
      submit: () => (isBuy ? submitBuyOrder(order) : submitSellOrder(order)),
    });
  });

  useClickedPrice((price) => {
    setTriggerPrice(price);
  });

  const handleTriggerPriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (validatePriceInput(value, szDecimals)) {
      setTriggerPrice(value);
    }
  };

  return (
    <div className="flex flex-col gap-[12px]">
      <OrderSideAndFunds
        availableBalance={availableBalance}
        quoteAsset={quoteAsset}
      />

      <div className="flex flex-col gap-[6px] mt-[6px] mb-[6px]">
        <span className="text-term-text-foot text-term-caption-1">
          {t('page.perpsPro.tradingPanel.triggerPrice')}
        </span>
        <div className="flex items-center gap-8">
          <PanelInput
            value={triggerPrice}
            onChange={handleTriggerPriceChange}
            className="text-left"
            suffix={
              <span className="text-term-body-14 text-term-title-1">
                {quoteAsset}
              </span>
            }
          />
        </div>
      </div>

      {/* Position Size Input */}
      <PositionSizeInputAndSlider
        price={markPrice}
        maxBuyTradeSize={maxBuyTradeSize}
        maxSellTradeSize={maxSellTradeSize}
        positionSize={positionSize}
        setPositionSize={setPositionSize}
        percentage={percentage}
        setPercentage={setPercentage}
        baseAsset={selectedCoin}
        quoteAsset={quoteAsset}
        szDecimals={szDecimals}
        sizeDisplayUnit={sizeDisplayUnit}
        onUnitChange={setSizeDisplayUnit}
        reduceOnly={reduceOnly}
      />

      <div className="h-[1px] bg-term-line my-[12px]" />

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
      </div>

      {/* Place Order Buttons */}
      <TradingButtons
        onBuyClick={() => handlePlaceOrder(true)}
        onSellClick={() => handlePlaceOrder(false)}
        buyLoading={buyLoading}
        sellLoading={sellLoading}
        buyDisabled={!validation.isValid || reduceOnlyBuyDisabled}
        sellDisabled={!validation.isValid || reduceOnlySellDisabled}
        buyError={validation.error || undefined}
        sellError={validation.error || undefined}
      />

      {/* Order Info */}
      <OrderInfoGrid
        buy={buyInfo}
        sell={sellInfo}
        displayUnit={sizeDisplayUnit}
        selectedCoin={selectedCoin}
        reduceOnly={reduceOnly}
        price={midPrice}
        quoteAsset={quoteAsset}
      />
    </div>
  );
};
