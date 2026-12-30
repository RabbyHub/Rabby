import React from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { ReactComponent as ArrowDown } from 'ui/assets/swap/arrow-down-cc.svg';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { getTokenSymbol } from '@/ui/utils/token';
import { formatUsdValue } from '@/ui/utils/number';
import { TokenSecurity } from './TokenSecurity';
import { Skeleton } from './Skeleton';
import { formatSwapAmount } from './quotes';

function BalanceSlider({
  label,
  percent,
  disabled,
  onChange,
}: {
  label: string;
  percent: number;
  disabled: boolean;
  onChange: (percent: number) => void;
}) {
  return (
    <div className="mx-8 mt-24">
      <div
        className="relative flex h-16 items-center"
        style={{ '--percent': `${percent}%` } as React.CSSProperties}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-full left-(--percent) mb-4 -translate-x-1/2 whitespace-nowrap rounded-[4px] bg-term-card-bg-small px-4 text-term-tag-label font-medium tabular-nums text-term-text-body"
        >
          {percent}%
        </span>
        <div className="absolute inset-x-0 h-[3px] rounded-full bg-term-brand-2">
          <div className="h-full w-(--percent) rounded-full bg-term-brand-default" />
        </div>
        <div className="absolute -inset-x-[3px] flex justify-between">
          {[0, 25, 50, 75, 100].map((tick) => (
            <span
              key={tick}
              className="h-[7px] w-[7px] rounded-full bg-term-brand-default opacity-60"
            />
          ))}
        </div>
        <span className="absolute left-(--percent) h-16 w-16 -translate-x-1/2 rounded-full border-2 border-solid border-term-text-body bg-term-brand-default ring-2 ring-term-brand-1" />
        <input
          type="range"
          min={0}
          max={100}
          step={0.1}
          value={percent}
          aria-label={`${label} (%)`}
          aria-valuetext={`${percent}%`}
          disabled={disabled}
          className="absolute -inset-x-8 h-28 w-[calc(100%+16px)] cursor-pointer opacity-0 outline-none disabled:cursor-not-allowed"
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
      </div>
    </div>
  );
}

export function AmountCard({
  token,
  value,
  loading,
  compareUsd,
  balance,
  percent = 0,
  canMax,
  onChange,
  onPercent,
  onPick,
}: {
  token?: TokenItem;
  value?: string;
  loading?: boolean;
  compareUsd?: BigNumber;
  balance?: BigNumber;
  percent?: number;
  canMax?: boolean;
  onChange?: (value: string) => void;
  onPercent?: (percent: number) => void;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const label = t(
    onChange ? 'page.signTx.swap.payToken' : 'page.signTx.swap.receiveToken'
  );
  const spendable =
    !!token?.raw_amount_hex_str && !!balance?.isFinite() && balance.gt(0);
  // An unknown gas price leaves the native token short of a full Max.
  const maxPercent = canMax === false ? 99.9 : 100;
  const amount = new BigNumber(value || 0);
  const usdValue =
    token && token.price > 0 && amount.gt(0)
      ? amount.times(token.price)
      : undefined;
  const usd = usdValue ? formatUsdValue(usdValue.toFixed()) : '';
  const diff =
    usdValue && compareUsd?.gt(0)
      ? usdValue.minus(compareUsd).div(compareUsd).times(100)
      : undefined;
  return (
    <section
      className={`min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 pt-16 ${
        onChange ? 'pb-20' : 'pb-16'
      }`}
    >
      <div className="flex items-center justify-between text-term-body-16 font-bold text-term-text-foot">
        {label}
        {onChange && value && (
          <button
            type="button"
            aria-label={t('global.Clear')}
            onClick={() => onChange('')}
            className="hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-16 w-16" />
          </button>
        )}
      </div>
      <div className="mt-12 flex items-center gap-8">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onPick}
          className="flex h-40 max-w-[50%] shrink-0 items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-10 text-term-subtitle-18 font-medium text-term-title-1 hover:border-term-brand-4"
        >
          {token?.logo_url && (
            <img
              src={token.logo_url}
              alt=""
              className="size-24 shrink-0 rounded-full"
            />
          )}
          <span className="truncate">
            {getTokenSymbol(token) || t('page.swap.select-token')}
          </span>
          <ArrowDown className="size-16 shrink-0 text-term-text-foot" />
        </button>
        {token && <TokenSecurity token={token} />}
        {onChange ? (
          <input
            value={value}
            disabled={!token}
            onChange={({ target }) => onChange(target.value)}
            maxLength={90}
            aria-label={label}
            placeholder="0"
            inputMode="decimal"
            autoComplete="off"
            title={usd}
            className="min-w-0 flex-1 rounded-none bg-transparent text-right text-term-data-36 font-medium leading-40 text-term-title-1 outline-none placeholder:text-term-title-1"
          />
        ) : (
          <output
            aria-label={label}
            title={value}
            aria-busy={loading}
            className={`min-w-0 flex-1 truncate text-right text-term-data-36 font-medium leading-40 ${
              value ? 'text-term-title-1' : 'text-term-text-sec'
            }`}
          >
            {loading ? (
              <Skeleton className="h-24 w-[132px] max-w-full" />
            ) : value ? (
              formatSwapAmount(value)
            ) : (
              '-'
            )}
          </output>
        )}
      </div>
      <div className="mt-12 flex flex-wrap items-center gap-x-12 gap-y-8">
        <span
          className="min-w-0 truncate text-term-text-foot"
          title={balance?.toFixed()}
        >
          {t('global.Balance')}{' '}
          <span className="ml-4 text-term-text-body">
            {balance?.isFinite() ? formatSwapAmount(balance) : '—'}
          </span>
        </span>
        {onChange && (
          <button
            type="button"
            disabled={!spendable || canMax === false}
            onClick={() => onPercent?.(100)}
            className="font-medium lowercase text-term-brand-default first-letter:uppercase enabled:hover:underline disabled:opacity-50"
          >
            {t('page.swap.max')}
          </button>
        )}
        {usd && (
          <span className="ml-auto text-term-text-foot">
            {usd.startsWith('<') ? usd : `~${usd}`}{' '}
            {diff && (
              <span
                className={
                  diff.lt(0)
                    ? 'text-term-red-default'
                    : 'text-term-green-default'
                }
              >
                ({diff.toFixed(2)}%)
              </span>
            )}
          </span>
        )}
      </div>
      {onChange && (
        <BalanceSlider
          label={label}
          percent={percent}
          disabled={!spendable}
          onChange={(pct) => onPercent?.(Math.min(pct, maxPercent))}
        />
      )}
    </section>
  );
}
