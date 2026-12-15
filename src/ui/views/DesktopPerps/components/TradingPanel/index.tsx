import React from 'react';
import { useRabbyDispatch } from '@/ui/store';
import { OrderType } from '../../types';
import { TopModeStatus } from './components';
import {
  MarketTradingContainer,
  LimitTradingContainer,
  ScaleTradingContainer,
  TWAPTradingContainer,
  TakeOrStopMarketTradingContainer,
  TakeOrStopLimitTradingContainer,
} from './containers';
import { perpsLocalStorageKey } from '../../perpsLocalStorage';

const ORDER_TYPE_KEY = 'rabby_perps_last_order_type';

export const TradingPanel: React.FC = () => {
  const dispatch = useRabbyDispatch();
  const [orderType, setOrderType] = React.useState<OrderType>(() => {
    const cached = localStorage.getItem(perpsLocalStorageKey(ORDER_TYPE_KEY));
    if (cached && Object.values(OrderType).includes(cached as OrderType)) {
      return cached as OrderType;
    }
    return OrderType.LIMIT;
  });

  const handleOrderTypeChange = (type: OrderType) => {
    setOrderType(type);
    localStorage.setItem(perpsLocalStorageKey(ORDER_TYPE_KEY), type);
    dispatch.perps.patchState({
      tradingPositionSize: { amount: '', notionalValue: '' },
      tradingPercentage: 0,
    });
  };

  const renderTradingContainer = () => {
    switch (orderType) {
      case OrderType.MARKET:
        return <MarketTradingContainer />;
      case OrderType.LIMIT:
        return <LimitTradingContainer />;
      case OrderType.TAKE_MARKET:
        return <TakeOrStopMarketTradingContainer takeOrStop="tp" />;
      case OrderType.STOP_MARKET:
        return <TakeOrStopMarketTradingContainer takeOrStop="sl" />;
      case OrderType.STOP_LIMIT:
        return <TakeOrStopLimitTradingContainer takeOrStop="sl" />;
      case OrderType.TAKE_LIMIT:
        return <TakeOrStopLimitTradingContainer takeOrStop="tp" />;
      case OrderType.SCALE:
        return <ScaleTradingContainer />;
      case OrderType.TWAP:
        return <TWAPTradingContainer />;
      default:
        return <MarketTradingContainer />;
    }
  };

  return (
    <>
      <div className="h-full w-full flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-scroll trades-container-no-scrollbar px-[12px] pt-[12px] pb-[24px] min-h-0">
          <div className="space-y-[18px]">
            <TopModeStatus
              orderType={orderType}
              onOrderTypeChange={handleOrderTypeChange}
            />

            {renderTradingContainer()}
          </div>
        </div>
      </div>
    </>
  );
};
