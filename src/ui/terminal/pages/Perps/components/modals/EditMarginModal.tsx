import React, { useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { useTerminalPerpsAccount } from '../../hooks/useTerminalPerpsAccount';
import { useTerminalPerpsOrders } from '../../hooks/useTerminalPerpsTrading';
import {
  calLiquidationPrice,
  calculateDistanceToLiquidation,
} from '../../utils';
import { numberText, usd } from '../common';
import { ActionPanel, card, Row, Slider, inputClass } from './controls';
import { PositionProps, PositionSummary } from './PositionSummary';
import { ThousandsNativeInput } from '../ThousandsNativeInput';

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
  const current = new BigNumber(position.marginUsed),
    size = new BigNumber(position.szi).abs(),
    mark = Number(market.markPx);
  const [value, setValue] = useState(() => current.toFixed(2));
  const target = new BigNumber(value),
    delta = target.minus(current);
  const min = minimumMargin(size.times(mark), position.leverage.value, current);
  const available = getAvailableByAsset(market.quoteAsset);
  const max = BigNumber.maximum(
    min,
    current
      .plus(available >= 0.01 ? available : 0)
      .decimalPlaces(2, BigNumber.ROUND_DOWN)
  );
  const unchanged = target.eq(current.toFixed(2));
  const long = Number(position.szi) > 0;
  const after = calLiquidationPrice(
    mark,
    target.toNumber(),
    long ? 'Long' : 'Short',
    size.toNumber(),
    size.times(mark).toNumber(),
    market.maxLeverage
  );
  const preview = (price: number) =>
    price > 0 ? (
      <span
        title={t(
          long
            ? 'page.perpsPro.editMargin.longLiquidationTips'
            : 'page.perpsPro.editMargin.shortLiquidationTips',
          {
            percent:
              (100 * calculateDistanceToLiquidation(price, mark)).toFixed(2) +
              '%',
          }
        )}
      >
        {numberText(price, market.pxDecimals)} (
        {(100 * calculateDistanceToLiquidation(price, mark)).toFixed(2)}%)
      </span>
    ) : (
      '—'
    );
  const error =
    position.leverage.type !== 'isolated'
      ? 'This position is not isolated'
      : target.lt(min)
      ? t('page.perpsDetail.PerpsOpenPositionPopup.minMargin', {
          amount: usd(min),
        })
      : target.gt(max)
      ? t('page.perpsDetail.PerpsOpenPositionPopup.maxMargin', {
          amount: usd(max),
        })
      : '';
  return (
    <ActionPanel
      error={error}
      disabled={unchanged || !target.isFinite() || !target.gt(0)}
      submit={() =>
        updateMargin({ coin: position.coin, value: delta.toNumber() })
      }
      success=""
      done={closeModal}
    >
      <PositionSummary position={position} market={market} />
      <Row label={t('page.perpsPro.editMargin.configureMargin')}>
        {usd(current)}
      </Row>
      <div className={inputClass}>
        <button
          className="text-term-brand-default"
          onClick={() => setValue(min.toFixed(2))}
        >
          Min
        </button>
        <ThousandsNativeInput
          aria-label="Amount"
          inputMode="decimal"
          className="min-w-0 flex-1 bg-transparent text-center text-term-body-16 outline-none"
          value={value}
          onChange={(e) => {
            if (/^\d*\.?\d{0,2}$/.test(e.target.value))
              setValue(e.target.value);
          }}
        />
        {market.quoteAsset}
        <button
          className="text-term-brand-default"
          onClick={() => setValue(max.toFixed(2))}
        >
          MAX
        </button>
      </div>
      <Row label={usd(min)}>{usd(max)}</Row>
      <Slider
        label="Target margin"
        step={0.01}
        min={min.toNumber()}
        max={max.toNumber()}
        value={Number(value)}
        onChange={(n) => setValue(n.toFixed(2))}
      />
      <div className={card}>
        <Row label={t('page.perpsPro.positionTpSl.estLiqPrice')}>
          {preview(Number(position.liquidationPx))}
          {!unchanged && target.gt(0) && <> → {preview(after)}</>}
        </Row>
        {!unchanged && target.gt(0) && (
          <Row label={delta.gt(0) ? 'Add Margin' : 'Reduce Margin'}>
            {usd(delta.abs())}
          </Row>
        )}
      </div>
    </ActionPanel>
  );
}
