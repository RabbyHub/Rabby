import React from 'react';
import BigNumber from 'bignumber.js';
import { Slider } from 'antd';
import { useTranslation } from 'react-i18next';
import { RcIconChevronRightCC } from '@/ui/assets/terminal';
import { getTokenSymbol } from '@/ui/utils/token';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { TokenSecurity } from './TokenSecurity';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';

export function AmountCard({
  form,
  quotes,
  side,
  open,
}: {
  form: SwapForm;
  quotes: SwapQuotes;
  side: 'pay' | 'receive';
  open: () => void;
}) {
  const { t } = useTranslation();
  const pay = side === 'pay';
  const token = form[side];
  const label = t(
    pay ? 'page.signTx.swap.payToken' : 'page.signTx.swap.receiveToken'
  );
  const amount = pay ? form.display : quotes.output;
  const usd = new BigNumber(amount).times(token?.price || 0);
  return (
    <div className="flex flex-col gap-12 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16 text-term-text-foot">
      <div className="text-term-body-16 font-medium">{label}</div>
      <div className="flex items-center gap-12">
        <button
          onClick={open}
          className="flex h-[50px] max-w-[46%] items-center gap-12 rounded-[28px] border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 text-term-title-20 font-bold text-term-title-1"
        >
          {token?.logo_url && (
            <img
              className="h-32 w-32 rounded-full"
              src={token.logo_url}
              alt=""
            />
          )}
          <span className="truncate">
            {token ? getTokenSymbol(token) : t('page.swap.select-token')}
          </span>
          <RcIconChevronRightCC className="h-16 w-16 shrink-0 rotate-90 text-term-text-foot" />
        </button>
        {token && <TokenSecurity token={token} />}
        <input
          aria-label={label}
          inputMode="decimal"
          autoComplete="off"
          maxLength={90}
          readOnly={!pay || !token}
          placeholder={pay ? '0' : '–'}
          value={amount}
          onChange={(e) => form.setAmount(e.target.value)}
          className="min-w-0 flex-1 bg-transparent text-right text-term-data-28 font-bold text-term-title-1 outline-none placeholder:text-term-text-sec"
        />
      </div>
      <div className="flex h-20 items-center gap-10 text-term-caption-2">
        <span className="truncate">
          {t('global.Balance')}{' '}
          <span className="text-term-text-body">
            {token ? formatTokenAmount(token.amount, 6) : '–'}
          </span>
        </span>
        {pay && (
          <>
            <Slider
              ariaLabelForHandle={t('global.Balance')}
              className="ml-auto w-[40%]"
              min={0}
              max={form.canMax ? 100 : 99.9}
              step={0.1}
              disabled={!Number(form.balance)}
              value={form.percent}
              onChange={form.setPercent}
              tooltip={{ open: false }}
            />
            <span className="w-48 tabular-nums">
              {+form.percent.toFixed(1)}%
            </span>
            <button
              className="text-term-brand-default disabled:opacity-40"
              disabled={!form.canMax || !Number(form.balance)}
              onClick={() => form.setPercent(100)}
            >
              {t('page.swap.max')}
            </button>
          </>
        )}
        {!pay && quotes.impact && (
          <span
            className={
              quotes.impact.lte(-5)
                ? 'text-term-orange-default'
                : 'text-term-text-body'
            }
          >
            {quotes.impact.toFixed(2)}%
          </span>
        )}
        {usd.gt(0) && (
          <span className="ml-auto truncate" title={usd.toFixed()}>
            {formatUsdValue(usd.toFixed())}
          </span>
        )}
      </div>
    </div>
  );
}
