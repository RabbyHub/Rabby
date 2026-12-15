import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import clsx from 'clsx';
import { PositionsInfo } from './PositionsInfo';
import { OrderHistory } from './OrderHistory';
import { TradeHistory } from './TradeHistory';
import { OpenOrders } from './OpenOrders';
import { FundingHistory } from './FundingHistory';
import { Twap } from './Twap';
import { Assets } from './Assets';
import { About } from './About';
import { useRabbySelector } from '@/ui/store';
import { useTranslation } from 'react-i18next';
import { EVENTS } from '@/constant';
import eventBus from '@/eventBus';
import { usePerpsAccount } from '@/ui/views/Perps/hooks/usePerpsAccount';
import { ALL_PERPS_QUOTE_ASSETS } from '@/ui/views/Perps/constants';
import { FloatingWidgetToggle } from './FloatingWidgetToggle';

interface Tab {
  key: string;
  label: string;
  content: React.FC;
  number?: number;
}

export const UserInfoHistory: React.FC<{
  /** The floating widget on websites is an extension setting; the workspace
   *  page does not offer it. */
  hideFloatingWidgetToggle?: boolean;
}> = ({ hideFloatingWidgetToggle = false }) => {
  const {
    clearinghouseState,
    openOrders,
    twapStates,
    selectedTokenDetail,
  } = useRabbySelector((store) => store.perps);
  const { isUnifiedAccount } = usePerpsAccount();
  const hasAbout = !!selectedTokenDetail?.description;
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<typeof tabs[number]['key']>(
    'positions'
  );

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const tabsContainerRef = useRef<HTMLDivElement | null>(null);
  const [indicatorStyle, setIndicatorStyle] = useState({ left: 0, width: 0 });

  const tabs: Tab[] = useMemo(() => {
    const assetPositionNum = clearinghouseState?.assetPositions?.length || 0;
    const openOrdersNum = openOrders.filter(
      (o) => o.coin.includes('@') === false
    ).length;
    const twapNum = twapStates.length;
    // Non-unified mode shows two rows: USDC(Spot) + USDC(Perps).
    const assetsNum = isUnifiedAccount ? ALL_PERPS_QUOTE_ASSETS.length : 2;

    return [
      {
        key: 'assets',
        label: t('page.perpsPro.userInfo.tab.assets'),
        content: Assets,
        // number: assetsNum,
      },
      {
        key: 'positions',
        label: t('page.perpsPro.userInfo.tab.positions'),
        content: PositionsInfo,
        number: assetPositionNum,
      },
      {
        key: 'openOrders',
        label: t('page.perpsPro.userInfo.tab.openOrders'),
        content: OpenOrders,
        number: openOrdersNum,
      },
      {
        key: 'twap',
        label: t('page.perpsPro.userInfo.tab.twap'),
        content: Twap,
        number: twapNum,
      },
      {
        key: 'tradeHistory',
        label: t('page.perpsPro.userInfo.tab.tradeHistory'),
        content: TradeHistory,
      },
      {
        key: 'fundingHistory',
        label: t('page.perpsPro.userInfo.tab.fundingHistory'),
        content: FundingHistory,
      },
      {
        key: 'orderHistory',
        label: t('page.perpsPro.userInfo.tab.orderHistory'),
        content: OrderHistory,
      },
      ...(hasAbout
        ? [
            {
              key: 'about',
              label: t('page.perpsPro.userInfo.tab.about'),
              content: About,
            },
          ]
        : []),
    ];
  }, [
    clearinghouseState?.assetPositions?.length,
    openOrders.length,
    twapStates.length,
    hasAbout,
    activeTab,
    isUnifiedAccount,
    t,
  ]);

  const ActiveComponent = useMemo(
    () => tabs.find((tab) => tab.key === activeTab)?.content,
    [activeTab, tabs]
  );

  useEffect(() => {
    if (activeTab === 'about' && !hasAbout) {
      setActiveTab('positions');
    }
  }, [activeTab, hasAbout]);

  useLayoutEffect(() => {
    const activeButton = tabRefs.current[activeTab];
    const container = tabsContainerRef.current;
    if (activeButton && container) {
      const containerRect = container.getBoundingClientRect();
      const buttonRect = activeButton.getBoundingClientRect();
      // Fixed-length underline, centered under the active tab.
      const INDICATOR_WIDTH = 20;
      const buttonCenter =
        buttonRect.left - containerRect.left + buttonRect.width / 2;
      setIndicatorStyle({
        left: buttonCenter - INDICATOR_WIDTH / 2,
        width: INDICATOR_WIDTH,
      });
    }
  }, [activeTab, tabs]);

  useEffect(() => {
    const handleTabChange = (tab: typeof tabs[number]['key']) => {
      setActiveTab(tab);
    };
    eventBus.addEventListener(
      EVENTS.PERPS.USER_INFO_HISTORY_TAB_CHANGED,
      handleTabChange
    );
    return () => {
      eventBus.removeEventListener(
        EVENTS.PERPS.USER_INFO_HISTORY_TAB_CHANGED,
        handleTabChange
      );
    };
  }, []);

  return (
    <div className="flex-1 h-full bg-rb-neutral-bg-1 flex flex-col min-w-0 overflow-hidden">
      <div className="h-[38px] px-[12px] border-b border-solid border-rb-neutral-line shrink-0 flex items-center justify-between gap-[24px]">
        <div
          ref={tabsContainerRef}
          className="relative flex h-full min-w-0 flex-1 gap-[36px] overflow-x-auto trades-container-no-scrollbar"
        >
          {tabs.map((tab) => {
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[tab.key] = el;
                }}
                className={clsx(
                  'h-[38px] text-12 font-medium flex items-center justify-center gap-[4px] shrink-0 whitespace-nowrap',
                  activeTab === tab.key
                    ? 'text-rb-neutral-title-1'
                    : 'hover:text-rb-neutral-title-1 text-rb-neutral-secondary'
                )}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
                {tab.number ? <span>({tab.number})</span> : null}
              </button>
            );
          })}
          <div
            className="absolute bottom-0 h-[2px] bg-rb-brand-default transition-all duration-300 ease-out"
            style={{
              left: indicatorStyle.left,
              width: indicatorStyle.width,
            }}
          />
        </div>
        {hideFloatingWidgetToggle ? null : <FloatingWidgetToggle />}
      </div>
      <div className="flex-1 overflow-hidden min-h-0">
        <div className="text-rb-neutral-secondary text-12 whitespace-nowrap h-full">
          {ActiveComponent ? <ActiveComponent /> : null}
        </div>
      </div>
    </div>
  );
};
