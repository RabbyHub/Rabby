import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';

export function Slippage({
  form,
  quotes,
  details,
}: {
  form: SwapForm;
  quotes: SwapQuotes;
  details: () => void;
}) {
  const { t } = useTranslation();
  const auto = t('page.swap.Auto');
  if (quotes.wrap)
    return (
      <div className="mt-28 text-term-text-foot">
        {t('page.swap.no-slippage-for-wrap')}
      </div>
    );
  return (
    <div className="mt-28 text-term-text-foot">
      <label htmlFor="swap-slippage" className="text-term-body-16 font-medium">
        {t('page.swap.slippage-tolerance')} %
      </label>
      <div className="mt-8 flex items-center gap-8">
        <input
          id="swap-slippage"
          className="mr-12 h-[52px] min-w-0 flex-1 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-16 text-term-title-1 placeholder:text-term-title-1"
          placeholder={auto}
          value={form.slippage ?? ''}
          inputMode="decimal"
          onChange={(e) => {
            const value = e.target.value;
            if (/^\d{0,2}(\.\d{0,4})?$/.test(value))
              form.setSlippage(value || undefined);
          }}
        />
        {[undefined, '0.02', '0.1', '0.5', '1'].map((value) => (
          <button
            key={value ?? 'auto'}
            onClick={() => form.setSlippage(value)}
            aria-pressed={value === form.slippage}
            className="h-32 min-w-[50px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 aria-pressed:border-term-brand-4 aria-pressed:bg-term-brand-2 aria-pressed:text-term-title-1"
          >
            {value ?? auto}
          </button>
        ))}
      </div>
      <div className="mt-8 flex items-center gap-8 text-term-caption-1">
        {auto}: {quotes.recommended}%{' '}
        <button className="text-term-brand-default" onClick={details}>
          {t('page.bridge.viewDetails')}
        </button>
      </div>
    </div>
  );
}

export function SlippageDetails({
  quotes,
  apply,
}: {
  quotes: SwapQuotes;
  apply: () => void;
}) {
  const { t } = useTranslation();
  const major = t('page.terminal.trade.major');
  const other = t('page.terminal.trade.other');
  return (
    <div className="mt-24 text-term-text-body">
      <h2 className="text-term-body-16 font-bold">
        {t('page.swap.slippage-tolerance')}
      </h2>
      <table className="my-20 w-full text-left">
        <thead>
          <tr>
            <th />
            <th>{t('page.terminal.trade.same')}</th>
            <th>{t('page.terminal.trade.different')}</th>
          </tr>
        </thead>
        <tbody>
          {[
            [major, major, '0.10'],
            [major, other, '0.50'],
            [other, other, '1.00'],
          ].map(([a, b, rate]) => (
            <tr
              key={rate}
              className="h-[52px] border-b border-solid border-term-line"
            >
              <td>
                {a} ↔ {b}
              </td>
              <td>0.05%</td>
              <td>{rate}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        className="rounded-term-element bg-term-brand-2 px-12 py-8 text-term-brand-default"
        onClick={apply}
      >
        {t('page.swap.Auto')} · {quotes.recommended}%
      </button>
    </div>
  );
}
