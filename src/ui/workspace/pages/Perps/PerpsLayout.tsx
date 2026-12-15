import React from 'react';
import { useTranslation } from 'react-i18next';
import { AccountInfo } from '@/ui/views/DesktopPerps/components/AccountInfo';
import { ChartArea } from '@/ui/views/DesktopPerps/components/ChartArea';
import { OrderBookTrades } from '@/ui/views/DesktopPerps/components/OrderBookTrades';
import { ResizableVSplit } from '@/ui/views/DesktopPerps/components/ResizableVSplit';
import { StatusBar } from '@/ui/views/DesktopPerps/components/StatusBar';
import { TradingPanel } from '@/ui/views/DesktopPerps/components/TradingPanel';
import { UserInfoHistory } from '@/ui/views/DesktopPerps/components/UserInfoHistory';
import { usePerpsViewOnlyReason } from '@/ui/views/DesktopPerps/viewOnly';

// Same proportions as Perps Pro: the trading panel's bottom edge lines up with
// the chart block, which is also the split's default top height.
const RIGHT_PANEL_HEIGHT = 663;

// The workspace's own key: Perps Pro remembers its split height under
// `perps-layout-top-height-v1` on the same origin.
const TOP_HEIGHT_KEY = 'workspace-perps-layout-top-height-v1';

/** Stands in for the trading panel while the address can't trade. */
const ReadOnlyPanel = ({ reason }: { reason: string }) => {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-8 px-24 text-center">
      <div className="text-15 font-medium text-r-neutral-title-1">
        {t('page.workspace.perps.viewOnly.title')}
      </div>
      <div className="text-13 leading-[18px] text-rb-neutral-foot">
        {reason}
      </div>
    </div>
  );
};

/**
 * Perps Pro's screen without its top bar, filling the area under the
 * workspace header: chart and order book over the account tabs, the trading
 * panel and account summary on the right, and the status bar at the bottom.
 */
export const PerpsLayout = ({
  onOpenSettings,
}: {
  onOpenSettings: () => void;
}) => {
  const viewOnlyReason = usePerpsViewOnlyReason();

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-rb-neutral-bg-page">
      <div className="flex min-h-0 flex-1 overflow-auto p-[6px]">
        {/* Below this size the page scrolls instead of squeezing the panels. */}
        <div className="flex min-h-[1100px] min-w-[1280px] flex-1 gap-[6px]">
          <ResizableVSplit
            className="flex min-h-0 min-w-0 flex-col overflow-hidden"
            style={{ flex: '1 1 0%' }}
            storageKey={TOP_HEIGHT_KEY}
            defaultTopHeight={RIGHT_PANEL_HEIGHT}
            topClassName="flex gap-[6px] min-h-0"
            bottomClassName="flex-1 min-h-0 rounded-[6px] overflow-hidden bg-rb-neutral-bg-1"
            top={
              <>
                <div
                  className="min-h-0 min-w-[560px] overflow-hidden rounded-[6px] bg-rb-neutral-bg-1"
                  style={{ flex: '1 1 0%' }}
                >
                  <ChartArea />
                </div>
                <div
                  className="min-h-0 overflow-hidden rounded-[6px] bg-rb-neutral-bg-1"
                  style={{
                    flexGrow: 0,
                    flexShrink: 0,
                    flexBasis: 'clamp(260px, 18vw, 320px)',
                  }}
                >
                  <OrderBookTrades />
                </div>
              </>
            }
            bottom={<UserInfoHistory hideFloatingWidgetToggle />}
          />

          <div
            className="flex min-h-0 flex-col gap-[6px] overflow-hidden"
            style={{
              flexGrow: 0,
              flexShrink: 0,
              flexBasis: 'clamp(276px, 20vw, 336px)',
            }}
          >
            <div
              className="min-h-0 overflow-hidden rounded-[6px] bg-rb-neutral-bg-1"
              style={{ flex: `0 0 ${RIGHT_PANEL_HEIGHT}px` }}
            >
              {viewOnlyReason ? (
                <ReadOnlyPanel reason={viewOnlyReason} />
              ) : (
                <TradingPanel />
              )}
            </div>
            <div
              className="overflow-hidden rounded-[6px] bg-rb-neutral-bg-1"
              style={{ flex: '1 0 auto' }}
            >
              <AccountInfo />
            </div>
          </div>
        </div>
      </div>

      <div className="px-[6px] pb-[6px]">
        <StatusBar placement="inline" onOpenSettings={onOpenSettings} />
      </div>
    </div>
  );
};
