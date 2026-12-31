import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BalanceCacheData } from '@/db/schema/balance';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type { CurveChartData } from '@/ui/views/Dashboard/components/BalanceView/useCurve';
import { BalanceDotChart } from './BalanceDotChart';
import { ReceivePopover } from './ReceiveDialog';

const EyeIcon = ({ hidden }: { hidden: boolean }) => (
  <svg viewBox="0 0 16 16" fill="none" className="h-14 w-14" aria-hidden="true">
    <path
      d="M1.5 8C2.8 5.2 5.2 3.7 8 3.7C10.8 3.7 13.2 5.2 14.5 8C13.2 10.8 10.8 12.3 8 12.3C5.2 12.3 2.8 10.8 1.5 8Z"
      stroke="currentColor"
      strokeWidth="1.3"
    />
    <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.3" />
    {hidden ? (
      <path
        d="M2.5 13.5L13.5 2.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    ) : null}
  </svg>
);

const QrIcon = () => (
  <svg
    viewBox="0 0 18 18"
    fill="none"
    className="h-12 w-12 shrink-0 opacity-85"
    aria-hidden="true"
  >
    <rect
      x="2.5"
      y="2.5"
      width="5"
      height="5"
      rx="0.9"
      stroke="currentColor"
      strokeWidth="1.35"
    />
    <rect
      x="10.5"
      y="2.5"
      width="5"
      height="5"
      rx="0.9"
      stroke="currentColor"
      strokeWidth="1.35"
    />
    <rect
      x="2.5"
      y="10.5"
      width="5"
      height="5"
      rx="0.9"
      stroke="currentColor"
      strokeWidth="1.35"
    />
    <path
      d="M10.5 10.5H12.7V12.7H10.5V10.5ZM13.8 13.8H15.5V15.5H13.8V13.8ZM13.8 10.5H15.5V12.2H13.8V10.5ZM10.5 13.8H12.2V15.5H10.5V13.8Z"
      fill="currentColor"
    />
  </svg>
);

export const BalanceCard = memo(
  ({
    className,
    balance,
    isLoading,
    chartData,
    hiddenBalance,
    onToggleHidden,
    receiveOpen,
    onReceiveOpenChange,
    receiveAddress,
    receiveAccountName,
    receiveAccountType,
  }: {
    className?: string;
    balance: BalanceCacheData | null;
    isLoading: boolean;
    chartData: CurveChartData;
    hiddenBalance: boolean;
    onToggleHidden: () => void;
    receiveOpen: boolean;
    onReceiveOpenChange: (nextOpen: boolean) => void;
    receiveAddress: string;
    receiveAccountName?: string;
    receiveAccountType?: string;
  }) => {
    const { t } = useTranslation();

    const totalUsd = balance?.total_usd_value;
    const displayAmount = hiddenBalance
      ? '••••'
      : typeof totalUsd === 'number' && Number.isFinite(totalUsd)
      ? formatUsdValue(totalUsd)
      : isLoading
      ? '—'
      : '$0.00';

    const hasCurve = chartData.list.length > 0 && !chartData.isEmptyAssets;
    const changeSign = chartData.isLoss ? '-' : '+';
    const displayChange = hiddenBalance
      ? '••••'
      : hasCurve
      ? `${changeSign}${chartData.changePercent}`
      : '0.00%';

    return (
      <section
        className={cn(
          'flex h-full min-h-0 min-w-0 flex-col rounded-[16px] border border-solid border-term-line-card-lg bg-term-card-bg-large px-24 pt-16 pb-12',
          className
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-12">
          <div className="min-w-0">
            <div className="flex items-center gap-6 text-term-caption-1 font-normal text-term-text-body">
              <span>{t('page.terminal.assets.totalBalance')}</span>
              <button
                type="button"
                aria-pressed={hiddenBalance}
                aria-label={
                  hiddenBalance
                    ? t('page.terminal.assets.showBalances')
                    : t('page.terminal.assets.hideBalances')
                }
                onClick={onToggleHidden}
                className="grid h-20 w-20 place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
              >
                <EyeIcon hidden={hiddenBalance} />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-12">
              <strong className="truncate text-[32px] leading-[34px] font-semibold tracking-[-0.04em] text-term-title-1 tabular-nums">
                {displayAmount}
              </strong>
              <ReceivePopover
                open={receiveOpen}
                onOpenChange={onReceiveOpenChange}
                address={receiveAddress}
                accountName={receiveAccountName}
                accountType={receiveAccountType}
              >
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={receiveOpen}
                  disabled={!receiveAddress}
                  className={cn(
                    'inline-flex h-24 shrink-0 cursor-pointer items-center gap-4 rounded-term-element border border-solid border-transparent px-8 text-term-caption-1 font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                    receiveOpen
                      ? 'bg-term-title-1/[0.12] text-term-title-1'
                      : 'bg-term-card-bg-small text-term-text-body hover:bg-term-title-1/[0.10] hover:text-term-title-1'
                  )}
                >
                  <QrIcon />
                  <span>{t('page.terminal.assets.receive')}</span>
                </button>
              </ReceivePopover>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="text-term-caption-1 font-normal text-term-text-body">
              {t('page.terminal.assets.assetChange24h')}
            </div>
            <strong
              className={cn(
                'mt-4 block text-term-title-24 font-medium tabular-nums',
                hiddenBalance
                  ? 'text-term-text-foot'
                  : !hasCurve
                  ? 'text-term-title-1'
                  : chartData.isLoss
                  ? 'text-term-red-default'
                  : 'text-term-green-default'
              )}
            >
              {displayChange}
            </strong>
          </div>
        </div>

        <BalanceDotChart chartData={chartData} hiddenBalance={hiddenBalance} />
      </section>
    );
  }
);
