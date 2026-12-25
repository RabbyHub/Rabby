import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconChevronRightCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';

export function Slippage({
  value,
  auto,
  hasAmount,
  error,
  warning,
  suggested,
  fee,
  onDetails,
  onChange,
}: {
  value: string;
  auto: boolean;
  hasAmount: boolean;
  error?: 'range' | 'invalid' | 'unavailable';
  warning?: 'low' | 'high';
  suggested?: string;
  fee?: string;
  onDetails: () => void;
  onChange: (value?: string) => void;
}) {
  const { t } = useTranslation();
  const label = t('page.swap.slippage-tolerance');
  return (
    <div className="mt-28 flex flex-col gap-8">
      <label
        htmlFor="swap-slippage"
        className="text-term-body-16 font-bold text-term-text-foot"
      >
        {t('page.perpsPro.tradingPanel.slippage')} %
      </label>
      <div
        className={cn(
          'flex flex-wrap items-center gap-y-8',
          warning ? 'gap-x-8' : 'gap-x-20'
        )}
      >
        <div className="relative min-w-0 flex-1 basis-[120px]">
          <input
            id="swap-slippage"
            aria-label={label}
            inputMode="decimal"
            aria-describedby="swap-slippage-hint"
            aria-invalid={!!error}
            className={cn(
              'h-[52px] w-full rounded-term-element border border-solid bg-term-card-bg-input pl-16 text-term-body-16 font-medium text-term-title-1 outline-none placeholder:text-term-title-1',
              hasAmount && !warning ? 'pr-40' : 'pr-16',
              warning || error
                ? 'border-term-orange-default'
                : 'border-term-line-card-sm'
            )}
            placeholder={
              auto
                ? t('page.swap.Auto')
                : t('page.sendToken.GasSelector.level.custom')
            }
            value={auto ? '' : value}
            onChange={(e) => {
              if (/^\d{0,3}\.?\d{0,4}$/.test(e.target.value))
                onChange(e.target.value);
            }}
          />
          {hasAmount && !warning && (
            <RcIconChevronRightCC
              aria-hidden="true"
              className="pointer-events-none absolute right-16 top-1/2 size-20 -translate-y-1/2 rotate-90 text-term-text-foot"
            />
          )}
        </div>
        {warning && (
          <span
            aria-hidden="true"
            className="grid size-20 shrink-0 place-items-center rounded-full bg-term-orange-default text-term-body-14 font-bold text-term-bg-1"
          >
            !
          </span>
        )}
        <div className="grid w-[280px] max-w-full grid-cols-5 gap-8">
          {[undefined, '0.02', '0.1', '0.5', '1'].map((option) => (
            <button
              key={option || 'auto'}
              type="button"
              className="h-32 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small font-medium text-term-text-foot hover:border-term-brand-4 aria-pressed:border-term-brand-disable aria-pressed:bg-term-brand-2 aria-pressed:font-bold aria-pressed:text-term-text-body"
              aria-pressed={auto ? option == null : option === value}
              onClick={() => onChange(option)}
            >
              {option || t('page.swap.Auto')}
            </button>
          ))}
        </div>
      </div>
      <div
        id="swap-slippage-hint"
        className="flex flex-wrap gap-x-8 text-term-caption-1 text-term-text-foot"
      >
        {warning && !error && (
          <span className="text-term-orange-default">
            {t(
              warning === 'low'
                ? 'page.swap.low-slippage-may-cause-failed-transactions-due-to-high-volatility'
                : 'page.swap.transaction-might-be-frontrun-because-of-high-slippage-tolerance'
            )}
            {suggested && (
              <span>
                {' '}
                · {t('page.swap.Auto')}: <span>{suggested}%</span>
              </span>
            )}
          </span>
        )}
        {error ? (
          <span className="text-term-orange-default">
            {error === 'range' ? (
              <>0 &lt; {label} &lt; 100%</>
            ) : error === 'unavailable' ? (
              t('page.signTx.swap.slippageFailToLoad')
            ) : (
              t('page.terminal.trade.invalidSlippage')
            )}
          </span>
        ) : (
          !warning && (
            <span>
              {auto ? t('page.terminal.trade.autoSlippage') : label}{' '}
              <span>{value}%</span>
            </span>
          )
        )}
        <button
          type="button"
          className="text-term-brand-default hover:underline"
          onClick={onDetails}
        >
          {t('page.bridge.viewDetails')}
        </button>
        {fee && (
          <span className="ml-auto whitespace-nowrap">
            {t('page.swap.rabby-fee')} {fee}%
          </span>
        )}
      </div>
    </div>
  );
}

export function SlippageDetails({
  pay,
  receive,
  value,
  auto,
  recommended,
  onBack,
}: {
  pay?: string;
  receive?: string;
  value?: string;
  auto: boolean;
  recommended: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const title = t('page.terminal.trade.slippageSettings');
  const major = t('page.terminal.trade.major');
  const other = t('page.terminal.trade.other');
  const samePeg = t('page.terminal.trade.same');
  const differentPeg = t('page.terminal.trade.different');
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-10 text-term-caption-1 text-term-text-body"
    >
      <header className="flex items-center justify-between gap-12">
        <h2 className="m-0 text-term-title-22 font-bold text-term-title-1">
          {title}
        </h2>
        <button
          type="button"
          className="shrink-0 text-term-caption-2 text-term-brand-default hover:underline"
          onClick={onBack}
        >
          {t('global.back')}
        </button>
      </header>
      <p className="m-0">{t('page.terminal.trade.slippageExplanation')}</p>
      <div className="flex flex-wrap items-center justify-between gap-8 rounded-term-card border border-solid border-term-brand-disable bg-linear-to-br from-term-brand-2 to-term-brand-1 px-14 py-10">
        <div>
          {t(
            recommended
              ? 'page.terminal.trade.recommendedSlippage'
              : 'page.swap.slippage-tolerance'
          )}
          <strong className="mt-4 block text-term-data-28 text-term-title-1">
            {value ? `${value}%` : '—'}
          </strong>
        </div>
        <div className="flex min-w-0 flex-col items-end gap-6">
          {pay && receive && (
            <span className="max-w-full truncate">
              {pay} → {receive}
            </span>
          )}
          <span className="flex items-center gap-4 rounded-full bg-term-brand-2 px-14 py-6 text-term-caption-2 font-medium text-term-brand-default">
            {recommended && <span aria-hidden="true">✓</span>}
            {t(
              recommended
                ? 'page.terminal.trade.recommendedApplied'
                : auto
                ? 'page.swap.Auto'
                : 'page.sendToken.GasSelector.level.custom'
            )}
          </span>
        </div>
      </div>
      <div className="relative">
        <button
          type="button"
          aria-label={t('page.terminal.trade.lookupTable')}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-[36px] w-full items-center justify-between gap-8 rounded-term-card bg-term-card-bg-large px-12 py-8 hover:bg-term-card-bg-small aria-expanded:bg-term-card-bg-small"
        >
          <span className="text-term-caption-2 font-medium text-term-title-1">
            {t('page.terminal.trade.baseSlippage')}
          </span>
          <span className="flex items-center gap-6 text-term-brand-default">
            {t('page.terminal.trade.lookupTable')}
            <span
              aria-hidden="true"
              className={cn(
                'size-6 rotate-45 border-b border-r border-solid border-current',
                open && 'rotate-[225deg]'
              )}
            />
          </span>
        </button>
        {open && (
          <div className="absolute inset-x-0 top-full z-10 mt-4 overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 max-[900px]:static">
            <div className="bg-term-card-bg-medium p-10">
              <table className="w-full table-fixed border-separate border-spacing-[3px] text-center [&_th]:font-medium [&_td]:rounded-[6px] [&_td]:bg-term-card-bg-small [&_td]:py-4">
                <thead>
                  <tr>
                    <th className="w-[43%]" />
                    <th>{samePeg}</th>
                    <th>{differentPeg}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [major, major, '0.10%'],
                    [major, other, '0.50%'],
                    [other, other, '1.00%'],
                  ].map(([a, b, rate]) => (
                    <tr key={rate}>
                      <th scope="row" className="text-left">
                        {a} ↔ {b}
                      </th>
                      <td>0.05%</td>
                      <td>{rate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="m-0 mt-6">{samePeg}: USDC ↔ USDT, ETH ↔ WETH</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
