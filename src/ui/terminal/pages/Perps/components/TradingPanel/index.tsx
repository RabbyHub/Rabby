import React from 'react';
import { useTerminalPerpsStore as store } from '../../store';
import styles from '../../Perps.module.css';
import { cn } from '@/ui/utils/cn';
import { OrderType } from '../../types';
import { TopModeStatus } from './components/TopModeStatus';
import {
  MarketTradingContainer,
  LimitTradingContainer,
  ScaleTradingContainer,
  TWAPTradingContainer,
  TakeOrStopMarketTradingContainer,
  TakeOrStopLimitTradingContainer,
} from './containers';
export const TradingPanel: React.FC = () => {
  const orderType = store((s) => s.orderType);
  const handleOrderTypeChange = store((s) => s.switchOrderType);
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
    <section
      aria-label="Trading panel"
      className="flex h-(--term-top) min-h-0 shrink-0 flex-col overflow-hidden rounded-[6px] border border-solid border-term-line-card-lg bg-term-card-bg-large font-term text-term-caption-1 text-term-text-body"
    >
      <div
        className={cn(
          styles.scroll,
          'min-h-0 flex-1 space-y-[18px] overflow-y-auto px-12 pt-12 pb-24'
        )}
      >
        <TopModeStatus
          orderType={orderType}
          onOrderTypeChange={handleOrderTypeChange}
        />
        {renderTradingContainer()}
      </div>
    </section>
  );
};
