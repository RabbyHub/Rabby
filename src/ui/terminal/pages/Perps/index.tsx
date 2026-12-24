import { OrderConfirmProvider } from './components/TradingPanel/modal/OrderConfirmProvider';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useTerminalPerpsStore as store } from './store';
import { useTerminalPerpsInit } from './hooks/useTerminalPerpsInit';
import {
  useTerminalPerpsModalNav,
  PerpsNavContext,
} from './hooks/useTerminalPerpsModalNav';
import { TopBar } from './components/TopBar';
import { ChartArea } from './components/ChartArea';
import { OrderBookTrades } from './components/OrderBookTrades';
import { TradingPanel } from './components/TradingPanel';
import { UserInfoHistory } from './components/UserInfoHistory';
import { AccountInfo } from './components/AccountInfo';
import { StatusBar } from './components/StatusBar';
import { ResizableSplit, useSplitHeight } from './components/ResizableSplit';
import { TerminalPerpsToastHost } from './components/PerpsToast';
import { PerpsModalsHost } from './components/ModalsHost';

function Workspace() {
  const nav = useTerminalPerpsModalNav();
  const [height, setHeight] = useSplitHeight();
  const coin = store((s) => s.selectedCoin);
  return (
    <PerpsNavContext.Provider value={nav}>
      <OrderConfirmProvider>
        <div
          className="flex min-h-full min-w-[1212px] flex-1 flex-col gap-6 bg-term-card-bg-input p-6 font-term text-term-caption-1 text-term-text-body"
          style={{ '--term-top': height + 'px' } as React.CSSProperties}
        >
          <TopBar />
          <div className="flex min-h-[780px] min-w-[1200px] flex-1 gap-6">
            <div className="flex min-w-0 flex-1 flex-col">
              <ResizableSplit
                height={height}
                onChange={setHeight}
                top={
                  <>
                    <ChartArea />
                    <OrderBookTrades />
                  </>
                }
                bottom={<UserInfoHistory />}
              />
            </div>
            <div className="flex w-[clamp(280px,20vw,336px)] shrink-0 flex-col gap-6">
              <TradingPanel key={coin} />
              <AccountInfo />
            </div>
          </div>
          <StatusBar />
          <PerpsModalsHost />
        </div>
        <TerminalPerpsToastHost />
      </OrderConfirmProvider>
    </PerpsNavContext.Provider>
  );
}
function Unlocked() {
  useTerminalPerpsInit(true);
  const account = store((s) => s.currentAccount);
  return <Workspace key={[account?.type, account?.address].join('/')} />;
}
export default function TerminalPerpsPage() {
  const { t } = useTranslation();
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );
  return unlocked ? (
    <Unlocked />
  ) : (
    <div className="grid flex-1 place-items-center font-term">
      <div className="max-w-[380px] rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-24 text-center">
        <h2 className="text-term-subtitle-18 font-bold text-term-title-1">
          {t('page.terminal.assets.lockedTitle')}
        </h2>
        <p className="mt-8 text-term-body-14 text-term-text-foot">
          {t('page.terminal.assets.lockedDesc')}
        </p>
      </div>
    </div>
  );
}
