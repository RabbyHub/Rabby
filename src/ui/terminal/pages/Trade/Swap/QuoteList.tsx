import React from 'react';
import { usePrevious } from 'ahooks';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { DEX_WITH_WRAP } from '@/constant';
import { ReactComponent as GasIcon } from 'ui/assets/swap/gas-cc.svg';
import { ReactComponent as RefreshIcon } from 'ui/assets/swap/quote-refresh-cc.svg';
import { formatUsdValue } from '@/ui/utils/number';
import { getTokenSymbol } from '@/ui/utils/token';
import { formatSwapAmount, outputAmount } from './quotes';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import { Skeleton } from './Skeleton';

export function QuoteList({
  form,
  quotes,
  choose,
  sources,
}: {
  form: SwapForm;
  quotes: SwapQuotes;
  choose: () => void;
  sources: string[];
}) {
  const { t } = useTranslation();
  const { receive } = form;
  const price = receive?.price || 0;
  const current = quotes.routes.map((quote) => {
    const output = receive ? outputAmount(quote, receive) : '';
    const gas = new BigNumber(quote.preExecResult?.gasUsdValue || 0);
    const gasUsd = gas.isFinite() && gas.gt(0) ? gas : undefined;
    const netUsd =
      gasUsd && price > 0
        ? new BigNumber(output).times(price).minus(gasUsd)
        : undefined;
    const error = !quote.preExecResult
      ? 'page.swap.fail-to-simulate-transaction'
      : !quote.preExecResult.isSdkPass
      ? 'page.swap.security-verification-failed'
      : undefined;
    return {
      name: quote.name,
      output,
      gasUsd,
      netUsd: netUsd?.isFinite() ? netUsd : undefined,
      error,
    };
  });
  // The parent keys this list by quote inputs. Keep only display values, never a signing request.
  const previous = usePrevious(quotes.loading ? undefined : current);
  const rows = new Map(
    (quotes.loading ? previous : [])?.map((row) => [row.name, row])
  );
  for (const row of current) rows.set(row.name, row);
  const offers = Array.from(rows.values()).filter((row) => !row.error);
  const failed = current.filter((row) => row.error);
  const best = quotes.loading ? undefined : current.find((row) => !row.error);
  const refreshing = quotes.loading || quotes.checking;
  const empty = !refreshing && !offers.length;
  const placeholders = quotes.loading
    ? (quotes.wrap ? 1 : sources.length) - rows.size
    : 0;
  if (!receive) return null;
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-20 gap-y-8">
        <h2 className="m-0 mr-auto text-term-body-16 font-bold text-term-text-body">
          {t('page.terminal.trade.compare')}
        </h2>
        {!quotes.wrap && (
          <button
            type="button"
            onClick={choose}
            className="text-term-brand-default hover:underline"
          >
            {t('page.terminal.trade.choose')}
          </button>
        )}
        <button
          type="button"
          aria-label={t('global.refresh')}
          disabled={refreshing || !!quotes.frozen}
          onClick={quotes.refresh}
          className="grid size-24 place-items-center text-term-brand-default disabled:opacity-60"
        >
          <RefreshIcon
            className={refreshing ? 'size-16 animate-spin' : 'size-16'}
          />
        </button>
      </header>
      <p className="mb-20 mt-8 text-term-caption-1 text-term-text-foot">
        {t('page.terminal.trade.bestHint')}
      </p>
      <div
        className="flex max-h-[520px] flex-col gap-14 overflow-y-auto overscroll-contain"
        aria-busy={refreshing}
      >
        {offers.map((row) => {
          const { name, output, gasUsd, netUsd } = row;
          const waiting = !current.includes(row);
          const dex = DEX_WITH_WRAP[name as keyof typeof DEX_WITH_WRAP];
          const diff =
            !waiting && best?.netUsd && netUsd && !best.netUsd.isZero()
              ? netUsd.minus(best.netUsd).div(best.netUsd.abs()).times(100)
              : undefined;
          return (
            <button
              type="button"
              key={name}
              disabled={waiting || !!quotes.frozen}
              aria-busy={waiting}
              aria-pressed={quotes.selected?.name === name}
              onClick={() => quotes.select(name)}
              className="flex shrink-0 flex-col gap-12 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 py-[15px] text-left hover:bg-term-card-bg-small focus-visible:-outline-offset-2 aria-pressed:border-term-brand-disable aria-pressed:bg-term-brand-1"
            >
              <span className="flex w-full items-baseline justify-between gap-8">
                <span
                  className="min-w-0 truncate text-term-title-24 font-medium text-term-title-1"
                  title={`${output} ${getTokenSymbol(receive)}`}
                >
                  {formatSwapAmount(output)} {getTokenSymbol(receive)}
                </span>
                {row === best && netUsd ? (
                  <span className="text-term-caption-1 font-bold text-term-green-default">
                    {t('page.swap.best')}
                  </span>
                ) : (
                  diff && (
                    <span className="text-term-caption-1 text-term-red-default">
                      {diff.toFixed(2)}%
                    </span>
                  )
                )}
              </span>
              <span className="flex w-full flex-wrap items-center justify-between gap-4 text-term-caption-2 text-term-text-body">
                <span>
                  {netUsd
                    ? t('page.terminal.trade.net', {
                        usd: formatUsdValue(netUsd.toFixed()),
                      })
                    : '—'}
                </span>
                <span className="flex items-center gap-4">
                  <GasIcon className="size-14" />
                  {gasUsd ? formatSwapAmount(gasUsd, '$') : '—'}{' '}
                  {t('page.bridge.via-bridge', {
                    bridge: dex?.name || name,
                  })}
                </span>
              </span>
            </button>
          );
        })}
        {Array.from({ length: placeholders }, (_, i) => (
          <Skeleton key={i} className="h-[88px] w-full" />
        ))}
        {empty && (
          <p role="status" className="py-24 text-center text-term-text-body">
            {t('page.swap.No-available-quote')}
          </p>
        )}
        {!!failed.length && (
          <details
            open={empty}
            className="text-term-caption-2 text-term-text-foot"
          >
            <summary className="cursor-pointer hover:text-term-text-body">
              {t('page.swap.hidden-no-quote-rates', { count: failed.length })}
            </summary>
            {failed.map(({ name, error, output }) => (
              <div
                key={name}
                className="flex flex-wrap justify-between gap-8 py-4"
              >
                {DEX_WITH_WRAP[name as keyof typeof DEX_WITH_WRAP]?.name ||
                  name}{' '}
                · {formatSwapAmount(output)} {getTokenSymbol(receive)}
                <span className="text-term-orange-default">{t(error!)}</span>
              </div>
            ))}
          </details>
        )}
        {form.insufficient && (
          <p className="m-0 text-term-caption-1 text-term-text-foot">
            {t('page.swap.InSufficientTip')}
          </p>
        )}
      </div>
    </>
  );
}
