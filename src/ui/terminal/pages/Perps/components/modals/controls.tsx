import React, { useLayoutEffect, useRef, useState } from 'react';
import BigNumber from 'bignumber.js';
import { cn } from '@/ui/utils/cn';
import {
  ALL_PERPS_QUOTE_ASSETS,
  PerpsQuoteAsset,
} from '@/utils/perps/quoteAsset';
import { useTerminalPerpsStore as store } from '../../store';
import { getErrorMessage } from '../../utils';
import { terminalPerpsToast as toast } from '../PerpsToast';
import { numberText } from '../common';
import { DismissLock } from './PerpsDialog';
import styles from '../../Perps.module.css';

export const card =
  'grid gap-10 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 py-12';
export const inputClass =
  'flex min-w-0 items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 h-[44px] focus-within:border-term-brand-default';
export const secondary =
  'rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-6 font-medium hover:border-term-brand-default disabled:opacity-40';
export function Row({
  label,
  children,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-8 text-term-caption-2">
      <span className="shrink-0 text-term-text-foot">{label}</span>
      <span className="min-w-0 break-words text-right font-medium text-term-title-1">
        {children}
      </span>
    </div>
  );
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex gap-0 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small p-4">
      {options.map((option) => (
        <button
          type="button"
          key={option}
          disabled={disabled}
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className={cn(
            'flex-1 whitespace-nowrap px-10 py-4 text-term-body-14',
            option === value
              ? 'rounded-[5px] bg-term-tab-active font-bold text-term-bg-1'
              : 'bg-transparent font-medium text-term-text-foot hover:text-term-title-1'
          )}
        >
          {option}
        </button>
      ))}
    </div>
  );
}
export function AssetTabs({
  label,
  value,
  onChange,
  locked,
}: {
  label: string;
  value: PerpsQuoteAsset;
  onChange: (asset: PerpsQuoteAsset) => void;
  locked?: boolean;
}) {
  return (
    <div className="grid gap-6">
      <Row label={label}>{locked && value}</Row>
      {!locked && (
        <Tabs
          options={ALL_PERPS_QUOTE_ASSETS}
          value={value}
          onChange={onChange}
        />
      )}
    </div>
  );
}
export function Spinner() {
  return (
    <span
      role="status"
      aria-label="Loading"
      className="inline-block h-16 w-16 animate-spin rounded-full border-2 border-solid border-term-title-1/40 border-t-term-title-1"
    />
  );
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = React.useContext(DismissLock);
  const pending = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function run(
    action: () => Promise<unknown>,
    success?: string,
    done?: () => void
  ) {
    if (pending.current) return;
    pending.current = true;
    lock?.(true);
    setError('');
    setBusy(true);
    try {
      await action();
      if (!mounted.current) return;
      if (success) toast.success(success);
      done?.();
    } catch (e) {
      if (mounted.current) {
        toast.error(e);
        setError(getErrorMessage(e));
      }
    } finally {
      pending.current = false;
      lock?.(false);
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, error, run };
}
export function Warning({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="break-words rounded-term-element bg-term-red-bg-1 p-10 text-term-caption-2 text-term-red-default"
    >
      {children}
    </div>
  );
}
export function ReadOnly() {
  return (
    <div className="rounded-term-element bg-term-orange-bg-1 p-12 text-term-caption-2 text-term-orange-default">
      Read-only. Select a software account to sign. Hardware wallets can only
      view Perps.
    </div>
  );
}
export function ActionPanel({
  label = 'Confirm',
  progress = 'Submitting...',
  submit,
  success,
  done,
  disabled,
  error,
  children,
  action,
}: {
  label?: string;
  progress?: string;
  submit: () => Promise<unknown>;
  success: string;
  done: () => void;
  disabled?: boolean;
  error?: string;
  children: React.ReactNode;
  action?: ReturnType<typeof useAction>;
}) {
  const local = useAction();
  const { busy, run, error: failure } = action ?? local;
  const isLogin = store((s) => s.isLogin);
  return (
    <fieldset disabled={busy} className="grid min-w-0 gap-14">
      {!isLogin && <ReadOnly />}
      {children}
      {(error || failure) && <Warning>{error || failure}</Warning>}
      <button
        type="button"
        disabled={busy || !isLogin || !!error || disabled}
        onClick={() => run(submit, success, done)}
        className="flex h-[48px] items-center justify-center gap-8 rounded-term-card bg-term-brand-default font-bold text-term-title-1 disabled:bg-term-brand-disable disabled:text-term-title-1/40"
      >
        {busy ? (
          <>
            <Spinner />
            {progress}
          </>
        ) : (
          label
        )}
      </button>
    </fieldset>
  );
}
export function DecimalField({
  label,
  value,
  onChange,
  unit,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
}) {
  return (
    <label className="grid gap-6 text-term-caption-2 text-term-text-foot">
      {label}
      <span className={inputClass}>
        <input
          aria-label={label}
          inputMode="decimal"
          placeholder="0.00"
          className="min-w-0 flex-1 bg-transparent text-term-body-16 font-medium text-term-title-1 outline-none"
          value={value}
          onChange={(e) => {
            if (/^\d*\.?\d*$/.test(e.target.value)) onChange(e.target.value);
          }}
        />
        {unit}
      </span>
    </label>
  );
}
export function Slider({
  label,
  value,
  onChange,
  step = 1,
  min = 0,
  max = 100,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: number;
  min?: number;
  max?: number;
}) {
  const n = Math.max(min, Math.min(value || 0, max));
  return (
    <input
      aria-label={label}
      className={styles.slider}
      type="range"
      step={step}
      min={min}
      max={max}
      value={n}
      style={
        {
          '--term-progress':
            ((n - min) / Math.max(step, max - min)) * 100 + '%',
        } as React.CSSProperties
      }
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
export function amountError(
  amount: string,
  available: BigNumber.Value,
  decimals: number
) {
  if (!amount) return '';
  const value = new BigNumber(amount);
  if (
    !/^\d*\.?\d*$/.test(amount) ||
    !value.isFinite() ||
    !value.gt(0) ||
    !Number.isFinite(Number(amount))
  )
    return 'Enter a positive amount';
  if (!value.eq(value.decimalPlaces(decimals)))
    return 'Use at most ' + decimals + ' decimal places';
  if (!new BigNumber(available).isFinite() || value.gt(available))
    return 'Insufficient balance';
  return '';
}
export function Amount({
  value,
  onChange,
  available,
  unit,
  decimals = 6,
  label = 'Amount',
  balanceLabel = 'Available',
  slider = false,
  percent = false,
  extra,
}: {
  value: string;
  onChange: (v: string) => void;
  available: BigNumber.Value;
  unit: string;
  decimals?: number;
  label?: string;
  balanceLabel?: string;
  slider?: boolean;
  percent?: boolean;
  extra?: React.ReactNode;
}) {
  const max = new BigNumber(available).decimalPlaces(
    decimals,
    BigNumber.ROUND_DOWN
  );
  const pick = (pct: number) =>
    onChange(
      max
        .times(pct)
        .div(100)
        .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
        .toFixed()
    );
  return (
    <div className="grid gap-8">
      <Row label={balanceLabel}>
        <span className="inline-flex items-center gap-6">
          {numberText(max, Math.min(8, decimals))} {unit}
          {extra}
        </span>
      </Row>
      <DecimalField
        label={label}
        unit={unit}
        value={value}
        onChange={onChange}
      />
      {slider && (
        <Slider
          label={label + ' percentage'}
          value={
            max.gt(0) ? Math.round((Number(value) / max.toNumber()) * 100) : 0
          }
          onChange={pick}
        />
      )}
      <div className="grid grid-cols-4 gap-6">
        {[25, 50, 75, 100].map((p) => (
          <button
            type="button"
            key={p}
            disabled={!max.gt(0)}
            className={cn(secondary, 'text-term-caption-1')}
            onClick={() => pick(p)}
          >
            {p === 100 && !percent ? 'Max' : p + '%'}
          </button>
        ))}
      </div>
    </div>
  );
}
