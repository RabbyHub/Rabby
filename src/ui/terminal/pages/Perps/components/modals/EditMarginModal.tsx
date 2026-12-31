import React, { useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconInfoCC } from '@/ui/assets/info-cc.svg';
import { ReactComponent as RcIconManageMarginAlarmCC } from '@/ui/assets/perps/icon-alarm-manage-margin-cc.svg';
import { cn } from '@/ui/utils/cn';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { useTerminalPerpsAccount } from '../../hooks/useTerminalPerpsAccount';
import { useTerminalPerpsOrders } from '../../hooks/useTerminalPerpsTrading';
import { useTerminalPerpsStore as store } from '../../store';
import {
  calLiquidationPrice,
  calculateDistanceToLiquidation,
  formatPerpsPct,
} from '../../utils';
import { numberText, Pair, usd } from '../common';
import { TerminalPerpsSlider } from '../TerminalPerpsSlider';
import { ThousandsNativeInput } from '../ThousandsNativeInput';
import { ReadOnly, Spinner, useAction, Warning } from './controls';
import type { PositionProps } from './PositionSummary';

export function minimumMargin(
  notional: BigNumber,
  leverage: number,
  current: BigNumber
) {
  return BigNumber.minimum(
    BigNumber.maximum(notional.div(leverage), notional.times('0.1')).plus(
      '0.1'
    ),
    current
  ).decimalPlaces(2, BigNumber.ROUND_CEIL);
}

export function EditMarginModal({ position, market }: PositionProps) {
  const { t } = useTranslation();
  const { closeModal } = usePerpsNav();
  const { updateMargin } = useTerminalPerpsOrders();
  const { getAvailableByAsset } = useTerminalPerpsAccount();
  const { busy, error: failure, run } = useAction();
  const isLogin = store((s) => s.isLogin);

  const current = new BigNumber(position.marginUsed);
  const size = new BigNumber(position.szi).abs();
  const mark = Number(market.markPx);
  const [value, setValue] = useState(() => current.toFixed(2));

  const trimmed = value.trim();
  const target = new BigNumber(trimmed || '0');
  const delta = target.minus(current);
  const min = minimumMargin(size.times(mark), position.leverage.value, current);
  const available = getAvailableByAsset(market.quoteAsset);
  const max = BigNumber.maximum(
    min,
    current
      .plus(available >= 0.01 ? available : 0)
      .decimalPlaces(2, BigNumber.ROUND_DOWN)
  );
  const hasInput = trimmed !== '' && target.isFinite() && target.gt(0);
  const unchanged = hasInput && target.toFixed(2) === current.toFixed(2);
  const long = Number(position.szi) > 0;
  const currentLiq = Number(position.liquidationPx);
  const after = hasInput
    ? calLiquidationPrice(
        mark,
        target.toNumber(),
        long ? 'Long' : 'Short',
        size.toNumber(),
        size.times(mark).toNumber(),
        market.maxLeverage
      )
    : 0;
  const showEstimated = hasInput && !unchanged && after > 0;

  const currentDistPct =
    currentLiq > 0 && mark > 0
      ? formatPerpsPct(calculateDistanceToLiquidation(currentLiq, mark))
      : '—';
  const afterDistPct =
    showEstimated && mark > 0
      ? formatPerpsPct(calculateDistanceToLiquidation(after, mark))
      : '';

  const error =
    position.leverage.type !== 'isolated'
      ? 'This position is not isolated'
      : !trimmed || target.eq(0)
      ? ''
      : !target.isFinite()
      ? t('page.perpsDetail.PerpsOpenPositionPopup.invalidNumber')
      : target.lt(min)
      ? t('page.perpsDetail.PerpsOpenPositionPopup.minMargin', {
          amount: usd(min),
        })
      : target.gt(max)
      ? t('page.perpsDetail.PerpsOpenPositionPopup.maxMargin', {
          amount: usd(max),
        })
      : '';

  const sliderValue = hasInput
    ? Math.min(Math.max(target.toNumber(), min.toNumber()), max.toNumber())
    : min.toNumber();

  return (
    <div className="flex min-h-[540px] w-full min-w-0 flex-col bg-term-bg-1 font-term text-term-title-1">
      <div className="grid h-[56px] shrink-0 grid-cols-[20px_1fr_20px] items-center gap-16 px-20">
        <span />
        <h3 className="m-0 truncate text-center text-term-title-20 font-medium text-term-title-1">
          {t('page.perpsPro.editMargin.title')}
        </h3>
        <button
          type="button"
          aria-label={t('global.closeButton')}
          disabled={busy}
          onClick={closeModal}
          className="flex h-20 w-20 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-term-text-body hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RcIconCloseCC viewBox="0 0 20 20" className="h-20 w-20 shrink-0" />
        </button>
      </div>

      <div className="flex flex-1 flex-col overflow-y-auto px-20 pb-24">
        {!isLogin && (
          <div className="mb-12">
            <ReadOnly />
          </div>
        )}

        <section className="flex items-center justify-between pt-10">
          <div className="flex flex-col gap-[3px]">
            <div className="text-term-body-16 font-medium text-term-title-1">
              <Pair coin={position.coin} market={market} />
            </div>
            <div
              className={cn(
                'flex h-16 w-max items-center rounded-[3px] px-4 text-term-tag-label font-medium',
                long
                  ? 'bg-term-green-bg-2 text-term-green-default'
                  : 'bg-term-red-bg-2 text-term-red-default'
              )}
            >
              {long ? 'long' : 'short'} {position.leverage.value}x
            </div>
          </div>

          <div className="flex flex-col items-end gap-[3px] text-term-caption-1 font-medium">
            <span className="leading-[20px] text-term-text-sec">
              {t('page.perpsPro.editMargin.currentPrice')}
            </span>
            <span className="text-term-title-1">
              {numberText(mark, market.pxDecimals)}
            </span>
          </div>
        </section>

        <div className="my-24 h-0 border-t border-solid border-term-line" />

        <section>
          <div className="mb-12 text-term-body-14 font-bold text-term-title-1">
            {t('page.perpsPro.editMargin.configureMargin')}
          </div>

          <div className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 pt-20 pb-16">
            <div className="flex items-center justify-between gap-8">
              <button
                type="button"
                disabled={busy}
                className="flex h-[26px] shrink-0 cursor-pointer items-center rounded-term-element border-0 bg-term-brand-1 px-8 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-2 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => setValue(min.toFixed(2))}
              >
                Min
              </button>
              <ThousandsNativeInput
                data-initial-focus
                size={1}
                disabled={busy}
                aria-label="Amount"
                inputMode="decimal"
                placeholder={`$${current.toFixed(2)}`}
                className={cn(
                  'w-full min-w-0 flex-1 border-0 bg-transparent px-4 text-center text-term-data-36 font-bold outline-none placeholder:text-term-text-foot disabled:opacity-60',
                  error ? 'text-term-red-default' : 'text-term-title-1'
                )}
                value={value ? `$${value}` : ''}
                onChange={(e) => {
                  const next = e.target.value.startsWith('$')
                    ? e.target.value.slice(1)
                    : e.target.value;
                  if (/^\d*\.?\d*$/.test(next) || next === '') setValue(next);
                }}
              />
              <button
                type="button"
                disabled={busy}
                className="flex h-[26px] shrink-0 cursor-pointer items-center rounded-term-element border-0 bg-term-brand-1 px-8 text-term-body-14 font-bold text-term-brand-default hover:bg-term-brand-2 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => setValue(max.toFixed(2))}
              >
                MAX
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between px-8 text-term-caption-1 font-medium text-term-text-sec">
              <span>{usd(min)}</span>
              <span>{usd(max)}</span>
            </div>

            <div className="mt-8">
              <TerminalPerpsSlider
                disabled={busy || max.lte(min)}
                min={min.toNumber()}
                max={max.toNumber()}
                step={0.01}
                value={sliderValue}
                onChange={(n) => setValue(n.toFixed(2))}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="mt-12 flex items-center gap-4 rounded-term-element bg-term-orange-bg-1 px-12 py-8 text-term-caption-1 text-term-orange-default"
              >
                <RcIconInfoCC
                  viewBox="0 0 14 14"
                  className="h-16 w-16 shrink-0"
                />
                <span className="truncate">{error}</span>
              </div>
            )}
          </div>
        </section>

        <section className="mt-12 flex flex-col gap-12">
          <div className="flex items-center justify-between">
            <span className="text-term-caption-2 text-term-text-foot">
              {t('page.perpsDetail.PerpsEditMarginPopup.liqPrice')}
            </span>
            <span className="text-term-caption-2 text-term-text-body">
              {currentLiq > 0
                ? `$${numberText(currentLiq, market.pxDecimals)}`
                : '—'}
              {showEstimated && ` → $${numberText(after, market.pxDecimals)}`}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-term-caption-2 text-term-text-foot">
              {t('page.perpsDetail.PerpsEditMarginPopup.liqDistance')}
            </span>
            <div className="flex items-center gap-6">
              <RcIconManageMarginAlarmCC
                viewBox="0 0 16 16"
                className="h-14 w-14 shrink-0 text-term-text-foot"
              />
              <span className="text-term-caption-2 text-term-text-body">
                {currentDistPct}
                {afterDistPct ? ` → ${afterDistPct}` : ''}
              </span>
            </div>
          </div>
        </section>

        {failure && (
          <div className="mt-12">
            <Warning>{failure}</Warning>
          </div>
        )}
      </div>

      <div className="border-t border-solid border-term-line px-20 py-16">
        <button
          type="button"
          disabled={busy || !isLogin || !!error || unchanged || !hasInput}
          onClick={() =>
            run(
              () =>
                updateMargin({ coin: position.coin, value: delta.toNumber() }),
              '',
              closeModal
            )
          }
          className="flex h-[48px] w-full cursor-pointer items-center justify-center gap-8 rounded-term-element bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:bg-term-brand-4 disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40"
        >
          {busy ? (
            <>
              <Spinner />
              Submitting...
            </>
          ) : (
            t('global.confirm', { defaultValue: 'Confirm' })
          )}
        </button>
      </div>
    </div>
  );
}
