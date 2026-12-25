import React, { useMemo } from 'react';
import clsx from 'clsx';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  YAxis,
} from 'recharts';

import { cn } from '@/ui/utils/cn';

import { PoolTags, TokenLogos } from './PoolVisuals';
import type {
  StakingPool,
  StakingPoolCurveMetric,
  StakingPoolCurvePoint,
} from '../types';
import {
  formatStakingNumber,
  formatStakingPercent,
  formatStakingTVL,
} from '../utils/format';

const getMetricText = (pool: StakingPool, metric: StakingPoolCurveMetric) =>
  metric === 'apr'
    ? formatStakingPercent(pool.apr)
    : formatStakingTVL(pool.tvl);

const getMetricLabel = (
  pool: StakingPool,
  metric: StakingPoolCurveMetric,
  tvlLabel: string
) => (metric === 'apr' ? pool.metricLabel : tvlLabel);

const getOrdinalSuffix = (day: number) => {
  if (day >= 11 && day <= 13) {
    return 'th';
  }

  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
};

const formatChartDateLabel = (timestamp: number) => {
  const date = dayjs.unix(timestamp);
  const day = date.date();
  return `${date.format('MMM')} ${day}${getOrdinalSuffix(day)}`;
};

const CurveTooltip = ({
  active,
  payload,
  label,
  metric,
  metricLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ value?: unknown; payload?: { label?: string } }>;
  label?: string | number;
  metric: StakingPoolCurveMetric;
  metricLabel: string;
}) => {
  if (!active || !payload?.length) {
    return null;
  }

  const value = Number(payload[0]?.value);
  const valueText =
    metric === 'apr'
      ? `${formatStakingNumber(value)}%`
      : formatStakingTVL(value);
  const markerColor =
    metric === 'apr' ? 'var(--r-green-default)' : 'var(--r-blue-default)';
  const dateLabel = payload[0]?.payload?.label || label;

  return (
    <div className="flex min-w-[110px] flex-col gap-8 rounded-[8px] border-[0.5px] border-r-neutral-line bg-r-neutral-card1 p-8 text-12 font-normal text-r-neutral-body shadow-(--staking-chart-tooltip-shadow)">
      <div className="whitespace-nowrap text-r-neutral-foot">{dateLabel}</div>
      <div className="flex w-full items-center justify-between gap-12 whitespace-nowrap">
        <div className="flex items-center gap-4">
          <span
            className="h-[11px] w-[11px] shrink-0 rounded-[4px]"
            style={{ background: markerColor }}
          />
          <span>{metricLabel}</span>
        </div>
        <span>{valueText}</span>
      </div>
    </div>
  );
};

const CHART_BOX =
  'h-[96px] w-[360px] rounded-[8px] bg-(--staking-chart-placeholder-bg)';

const PoolCurve = ({
  points,
  loading,
  metric,
  metricLabel,
}: {
  points: StakingPoolCurvePoint[];
  loading: boolean;
  metric: StakingPoolCurveMetric;
  metricLabel: string;
}) => {
  const { t } = useTranslation();
  const curveColor =
    metric === 'apr' ? 'var(--r-green-default)' : 'var(--r-blue-default)';
  const chartData = useMemo(
    () =>
      points.map((point) => ({
        label: formatChartDateLabel(point.timestamp),
        value: metric === 'apr' ? point.value * 100 : point.value,
      })),
    [metric, points]
  );

  if (loading) {
    return <div className={CHART_BOX} />;
  }

  if (!chartData.length) {
    return (
      <div
        className={cn(
          CHART_BOX,
          'flex items-center justify-center text-13 text-r-neutral-foot'
        )}
      >
        {t('page.staking.detail.noChartData')}
      </div>
    );
  }

  return (
    <div className="h-[96px] w-[360px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          accessibilityLayer={false}
          data={chartData}
          margin={{ top: 0, right: 0, bottom: 8, left: 0 }}
        >
          <defs>
            <linearGradient id="stakingDetailCurve" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={curveColor} stopOpacity={0.22} />
              <stop offset="1" stopColor={curveColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={['auto', 'auto']} />
          <ChartTooltip
            cursor={{
              stroke: 'rgba(var(--r-neutral-title1-rgb), 0.18)',
              strokeWidth: 1,
              strokeDasharray: '3 3',
            }}
            content={(props) => (
              <CurveTooltip
                {...props}
                metric={metric}
                metricLabel={metricLabel}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke={curveColor}
            fill="url(#stakingDetailCurve)"
            strokeWidth={2}
            dot={false}
            activeDot={{
              r: 4.5,
              fill: 'var(--r-neutral-title2)',
              stroke: curveColor,
              strokeWidth: 2,
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};

const MetricSwitch = ({
  metric,
  setMetric,
  pool,
}: {
  metric: StakingPoolCurveMetric;
  setMetric: (metric: StakingPoolCurveMetric) => void;
  pool: StakingPool;
}) => {
  const { t } = useTranslation();

  return (
    <div className="inline-flex h-24 items-center rounded-[4px] bg-(--staking-segment-bg) px-[3px] py-2">
      {(['tvl', 'apr'] as StakingPoolCurveMetric[]).map((item) => (
        <button
          key={item}
          type="button"
          className={clsx(
            'inline-flex h-20 min-w-[41px] items-center justify-center rounded-[4px] border-0 px-8 py-2 text-13 leading-[16px]',
            metric === item
              ? 'bg-(--staking-segment-active-bg) font-medium text-r-neutral-title1'
              : 'bg-transparent text-r-neutral-foot'
          )}
          onClick={() => setMetric(item)}
        >
          {item === 'tvl' ? t('page.staking.metrics.tvl') : pool.metricLabel}
        </button>
      ))}
    </div>
  );
};

export const DetailSummary = ({
  pool,
  curve,
  curveLoading,
  metric,
  setMetric,
}: {
  pool: StakingPool;
  curve: StakingPoolCurvePoint[];
  curveLoading: boolean;
  metric: StakingPoolCurveMetric;
  setMetric: (metric: StakingPoolCurveMetric) => void;
}) => {
  const { t } = useTranslation();
  const metricLabel = getMetricLabel(
    pool,
    metric,
    t('page.staking.metrics.tvl')
  );

  return (
    <div className="flex w-full flex-col gap-[16px] px-[20px] py-[10px]">
      <div className="flex items-center gap-[12px]">
        <TokenLogos
          tokens={pool.tokens.supplies}
          chainServerId={pool.chain_id}
          size="detail"
        />
        <div className="flex min-w-0 flex-col gap-[6px]">
          <div className="truncate text-[22px] leading-[20px] font-bold text-r-neutral-title1">
            {pool.display_name || pool.name || pool.id}
          </div>
          <PoolTags pool={pool} protocol={pool.protocol} size="detail" />
        </div>
      </div>

      <div className="flex w-full items-end justify-between">
        <div className="flex items-end gap-[8px]">
          <span className="text-[18px] leading-[20px] text-r-neutral-body">
            {getMetricText(pool, metric)}
          </span>
          <span className="text-[13px] leading-[16px] font-semibold text-r-neutral-foot">
            {metricLabel}
          </span>
        </div>
        <MetricSwitch metric={metric} setMetric={setMetric} pool={pool} />
      </div>

      <PoolCurve
        points={curve}
        loading={curveLoading}
        metric={metric}
        metricLabel={metricLabel}
      />
    </div>
  );
};
