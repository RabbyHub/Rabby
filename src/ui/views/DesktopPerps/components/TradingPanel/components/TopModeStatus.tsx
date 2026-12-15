import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PerpsDropdown } from './PerpsDropdown';
import { PerpsTooltip } from '../../PerpsTooltip';
import { useTranslation } from 'react-i18next';
import { MarginMode, OrderType } from '../../../types';
import { useRabbySelector } from '@/ui/store';
import { MarginModeModal } from './MarginModeModal';
import { LeverageModal } from './LeverageModal';
import { useMemoizedFn } from 'ahooks';
import { usePerpsProPosition } from '../../../hooks/usePerpsProPosition';
import clsx from 'clsx';
import { ReactComponent as RcIconArrowDownPerpsCC } from '@/ui/assets/perps/icon-arrow-down.svg';
import { ReactComponent as RcIconInfo } from 'ui/assets/info-cc.svg';
import perpsToast from '../../PerpsToast';
import { perpsLocalStorageKey } from '../../../perpsLocalStorage';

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

// Anchored margin-mode / leverage modals keep their original 400px width and
// are right-aligned to the trigger row, expanding leftward.
const ANCHOR_MODAL_WIDTH = 400;

export const TopModeStatus: React.FC<TopModeStatusProps> = ({
  orderType,
  onOrderTypeChange,
}) => {
  const selectedCoin = useRabbySelector(
    (state) => state.perps.selectedCoin || 'BTC'
  );
  const marketDataMap = useRabbySelector((state) => state.perps.marketDataMap);
  const clearinghouseState = useRabbySelector(
    (state) => state.perps.clearinghouseState
  );
  const currentMarketData = marketDataMap?.[selectedCoin] || null;
  const maxLeverage = currentMarketData?.maxLeverage || 25;
  const wsActiveAssetData = useRabbySelector(
    (state) => state.perps.wsActiveAssetData
  );
  const leverage = wsActiveAssetData?.leverage.value || maxLeverage;
  const marginMode =
    wsActiveAssetData?.leverage.type === 'cross'
      ? MarginMode.CROSS
      : MarginMode.ISOLATED;

  const [showMarginModeModal, setShowMarginModeModal] = React.useState(false);
  const [showLeverageModal, setShowLeverageModal] = React.useState(false);
  const { t } = useTranslation();

  // Each modal anchors to its own trigger box: the margin-mode modal aligns to
  // the margin-mode button's right edge, the leverage modal to the leverage
  // button's right edge.
  const marginBoxRef = useRef<HTMLDivElement | null>(null);
  const leverageBoxRef = useRef<HTMLDivElement | null>(null);
  const [modalPos, setModalPos] = useState<{
    top: number;
    left: number;
  } | null>(null);

  const computeModalPos = useMemoizedFn((el: HTMLElement | null) => {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Sit just below the box; align the modal's right edge to the box's right
    // edge so the fixed-width panel expands leftward.
    setModalPos({
      top: rect.bottom + 6,
      left: rect.right - ANCHOR_MODAL_WIDTH,
    });
  });

  const { handleUpdateMarginModeLeverage } = usePerpsProPosition();

  const handleLeverageConfirm = useMemoizedFn(async (newLeverage: number) => {
    const res = await handleUpdateMarginModeLeverage(
      selectedCoin,
      newLeverage,
      marginMode,
      'leverage'
    );
    res &&
      perpsToast.success({
        title: t('page.perps.toast.success'),
        description: t('page.perps.toast.leverageChanged', {
          leverage: newLeverage,
        }),
      });
    setShowLeverageModal(false);
  });

  const handleLeverageClick = () => {
    computeModalPos(leverageBoxRef.current);
    setShowLeverageModal(true);
  };

  const hasPosition = clearinghouseState?.assetPositions.some(
    (p) => p.position.coin === selectedCoin && Number(p.position.szi) !== 0
  );

  const marginModeDisabledReason = currentMarketData?.onlyIsolated
    ? t('page.perpsPro.marginMode.onlyIsolatedSupported')
    : hasPosition
    ? t('page.perps.cannotChangeMarginModeWithOpenPositions')
    : null;

  const handleMarginModeClick = () => {
    if (marginModeDisabledReason) return;
    computeModalPos(marginBoxRef.current);
    setShowMarginModeModal(true);
  };

  const handleMarginModeConfirm = useMemoizedFn(async (mode: MarginMode) => {
    const res = await handleUpdateMarginModeLeverage(
      selectedCoin,
      leverage,
      mode,
      'marginMode'
    );
    res &&
      perpsToast.success({
        title: t('page.perps.toast.success'),
        description: t('page.perps.toast.marginModeUpdated', {
          mode: mode === MarginMode.ISOLATED ? 'Isolated' : 'Cross',
        }),
      });
    setShowMarginModeModal(false);
  });

  // Keep the anchored modal aligned to its trigger box when the viewport resizes.
  useEffect(() => {
    if (!showMarginModeModal && !showLeverageModal) return;
    const onResize = () =>
      computeModalPos(
        showMarginModeModal ? marginBoxRef.current : leverageBoxRef.current
      );
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [showMarginModeModal, showLeverageModal, computeModalPos]);

  const anchoredStyle: React.CSSProperties | undefined = modalPos
    ? {
        position: 'absolute',
        top: modalPos.top,
        left: modalPos.left,
        margin: 0,
        paddingBottom: 0,
      }
    : undefined;

  const LAST_ADVANCED_KEY = 'perps_last_advanced_order_type';

  // Remember last selected advanced type in localStorage
  const [lastAdvancedType, setLastAdvancedType] = React.useState<OrderType>(
    () => {
      const cached = localStorage.getItem(
        perpsLocalStorageKey(LAST_ADVANCED_KEY)
      );
      if (
        cached &&
        ADVANCED_OPTIONS.some((o) => o.value === (cached as OrderType))
      ) {
        return cached as OrderType;
      }
      return ADVANCED_OPTIONS[0].value;
    }
  );

  // Update cache when an advanced type is selected
  React.useEffect(() => {
    if (!isPrimaryTab(orderType)) {
      setLastAdvancedType(orderType);
      localStorage.setItem(perpsLocalStorageKey(LAST_ADVANCED_KEY), orderType);
    }
  }, [orderType]);

  // Label: show current advanced type if selected, otherwise show last cached one
  const advancedLabel = isPrimaryTab(orderType)
    ? ADVANCED_OPTIONS.find((o) => o.value === lastAdvancedType)?.label ||
      ADVANCED_OPTIONS[0].label
    : ADVANCED_OPTIONS.find((o) => o.value === orderType)?.label ||
      ADVANCED_OPTIONS[0].label;

  const isAdvancedSelected = !isPrimaryTab(orderType);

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

  // Sliding underline indicator
  const tabRefs = useRef<Record<string, HTMLElement | null>>({});
  const tabsContainerRef = useRef<HTMLDivElement | null>(null);
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0 });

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
      setIndicatorStyle({
        left: elCenter - INDICATOR_WIDTH / 2,
        width: INDICATOR_WIDTH,
      });
    }
  }, [activeTabKey, advancedLabel]);

  return (
    <>
      <div className="flex flex-col gap-[6px]">
        {/* Row 1: Margin mode + Leverage — fill width */}
        <div className="flex items-center gap-[6px]">
          <PerpsTooltip
            title={marginModeDisabledReason}
            placement="top"
            classNames={{ root: 'w-[max-content]' }}
          >
            <div
              ref={marginBoxRef}
              onClick={handleMarginModeClick}
              className={clsx(
                'h-[28px] flex-1 rounded-[6px] flex items-center justify-center text-12 border border-solid bg-rb-neutral-bg-5',
                marginModeDisabledReason
                  ? 'text-rb-neutral-foot border-transparent cursor-not-allowed opacity-60'
                  : 'text-rb-neutral-title-1 border-transparent cursor-pointer hover:border-rb-brand-default'
              )}
            >
              {marginMode === MarginMode.ISOLATED
                ? t('page.perpsPro.marginMode.isolated')
                : t('page.perpsPro.marginMode.cross')}
            </div>
          </PerpsTooltip>

          <div
            ref={leverageBoxRef}
            onClick={handleLeverageClick}
            className="h-[28px] flex-1 flex items-center justify-center rounded-[6px] text-12 text-rb-neutral-title-1 border border-solid border-transparent cursor-pointer hover:border-rb-brand-default bg-rb-neutral-bg-5"
          >
            {leverage}x
          </div>
        </div>

        {/* Row 2: Order type tabs */}
        <div
          ref={tabsContainerRef}
          className="relative flex h-[38px] items-center border-b border-solid border-rb-neutral-line -mx-[12px] px-[12px]"
        >
          {PRIMARY_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              ref={(el) => {
                tabRefs.current[tab.value] = el;
              }}
              onClick={() => onOrderTypeChange(tab.value)}
              className={clsx(
                'h-[38px] mr-20 text-12 font-medium transition-colors',
                orderType === tab.value
                  ? 'text-rb-neutral-title-1'
                  : 'text-rb-neutral-secondary hover:text-rb-neutral-title-1'
              )}
            >
              {tab.label}
            </button>
          ))}

          <div
            className={clsx(
              'h-[38px] text-12 font-medium',
              'inline-flex items-center transition-colors',
              isAdvancedSelected
                ? 'text-rb-neutral-title-1'
                : 'text-rb-neutral-secondary hover:text-rb-neutral-title-1'
            )}
          >
            <span
              ref={(el) => {
                tabRefs.current['advanced'] = el;
              }}
              className="cursor-pointer h-[38px] inline-flex items-center"
              onClick={() => onOrderTypeChange(lastAdvancedType)}
            >
              {advancedLabel}
            </span>
            <PerpsDropdown
              placement="bottomRight"
              options={ADVANCED_OPTIONS.map((o) => ({
                key: o.value,
                label: o.label,
              }))}
              onSelect={(key) => onOrderTypeChange(key as OrderType)}
            >
              <span className="inline-flex items-center cursor-pointer pl-[3px] h-[38px]">
                <RcIconArrowDownPerpsCC className="w-[14px] h-[14px] text-rb-neutral-secondary" />
              </span>
            </PerpsDropdown>
          </div>
          {/* Sliding indicator */}
          <div
            className="absolute bottom-0 h-[2px] bg-rb-brand-default transition-all duration-300 ease-out"
            style={{
              left: indicatorStyle.left,
              width: indicatorStyle.width,
            }}
          />
          {/* Opens downward (design): the tabs sit too close to the top of the
              page for a multi-line bubble to fit above. */}
          <PerpsTooltip title={orderTypeTooltip} placement="bottomRight">
            <RcIconInfo className="ml-auto w-[16px] h-[16px] text-rb-neutral-secondary" />
          </PerpsTooltip>
        </div>
      </div>

      {/* Margin Mode Modal */}
      <MarginModeModal
        visible={showMarginModeModal}
        currentMode={marginMode}
        coinSymbol={selectedCoin}
        onConfirm={handleMarginModeConfirm}
        onCancel={() => setShowMarginModeModal(false)}
        positionStyle={anchoredStyle}
      />

      {/* Leverage Modal */}
      <LeverageModal
        visible={showLeverageModal}
        currentLeverage={leverage}
        maxLeverage={maxLeverage}
        coinSymbol={selectedCoin}
        onConfirm={handleLeverageConfirm}
        onCancel={() => setShowLeverageModal(false)}
        positionStyle={anchoredStyle}
      />
    </>
  );
};
