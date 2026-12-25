import React from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { DEX_WITH_WRAP } from '@/constant';
import { formatTokenAmount } from '@/ui/utils/number';
import { getTokenSymbol } from '@/ui/utils/token';
import { outputAmount } from './quotes';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import { Skeleton } from './Skeleton';

export function QuoteList({
  form,
  quotes,
  choose,
  allOff,
}: {
  form: SwapForm;
  quotes: SwapQuotes;
  choose: () => void;
  allOff: boolean;
}) {
  const { t } = useTranslation();
  const { receive } = form;
  if (!receive) return null;
  const best = quotes.routes.find((q) => q.preExecResult?.isSdkPass);
  const bestAmount = best && new BigNumber(outputAmount(best, receive));
  return (
    <>
      <div className="my-20 flex gap-16 text-term-brand-default">
        {!quotes.wrap && (
          <button onClick={choose}>{t('page.terminal.trade.choose')}</button>
        )}
        <button
          className="ml-auto disabled:opacity-40"
          disabled={quotes.loading || !!quotes.frozen}
          onClick={quotes.refresh}
        >
          {t('global.refresh')}
        </button>
      </div>
      {allOff && !quotes.wrap ? (
        <button onClick={choose}>{t('page.swap.enable-exchanges')}</button>
      ) : !quotes.loading && !quotes.routes.length ? (
        t('page.swap.No-available-quote')
      ) : null}
      <div className="grid gap-12">
        {quotes.routes.map((q) => {
          const source = DEX_WITH_WRAP[q.name as keyof typeof DEX_WITH_WRAP];
          const amount = outputAmount(q, receive);
          const diff = bestAmount?.gt(0)
            ? new BigNumber(amount).minus(bestAmount).times(100).div(bestAmount)
            : null;
          return (
            <button
              key={q.name}
              disabled={!q.preExecResult?.isSdkPass || !!quotes.frozen}
              onClick={() => quotes.select(q.name)}
              aria-pressed={quotes.selected === q}
              className="flex items-center gap-12 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-large p-12 text-left enabled:hover:bg-term-card-bg-small aria-pressed:border-term-brand-default aria-pressed:bg-term-brand-1"
            >
              <img
                className="h-32 w-32 rounded-full"
                src={source?.logo}
                alt=""
              />
              <span className="grid gap-4">
                {source?.name || q.name}
                <span className="text-term-caption-1 text-term-text-foot">
                  {q.preExecResult?.isSdkPass
                    ? t('page.terminal.trade.verified')
                    : t('page.swap.security-verification-failed')}
                </span>
              </span>
              {q === best ? (
                <span className="text-term-green-default">
                  {t('page.swap.best')}
                </span>
              ) : (
                diff && (
                  <span className="text-term-text-foot">
                    {diff.toFixed(2)}%
                  </span>
                )
              )}
              <span className="ml-auto grid gap-4 text-right" title={amount}>
                {formatTokenAmount(amount, 8)} {getTokenSymbol(receive)}
                {!form.insufficient && q.preExecResult && (
                  <span className="text-term-caption-1 text-term-text-foot">
                    {t('global.gas')} {q.preExecResult.gasUsd}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {quotes.loading && <Skeleton rows={quotes.routes.length ? 1 : 4} />}
      {form.insufficient && (
        <p className="mt-12 text-term-text-foot">
          {t('page.swap.InSufficientTip')}
        </p>
      )}
    </>
  );
}
