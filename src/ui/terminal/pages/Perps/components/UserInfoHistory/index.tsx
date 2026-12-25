import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../../store';
import { useState, useEffect } from 'react';
import { cn } from '@/ui/utils/cn';
import { tabClass } from '../common';
import styles from '../../Perps.module.css';
import { FloatingWidgetToggle } from './FloatingWidgetToggle';
import { PositionsInfo } from './PositionsInfo';
import { Assets } from './Assets';
import { About } from './About';
import { OpenOrders } from './OpenOrders';
import { OrderHistory } from './OrderHistory';
import { FundingHistory } from './FundingHistory';
import { TradeHistory } from './TradeHistory';
import { Twap } from './Twap';
const baseTabs = [
  'assets',
  'positions',
  'openOrders',
  'twap',
  'tradeHistory',
  'fundingHistory',
  'orderHistory',
] as const;
type Tab = typeof baseTabs[number] | 'about';

const panels: Record<Tab, React.ComponentType> = {
  positions: PositionsInfo,
  assets: Assets,
  about: About,
  openOrders: OpenOrders,
  orderHistory: OrderHistory,
  fundingHistory: FundingHistory,
  tradeHistory: TradeHistory,
  twap: Twap,
};
export function UserInfoHistory() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('positions');
  const Panel = panels[tab];
  const hasAbout = store((s) => Boolean(s.selectedTokenDetail?.description));
  const counts: Partial<Record<Tab, number>> = {
    positions: store((s) => s.clearinghouseState?.assetPositions.length || 0),
    openOrders: store(
      (s) => s.openOrders.filter((o) => !o.coin.includes('@')).length
    ),
    twap: store((s) => s.twapStates.length),
  };
  const visibleTabs: Tab[] = hasAbout ? [...baseTabs, 'about'] : [...baseTabs];
  useEffect(() => {
    if (tab === 'about' && !hasAbout) setTab('positions');
  }, [tab, hasAbout]);
  return (
    <section
      aria-label="Account history"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-[6px] border border-solid border-term-line-card-lg bg-term-card-bg-large"
    >
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-12 border-b border-solid border-term-line-card-lg px-12">
        <div className={cn(styles.scroll, 'flex h-full gap-24 overflow-auto')}>
          {visibleTabs.map((key) => {
            const count = counts[key];
            return (
              <button
                key={key}
                type="button"
                className={tabClass(tab === key)}
                onClick={() => setTab(key)}
              >
                {t('page.perpsPro.userInfo.tab.' + key)}
                {count ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>
        <FloatingWidgetToggle />
      </div>
      <Panel />
    </section>
  );
}
