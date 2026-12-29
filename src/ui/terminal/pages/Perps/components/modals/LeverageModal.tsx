import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconInfoCC } from '@/ui/assets/info-cc.svg';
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
import { TerminalPerpsSlider } from '../TerminalPerpsSlider';
import { ReadOnly, Spinner, useAction, Warning } from './controls';

export function LeverageModal(target: MarketTarget) {
  const {
    market,
    leverage,
    effectiveMarginMode,
  } = useTerminalPerpsTradingState(target.coin);
  if (!market) {
    return (
      <div className="p-20 text-term-body-14 text-term-text-body">
        Waiting for market data
      </div>
    );
  }
  const resolvedLeverage = target.currentLeverage ?? leverage;
  const resolvedMode = target.marginMode ?? effectiveMarginMode;
  const resolvedMarket =
    target.maxLeverage && target.maxLeverage !== market.maxLeverage
      ? { ...market, maxLeverage: target.maxLeverage }
      : market;
  return (
    <LeverageEditor
      key={resolvedMarket.name + resolvedLeverage}
      market={resolvedMarket}
      leverage={resolvedLeverage}
      effectiveMarginMode={resolvedMode}
    />
  );
}

function LeverageEditor({
  market,
  leverage,
  effectiveMarginMode,
}: Pick<
  ReturnType<typeof useTerminalPerpsTradingState>,
  'market' | 'leverage' | 'effectiveMarginMode'
>) {
  const { t } = useTranslation();
  const { closeModal } = usePerpsNav();
  const { updateMarginModeLeverage } = useTerminalPerpsOrders();
  const { busy, error: failure, run } = useAction();
  const isLogin = store((s) => s.isLogin);
  const [value, setValue] = useState(String(leverage));

  if (!market) return null;

  const max = market.maxLeverage;
  const hasValue = value.trim() !== '';
  const parsed = hasValue ? Number(value) : NaN;
  const error =
    !hasValue || Number.isNaN(parsed) || parsed < 1
      ? t('page.perps.leverageRangeMinError', { min: 1 })
      : parsed > max
      ? t('page.perps.leverageRangeMaxError', { max })
      : '';
  const sliderValue =
    Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, max) : 1;

  return (
    <div className="flex w-full min-w-0 flex-col bg-term-bg-1 font-term text-term-title-1">
      <div className="flex items-center justify-between px-20 pt-16 pb-16">
        <h3 className="m-0 text-term-body-16 font-medium text-term-title-1">
          {t('page.perpsPro.leverage.title')}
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

        <div className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 py-16">
          <div className="text-term-body-16 font-medium text-term-title-1">
            {t('page.perps.leverage')}
          </div>

          <div className="mt-4 mb-8 flex items-center justify-between gap-8">
            <div className="flex shrink-0 items-end gap-6">
              <span className="pb-2 text-term-caption-2 text-term-text-foot">
                {t('page.perpsDetail.PerpsEditMarginPopup.upTo')}
              </span>
              <span className="text-term-title-20 font-medium text-term-text-body">
                {max}x
              </span>
            </div>

            <div className="flex min-w-0 flex-1 items-center">
              <input
                data-initial-focus
                size={1}
                disabled={busy}
                aria-label="Leverage"
                inputMode="numeric"
                placeholder="0"
                className={cn(
                  'w-full min-w-0 flex-1 border-0 bg-transparent p-0 text-right text-[32px] leading-[38px] font-bold outline-none placeholder:text-term-text-foot disabled:opacity-60',
                  error ? 'text-term-red-default' : 'text-term-text-body'
                )}
                value={value}
                onChange={(e) => {
                  if (/^\d*$/.test(e.target.value)) setValue(e.target.value);
                }}
              />
              <span
                className={cn(
                  'text-[32px] leading-[38px] font-bold',
                  !hasValue
                    ? 'text-term-text-foot'
                    : error
                    ? 'text-term-red-default'
                    : 'text-term-text-body'
                )}
              >
                x
              </span>
            </div>
          </div>

          <TerminalPerpsSlider
            disabled={busy}
            min={1}
            max={max}
            step={1}
            value={sliderValue}
            onChange={(v) => setValue(String(v))}
          />

          {error && (
            <div
              role="alert"
              className="mt-14 flex items-center gap-6 rounded-term-element bg-term-orange-bg-1 px-12 py-8 text-term-caption-1 text-term-orange-default"
            >
              <RcIconInfoCC
                viewBox="0 0 14 14"
                className="h-14 w-14 shrink-0"
              />
              <span className="min-w-0 flex-1">{error}</span>
            </div>
          )}
        </div>

        {failure && <Warning>{failure}</Warning>}
      </div>

      <div className="px-20 pb-16">
        <button
          type="button"
          disabled={busy || !isLogin || !!error}
          onClick={() =>
            run(
              () =>
                updateMarginModeLeverage({
                  coin: market.name,
                  isCross: effectiveMarginMode === 'cross',
                  leverage: Math.round(parsed),
                }),
              t('page.perps.toast.leverageChanged', {
                leverage: Math.round(parsed),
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
