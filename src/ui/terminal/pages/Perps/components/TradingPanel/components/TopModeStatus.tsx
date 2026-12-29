import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as Info } from '@/ui/assets/info-cc.svg';
import { ReactComponent as Chevron } from '@/ui/assets/perps/icon-arrow-down.svg';
import { OrderType } from '../../../types';
import { readOrderType, useTerminalPerpsStore as store } from '../../../store';
import { usePerpsNav } from '../../../hooks/useTerminalPerpsModalNav';
import { PerpsTooltip, control } from '../../common';
import { PerpsDropdown } from './PerpsDropdown';
interface TopModeStatusProps {
  orderType: OrderType;
  onOrderTypeChange: (type: OrderType) => void;
}

// Primary tabs always visible
const PRIMARY_TABS: { value: OrderType; label: string }[] = [
  { value: OrderType.LIMIT, label: 'Limit' },
  { value: OrderType.MARKET, label: 'Market' },
];

// Advanced types in dropdown
const ADVANCED_OPTIONS: { value: OrderType; label: string }[] = [
  { value: OrderType.STOP_LIMIT, label: 'Stop Limit' },
  { value: OrderType.STOP_MARKET, label: 'Stop Market' },
  { value: OrderType.TAKE_LIMIT, label: 'Take Limit' },
  { value: OrderType.TAKE_MARKET, label: 'Take Market' },
  { value: OrderType.SCALE, label: 'Scale' },
  { value: OrderType.TWAP, label: 'TWAP' },
];

const isPrimaryTab = (type: OrderType) =>
  PRIMARY_TABS.some((t) => t.value === type);

export function TopModeStatus({
  orderType,
  onOrderTypeChange,
}: TopModeStatusProps) {
  const { t } = useTranslation();
  const { openModal } = usePerpsNav();
  const onlyIsolated = store((s) =>
    Boolean(s.marketDataMap[s.selectedCoin]?.onlyIsolated)
  );
  const maxLeverage = store(
    (s) => s.marketDataMap[s.selectedCoin]?.maxLeverage
  );
  const position = store(
    (s) =>
      s.clearinghouseState?.assetPositions.find(
        (p) => p.position.coin === s.selectedCoin
      )?.position
  );
  const wsData = store((s) =>
    s.wsActiveAssetData?.coin === s.selectedCoin
      ? s.wsActiveAssetData
      : undefined
  );
  const savedMarginMode = store((s) => s.marginModePreferences[s.selectedCoin]);
  const effectiveMarginMode = onlyIsolated
    ? 'isolated'
    : wsData?.leverage.type ??
      position?.leverage.type ??
      savedMarginMode ??
      'isolated';
  const leverage =
    wsData?.leverage.value ?? position?.leverage.value ?? maxLeverage ?? 1;
  const reason = onlyIsolated
    ? t('page.perpsPro.marginMode.onlyIsolatedSupported')
    : Number(position?.szi || 0) !== 0
    ? t('page.perps.cannotChangeMarginModeWithOpenPositions')
    : null;
  const lastAdvancedType = React.useMemo(
    () => (isPrimaryTab(orderType) ? readOrderType(true) : orderType),
    [orderType]
  );
  const advancedLabel = ADVANCED_OPTIONS.find(
    (o) => o.value === lastAdvancedType
  )?.label;
  const ORDER_TYPE_TOOLTIP_KEYS: Record<OrderType, string> = {
    [OrderType.LIMIT]: 'page.perpsPro.tradingPanel.orderTypeTooltipLimit',
    [OrderType.MARKET]: 'page.perpsPro.tradingPanel.orderTypeTooltipMarket',
    [OrderType.STOP_LIMIT]:
      'page.perpsPro.tradingPanel.orderTypeTooltipStopLimit',
    [OrderType.STOP_MARKET]:
      'page.perpsPro.tradingPanel.orderTypeTooltipStopMarket',
    [OrderType.TAKE_LIMIT]:
      'page.perpsPro.tradingPanel.orderTypeTooltipTakeLimit',
    [OrderType.TAKE_MARKET]:
      'page.perpsPro.tradingPanel.orderTypeTooltipTakeMarket',
    [OrderType.TWAP]: 'page.perpsPro.tradingPanel.orderTypeTooltipTwap',
    [OrderType.SCALE]: 'page.perpsPro.tradingPanel.orderTypeTooltipScale',
  };
  const orderTypeTooltip = t(ORDER_TYPE_TOOLTIP_KEYS[orderType]);

  const marginBoxRef = useRef<HTMLButtonElement>(null);
  const leverageBoxRef = useRef<HTMLButtonElement>(null);
  // Sliding underline indicator
  const tabRefs = useRef<Record<string, HTMLElement | null>>({});
  const tabsContainerRef = useRef<HTMLDivElement | null>(null);
  const [indicatorLeft, setIndicatorLeft] = useState(0);

  // The active tab key for indicator: either a primary tab value or 'advanced'
  const activeTabKey = isPrimaryTab(orderType) ? orderType : 'advanced';

  useLayoutEffect(() => {
    const el = tabRefs.current[activeTabKey];
    const container = tabsContainerRef.current;
    if (el && container) {
      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      // Fixed-length underline, centered under the active tab.
      const INDICATOR_WIDTH = 20;
      const elCenter = elRect.left - containerRect.left + elRect.width / 2;
      setIndicatorLeft(elCenter - INDICATOR_WIDTH / 2);
    }
  }, [activeTabKey, advancedLabel]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-6">
        <PerpsTooltip title={reason}>
          <span className="flex flex-1">
            <button
              ref={marginBoxRef}
              type="button"
              disabled={!!reason}
              className={cn(
                control,
                'h-28 flex-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60'
              )}
              onClick={() =>
                openModal({
                  type: 'marginMode',
                  anchorElement: marginBoxRef.current,
                })
              }
            >
              {effectiveMarginMode === 'cross' ? 'Cross' : 'Isolated'}
            </button>
          </span>
        </PerpsTooltip>
        <button
          ref={leverageBoxRef}
          type="button"
          className={cn(control, 'h-28 flex-1 cursor-pointer')}
          onClick={() =>
            openModal({
              type: 'leverage',
              anchorElement: leverageBoxRef.current,
            })
          }
        >
          {leverage}x
        </button>
      </div>
      <div
        ref={tabsContainerRef}
        className="relative -mx-12 flex h-[38px] items-center gap-16 border-b border-solid border-term-line px-12"
      >
        {[
          ...PRIMARY_TABS,
          { value: lastAdvancedType, label: advancedLabel },
        ].map(({ value, label }) => (
          <button
            type="button"
            key={value}
            ref={(node) => {
              tabRefs.current[isPrimaryTab(value) ? value : 'advanced'] = node;
            }}
            className={cn(
              'h-full cursor-pointer font-medium transition-colors hover:text-term-title-1',
              orderType === value ? 'text-term-title-1' : 'text-term-text-sec'
            )}
            onClick={() => onOrderTypeChange(value)}
          >
            {label}
          </button>
        ))}
        <PerpsDropdown
          options={ADVANCED_OPTIONS.map(({ value: key, label }) => ({
            key,
            label,
          }))}
          onSelect={(key) => onOrderTypeChange(key as OrderType)}
        >
          <button
            type="button"
            aria-label="Advanced orders"
            className="-ml-12 flex h-full cursor-pointer items-center justify-center"
          >
            <Chevron
              viewBox="0 0 12 12"
              className="shrink-0 h-14 w-14 text-term-text-sec hover:text-term-title-1"
            />
          </button>
        </PerpsDropdown>
        <span
          className="absolute bottom-0 left-(--term-offset) h-2 w-20 rounded-[1px] bg-term-brand-default transition-[left] duration-300"
          style={
            {
              '--term-offset': indicatorLeft + 'px',
            } as React.CSSProperties
          }
        />
        <PerpsTooltip title={orderTypeTooltip} placement="bottomRight">
          <span className="ml-auto inline-flex cursor-default items-center text-term-text-sec hover:text-term-text-body">
            <Info viewBox="0 0 14 14" className="shrink-0 h-16 w-16" />
          </span>
        </PerpsTooltip>
      </div>
    </div>
  );
}
