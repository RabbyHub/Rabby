import React, { useMemo } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { useTerminalPerpsStore as store } from '../store';
import { useTerminalPerpsAccount } from '../hooks/useTerminalPerpsAccount';
import { usePerpsNav } from '../hooks/useTerminalPerpsModalNav';
import {
  computeBorrowCapUsed,
  computeCrossMarginRatio,
  computeLtvAdjustedPortfolioValue,
  computePortfolioMarginRatio,
  computeSpotPortfolioValue,
  computeTotalCollateralBalance,
  computeUnifiedAccountRatio,
  formatPerpsPct,
  formatPerpsUsd,
} from '../accountSummary';
import { control, PerpsTooltip } from './common';

const RATIO_DANGER = 2 / 3;
const RATIO_WARNING = 1 / 3;
const EMPTY_SPOT_CTXS: Record<string, never> = {};
const EMPTY_MARKETS: Record<string, never> = {};

function ratioToneClass(ratio: number) {
  if (ratio >= RATIO_DANGER) return 'text-term-red-default';
  if (ratio >= RATIO_WARNING) return 'text-term-orange-default';
  return 'text-term-green-default';
}

function RatioGaugeIcon({ ratio }: { ratio: number }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  const needleAngle = clamped * 270;
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12.0239 3.31396C13.0137 4.46988 13.612 5.97091 13.612 7.612C13.612 9.07327 13.1374 10.4234 12.3347 11.5179L11.3859 10.569C11.9562 9.72484 12.2895 8.70743 12.2895 7.612C12.2895 6.33618 11.8376 5.16611 11.0854 4.25244L12.0239 3.31396Z"
        fill="var(--term-red-default)"
      />
      <path
        d="M7.00052 1C8.53497 1 9.94713 1.52295 11.0691 2.39996L10.1246 3.34446C9.24907 2.70249 8.1694 2.32247 7.00052 2.32247C5.90505 2.32247 4.88727 2.65536 4.04304 3.22564L3.09424 2.27684C4.18874 1.47417 5.53922 1 7.00052 1Z"
        fill="var(--term-orange-default)"
      />
      <path
        d="M3.04647 4.0988C2.21572 5.03312 1.71066 6.26346 1.71066 7.61205C1.71066 8.78093 2.09067 9.8606 2.73264 10.7361L1.78814 11.6806C0.911132 10.5587 0.388184 9.1465 0.388184 7.61205C0.388184 5.89823 1.03981 4.33636 2.10929 3.16162L3.04647 4.0988Z"
        fill="var(--term-green-default)"
      />
      <g transform={`rotate(${needleAngle} 7 7)`}>
        <line
          x1="6.66168"
          y1="7.48562"
          x2="2.09979"
          y2="11.9736"
          stroke="currentColor"
          strokeWidth="0.881621"
        />
      </g>
      <circle cx="7" cy="7" r="1.54307" fill="currentColor" />
    </svg>
  );
}

interface SummaryRowItem {
  key: string;
  label: string;
  tooltip?: string;
  valueText: string;
  gaugeRatio?: number;
}

interface EquityColItem {
  key: string;
  label: string;
  tooltip?: string;
  valueText: string;
  pnl?: number;
}

function LabelWithTip({ label, tooltip }: { label: string; tooltip?: string }) {
  if (!tooltip) return <span className="text-term-text-foot">{label}</span>;
  return (
    <PerpsTooltip title={tooltip}>
      <span className="cursor-default text-term-text-foot underline decoration-dashed underline-offset-4">
        {label}
      </span>
    </PerpsTooltip>
  );
}

export function AccountInfo() {
  const { t } = useTranslation();
  const { openPerpsPopup } = usePerpsNav();
  const {
    accountEquity: accountValue,
    isUnifiedAccount,
    isPortfolioMargin,
  } = useTerminalPerpsAccount();
  const clearinghouseState = store((s) => s.clearinghouseState);
  const clearinghouseStateByDex = store((s) => s.clearinghouseStateByDex);
  const spotState = store((s) => s.spotState);
  const spotAssetCtxs = store((s) =>
    isUnifiedAccount || isPortfolioMargin ? s.spotAssetCtxs : EMPTY_SPOT_CTXS
  );
  const spotMeta = store((s) => s.spotMeta);
  const marketDataMap = store((s) =>
    isUnifiedAccount ? s.marketDataMap : EMPTY_MARKETS
  );

  const summary = useMemo(() => {
    const tk = (k: string) => t(`page.perpsPro.accountInfo.${k}`);
    const positionAllPnl =
      clearinghouseState?.assetPositions
        ?.reduce(
          (acc, ap) => acc.plus(new BigNumber(ap.position.unrealizedPnl || 0)),
          new BigNumber(0)
        )
        ?.toNumber() ?? 0;
    const maintenanceMargin = Number(
      clearinghouseState?.crossMaintenanceMarginUsed || 0
    );
    const mmRow: SummaryRowItem = {
      key: 'mm',
      label: tk('maintenanceMargin'),
      tooltip: tk('maintenanceMarginTips'),
      valueText: formatPerpsUsd(maintenanceMargin),
    };
    const pnlCol: EquityColItem = {
      key: 'pnl',
      label: tk('unrealizedPnl'),
      valueText: '',
      pnl: positionAllPnl,
    };

    if (isPortfolioMargin) {
      const ratio = computePortfolioMarginRatio(spotState);
      const ltvAdjusted = computeLtvAdjustedPortfolioValue(
        spotState.balances,
        spotAssetCtxs,
        spotMeta
      );
      const borrowCapUsed = computeBorrowCapUsed(spotState);
      const portfolioValue = computeSpotPortfolioValue(
        spotState.balances,
        spotAssetCtxs,
        spotMeta
      );
      return {
        title: tk('portfolioMarginSummary'),
        summaryRows: [
          {
            key: 'ratio',
            label: tk('portfolioMarginRatio'),
            tooltip: tk('portfolioMarginRatioTips'),
            valueText: formatPerpsPct(ratio),
            gaugeRatio: ratio,
          },
          mmRow,
          {
            key: 'ltv',
            label: tk('ltvAdjustedPortfolioValue'),
            tooltip: tk('ltvAdjustedPortfolioValueTips'),
            valueText: formatPerpsUsd(ltvAdjusted),
          },
          {
            key: 'borrow',
            label: tk('borrowCapUsed'),
            tooltip: tk('borrowCapUsedTips'),
            valueText: formatPerpsPct(borrowCapUsed),
          },
        ] as SummaryRowItem[],
        equityCols: [
          {
            key: 'pv',
            label: tk('portfolioValue'),
            tooltip: tk('portfolioValuePortfolioMarginTips'),
            valueText: formatPerpsUsd(portfolioValue),
          },
          pnlCol,
        ] as EquityColItem[],
      };
    }

    if (isUnifiedAccount) {
      const ratio = computeUnifiedAccountRatio({
        clearinghouseStateByDex,
        clearinghouseState,
        marketDataMap,
        spotBalancesMap: spotState.balancesMap,
      });
      const totalCollateral = computeTotalCollateralBalance(
        spotState.balances,
        spotAssetCtxs,
        spotMeta
      );
      const portfolioValue = computeSpotPortfolioValue(
        spotState.balances,
        spotAssetCtxs,
        spotMeta
      );
      return {
        title: tk('unifiedAccountSummary'),
        summaryRows: [
          {
            key: 'ratio',
            label: tk('unifiedAccountRatio'),
            tooltip: tk('unifiedAccountRatioTips'),
            valueText: formatPerpsPct(ratio),
            gaugeRatio: ratio,
          },
          mmRow,
          {
            key: 'tc',
            label: tk('totalCollateralBalance'),
            tooltip: tk('totalCollateralBalanceTips'),
            valueText: formatPerpsUsd(totalCollateral),
          },
        ] as SummaryRowItem[],
        equityCols: [
          {
            key: 'pv',
            label: tk('portfolioValue'),
            tooltip: tk('portfolioValueUnifiedTips'),
            valueText: formatPerpsUsd(portfolioValue),
          },
          pnlCol,
        ] as EquityColItem[],
      };
    }

    const ratio = computeCrossMarginRatio(clearinghouseState);
    const marginBalance = Number(
      clearinghouseState?.crossMarginSummary?.accountValue || 0
    );
    const balance = Number(accountValue || 0) - positionAllPnl;
    return {
      title: tk('perpsAccountSummary'),
      summaryRows: [
        {
          key: 'ratio',
          label: tk('crossMarginRatio'),
          tooltip: tk('crossMarginRatioTips'),
          valueText: formatPerpsPct(ratio),
          gaugeRatio: ratio,
        },
        mmRow,
        {
          key: 'mb',
          label: tk('marginBalance'),
          tooltip: tk('marginBalanceTips'),
          valueText: formatPerpsUsd(marginBalance),
        },
      ] as SummaryRowItem[],
      equityCols: [
        {
          key: 'bal',
          label: tk('balance'),
          tooltip: tk('balanceTip'),
          valueText: formatPerpsUsd(balance),
        },
        pnlCol,
      ] as EquityColItem[],
    };
  }, [
    t,
    clearinghouseState,
    clearinghouseStateByDex,
    spotState,
    spotAssetCtxs,
    spotMeta,
    marketDataMap,
    accountValue,
    isUnifiedAccount,
    isPortfolioMargin,
  ]);

  return (
    <section
      aria-label="Account summary"
      className="flex w-full grow shrink-0 basis-auto flex-col gap-12 rounded-[6px] border border-solid border-term-line-card-lg bg-term-card-bg-large p-12 text-term-caption-1 tabular-nums"
    >
      <h3 className="m-0 font-medium text-term-title-1">{summary.title}</h3>
      <div className="flex flex-col gap-10">
        {summary.summaryRows.map((row) => (
          <div key={row.key} className="flex items-center justify-between">
            <LabelWithTip label={row.label} tooltip={row.tooltip} />
            {row.gaugeRatio != null ? (
              <div className="flex items-center gap-4">
                <span className="flex items-center text-term-title-1">
                  <RatioGaugeIcon ratio={row.gaugeRatio} />
                </span>
                <span className={ratioToneClass(row.gaugeRatio)}>
                  {row.valueText}
                </span>
              </div>
            ) : (
              <span className="text-term-text-body">{row.valueText}</span>
            )}
          </div>
        ))}
      </div>

      <div className="my-4 h-0 border-t border-solid border-term-line" />

      <h3 className="m-0 font-medium text-term-title-1">
        {t('page.perpsPro.accountInfo.accountEquity')}
      </h3>
      <div className="grid grid-cols-2 gap-8">
        {summary.equityCols.map((col) => (
          <div key={col.key} className="min-w-0">
            <div className="mb-4 flex">
              <LabelWithTip label={col.label} tooltip={col.tooltip} />
            </div>
            {col.pnl != null ? (
              <span
                className={
                  col.pnl >= 0
                    ? 'text-term-green-default'
                    : 'text-term-red-default'
                }
              >
                {col.pnl >= 0 ? '+' : '-'}
                {formatPerpsUsd(Math.abs(col.pnl))}
              </span>
            ) : (
              <span className="text-term-text-body">{col.valueText}</span>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-8 pt-4">
        {(['deposit', 'withdraw'] as const).map((key) => (
          <button
            type="button"
            key={key}
            className={cn(control, 'h-32 cursor-pointer')}
            onClick={() => openPerpsPopup(key)}
          >
            {t(`page.perpsPro.accountInfo.${key}`)}
          </button>
        ))}
      </div>
    </section>
  );
}
