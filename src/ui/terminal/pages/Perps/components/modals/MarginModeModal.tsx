import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { cn } from '@/ui/utils/cn';
import {
  MarketTarget,
  usePerpsNav,
} from '../../hooks/useTerminalPerpsModalNav';
import {
  useTerminalPerpsOrders,
  useTerminalPerpsTradingState,
} from '../../hooks/useTerminalPerpsTrading';
import { useTerminalPerpsStore as store } from '../../store';
import { baseName } from '../common';
import { ReadOnly, Spinner, useAction, Warning } from './controls';

export function MarginModeModal(target: MarketTarget) {
  const data = useTerminalPerpsTradingState(target.coin);
  return (
    <ModeEditor key={data.market?.name + data.effectiveMarginMode} {...data} />
  );
}

function ModeEditor({
  leverage,
  effectiveMarginMode,
  market,
  position,
}: ReturnType<typeof useTerminalPerpsTradingState>) {
  const { t } = useTranslation();
  const { closeModal } = usePerpsNav();
  const { updateMarginModeLeverage } = useTerminalPerpsOrders();
  const { busy, error: failure, run } = useAction();
  const isLogin = store((s) => s.isLogin);
  const [mode, setMode] = useState(effectiveMarginMode);

  if (!market) {
    return (
      <div className="p-20 text-term-body-14 text-term-text-body">
        Waiting for market data
      </div>
    );
  }

  const locked = Number(position?.szi || 0) !== 0 || !!market.onlyIsolated;
  const lockedError = locked
    ? t(
        market.onlyIsolated
          ? 'page.perpsPro.marginMode.onlyIsolatedSupported'
          : 'page.perpsPro.marginMode.cannotChange'
      )
    : '';

  return (
    <div className="flex w-full min-w-0 flex-col bg-term-bg-1 font-term text-term-title-1">
      <div className="flex items-center justify-between px-20 pt-16 pb-16">
        <h3 className="m-0 text-term-body-16 font-medium text-term-title-1">
          {baseName(market.name, market)}{' '}
          {t('page.perpsPro.marginMode.title') || 'Margin Mode'}
        </h3>
        <button
          type="button"
          aria-label={t('global.closeButton')}
          disabled={busy}
          onClick={closeModal}
          className="flex h-20 w-20 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-term-text-body hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RcIconCloseCC viewBox="0 0 20 20" className="h-18 w-18 shrink-0" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-12 px-20 pb-24">
        {!isLogin && <ReadOnly />}

        {(['cross', 'isolated'] as const).map((item) => {
          const selected = mode === item;
          return (
            <button
              key={item}
              type="button"
              disabled={busy || locked}
              aria-pressed={selected}
              onClick={() => setMode(item)}
              className={cn(
                'flex w-full cursor-pointer items-start gap-8 rounded-term-element border border-solid bg-term-card-bg-large p-12 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                selected
                  ? 'border-term-brand-default'
                  : 'border-term-line-card-lg hover:border-term-brand-4'
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'mt-1 flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-solid transition-colors',
                  selected
                    ? 'border-term-brand-default bg-term-brand-default text-term-title-1'
                    : 'border-term-text-foot bg-transparent'
                )}
              >
                {selected && (
                  <svg
                    viewBox="0 0 12 12"
                    className="h-10 w-10"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2.5 6.2 5 8.7 9.5 3.5" />
                  </svg>
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="mb-4 text-term-body-14 font-medium text-term-title-1">
                  {t('page.perpsPro.marginMode.' + item) ||
                    (item === 'cross' ? 'Cross' : 'Isolated')}
                </div>
                <p className="m-0 text-term-caption-1 leading-[18px] text-term-text-body">
                  {t('page.perpsPro.marginMode.' + item + 'Description')}
                </p>
              </div>
            </button>
          );
        })}

        {(lockedError || failure) && (
          <Warning>{lockedError || failure}</Warning>
        )}
      </div>

      <div className="px-20 pb-16">
        <button
          type="button"
          disabled={busy || !isLogin || locked || mode === effectiveMarginMode}
          onClick={() =>
            run(
              () =>
                updateMarginModeLeverage({
                  coin: market.name,
                  isCross: mode === 'cross',
                  leverage,
                }),
              t('page.perps.toast.marginModeUpdated', {
                mode: mode === 'cross' ? 'Cross' : 'Isolated',
              }),
              closeModal
            )
          }
          className="flex h-[44px] w-full cursor-pointer items-center justify-center gap-8 rounded-term-element bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4 disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40"
        >
          {busy ? (
            <>
              <Spinner />
              Submitting...
            </>
          ) : (
            t('page.perpsPro.marginMode.confirm', { defaultValue: 'Confirm' })
          )}
        </button>
      </div>
    </div>
  );
}
