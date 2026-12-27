import React, { useState } from 'react';
import { Popover, Tooltip } from 'antd';
import type { TooltipProps } from 'antd';
import { ReactComponent as RcIconInfo } from '@/ui/assets/info-cc.svg';
import { cn } from '@/ui/utils/cn';
import type { MarketData } from '../types';
import { formatPerpsCoin } from '../utils';
import styles from '../Perps.module.css';

export const control =
  'rounded-[6px] border border-solid border-term-line-card-sm bg-term-card-bg-small font-medium text-term-title-1 hover:border-term-brand-default';
export const field =
  'min-w-0 rounded-[6px] border border-solid border-term-line-card-sm bg-term-card-bg-input px-8 text-term-text-body outline-none focus-within:border-term-brand-default';
export const surface = cn(
  styles.surface,
  'rounded-term-card border border-solid border-term-line-card-sm p-16 font-term text-term-caption-1 text-term-text-body shadow-[0px_4px_24px_0px_rgba(0,0,0,0.24)]'
);
export const tooltipSurface = cn(
  styles.tooltipSurface,
  'rounded-term-element px-12 py-8 font-term text-term-caption-1 text-term-title-1 whitespace-pre-line shadow-none'
);

const TOOLTIP_GAP = 3 + 8;
const TOOLTIP_EDGE = 14;
const TOOLTIP_OVERFLOW = { adjustX: 1, adjustY: 1 };
const TOOLTIP_TARGET_OFFSET = [0, 0];
const TOOLTIP_PLACEMENTS: NonNullable<TooltipProps['builtinPlacements']> = {
  top: {
    points: ['bc', 'tc'],
    offset: [0, -TOOLTIP_GAP],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
  },
  bottom: {
    points: ['tc', 'bc'],
    offset: [0, TOOLTIP_GAP],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
  },
  left: {
    points: ['cr', 'cl'],
    offset: [-TOOLTIP_GAP, 0],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
  },
  right: {
    points: ['cl', 'cr'],
    offset: [TOOLTIP_GAP, 0],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
  },
  topLeft: {
    points: ['bl', 'tc'],
    offset: [-TOOLTIP_EDGE, -TOOLTIP_GAP],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
    autoArrow: false,
  },
  topRight: {
    points: ['br', 'tc'],
    offset: [TOOLTIP_EDGE, -TOOLTIP_GAP],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
    autoArrow: false,
  },
  bottomLeft: {
    points: ['tl', 'bc'],
    offset: [-TOOLTIP_EDGE, TOOLTIP_GAP],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
    autoArrow: false,
  },
  bottomRight: {
    points: ['tr', 'bc'],
    offset: [TOOLTIP_EDGE, TOOLTIP_GAP],
    overflow: TOOLTIP_OVERFLOW,
    targetOffset: TOOLTIP_TARGET_OFFSET,
    autoArrow: false,
  },
};

export function PerpsTooltip({
  title,
  children,
  placement = 'top',
  open,
  classNames,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  placement?:
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'topLeft'
    | 'topRight'
    | 'bottomLeft'
    | 'bottomRight';
  open?: boolean;
  classNames?: { root?: string; container?: string; arrow?: string };
}) {
  return (
    <Tooltip
      title={title}
      placement={placement}
      open={open}
      builtinPlacements={TOOLTIP_PLACEMENTS}
      rootClassName={styles.tooltip}
      classNames={{
        root: classNames?.root,
        container: cn(tooltipSurface, classNames?.container),
        arrow: cn(styles.arrow, classNames?.arrow),
      }}
    >
      {children}
    </Tooltip>
  );
}
export function PerpsTip({
  hint,
  className,
}: {
  hint: React.ReactNode;
  className?: string;
}) {
  return (
    <PerpsTooltip title={hint}>
      <span
        role="img"
        aria-label={typeof hint === 'string' ? hint : 'Info'}
        tabIndex={0}
        className={cn(
          'inline-flex shrink-0 cursor-default items-center justify-center align-middle text-term-text-sec transition-colors hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default',
          className
        )}
      >
        <RcIconInfo
          viewBox="0 0 14 14"
          className="shrink-0 block h-[14px] w-[14px]"
        />
      </span>
    </PerpsTooltip>
  );
}
export const tabClass = (active: boolean) =>
  cn(
    'relative flex h-full shrink-0 cursor-pointer items-center font-medium transition-colors hover:text-term-title-1',
    active
      ? 'text-term-title-1 after:absolute after:inset-x-0 after:bottom-0 after:mx-auto after:h-2 after:w-20 after:rounded-[1px] after:bg-term-brand-default'
      : 'text-term-text-sec'
  );
export function PerpsCheckbox({
  checked,
  disabled,
  onChange,
  children,
  title,
  className,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <label
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-6 select-none',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        className
      )}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className={cn(
          'grid h-[14px] w-[14px] shrink-0 place-items-center rounded-[3px] border border-solid transition-colors',
          checked
            ? 'border-term-brand-default bg-term-brand-default text-term-title-1'
            : 'border-term-line-card-sm bg-transparent hover:border-term-brand-4'
        )}
      >
        {checked && (
          <svg
            width="10"
            height="10"
            viewBox="0 0 12 12"
            fill="none"
            className="block"
          >
            <path
              d="M2.5 6.2L5 8.7L9.5 3.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      {children}
    </label>
  );
}
export function Menu({
  label,
  children,
  className,
  title,
}: {
  label: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  className?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      arrow={false}
      placement="bottomLeft"
      destroyOnHidden
      classNames={{ container: surface }}
      content={children(() => setOpen(false))}
    >
      <button
        type="button"
        title={title}
        aria-expanded={open}
        className={cn(
          'flex shrink-0 items-center gap-6 hover:text-term-title-1',
          className
        )}
      >
        {label}
        <svg
          width="12"
          height="8"
          viewBox="0 0 12 8"
          fill="none"
          className="text-term-text-foot"
        >
          <path d="m1 1 5 5 5-5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
    </Popover>
  );
}
const numberFormatCache = new Map<string, Intl.NumberFormat>();
function getNumberFormatter(digits: number, fixed: boolean) {
  const clamped = Math.max(0, Math.min(20, Math.floor(digits)));
  const key = `${clamped}:${fixed ? 1 : 0}`;
  let fmt = numberFormatCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: clamped,
      minimumFractionDigits: fixed ? clamped : 0,
    });
    numberFormatCache.set(key, fmt);
  }
  return fmt;
}
export function numberText(value: unknown, digits = 2, fixed = false) {
  if (value == null || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return getNumberFormatter(digits, fixed).format(num);
}
export const usd = (n: unknown) =>
  n == null || !Number.isFinite(Number(n)) ? '—' : '$' + numberText(n, 2, true);
export const signed = (n: number, digits = 2) =>
  (n > 0 ? '+' : '') + numberText(n, digits, true);
export const tone = (n: number) =>
  n > 0
    ? 'text-term-green-default'
    : n < 0
    ? 'text-term-red-default'
    : 'text-term-text-body';
export const baseName = (coin: string, market?: MarketData) =>
  formatPerpsCoin(market?.displayName || coin);
export const pairName = (coin: string, market?: MarketData) =>
  baseName(coin, market) + '-' + (market?.quoteAsset || 'USDC');
export function Change({ market }: { market?: MarketData }) {
  const pct = (Number(market?.markPx) / Number(market?.prevDayPx) - 1) * 100;
  return Number.isFinite(pct) ? (
    <span className={tone(pct)}>{signed(pct)}%</span>
  ) : (
    <>—</>
  );
}
export function SortIcon({ order }: { order: 'ascend' | 'descend' | null }) {
  const activeColor = 'var(--term-title-1)';
  const inactiveColor = 'var(--term-text-sec)';
  const upColor = order === 'ascend' ? activeColor : inactiveColor;
  const downColor = order === 'descend' ? activeColor : inactiveColor;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 4.5L6 1.5L9 4.5L3 4.5Z"
        style={{ fill: upColor, stroke: upColor }}
        strokeWidth="0.75"
        strokeLinejoin="round"
      />
      <path
        d="M9 7.5L6 10.5L3 7.5H9Z"
        style={{ fill: downColor, stroke: downColor }}
        strokeWidth="0.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export function Pair({ coin, market }: { coin: string; market?: MarketData }) {
  return (
    <span className="inline-flex items-center gap-6 align-middle whitespace-nowrap text-term-title-1">
      {market?.logoUrl ? (
        <img
          src={market.logoUrl}
          alt=""
          className="h-20 w-20 shrink-0 rounded-full"
        />
      ) : (
        <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-caption-1">
          {baseName(coin, market)[0]}
        </span>
      )}
      {pairName(coin, market)}
      {market?.dexId && (
        <span className="rounded-[4px] bg-term-brand-1 px-4 py-2 text-term-tag-label text-term-text-foot uppercase">
          {market.dexId}
        </span>
      )}
    </span>
  );
}
