import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  usePerpsNav,
  MarketTarget,
} from '../../hooks/useTerminalPerpsModalNav';
import {
  useTerminalPerpsOrders,
  useTerminalPerpsTradingState,
} from '../../hooks/useTerminalPerpsTrading';
import { Pair, usd } from '../common';
import { ActionPanel, card, Row, Slider, inputClass } from './controls';
export function LeverageModal(target: MarketTarget) {
  const {
    market,
    leverage,
    effectiveMarginMode,
  } = useTerminalPerpsTradingState(target.coin);
  if (!market) return <>Waiting for market data</>;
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
  const [value, setValue] = useState(String(leverage));
  if (!market) return <>Waiting for market data</>;
  const max = market.maxLeverage;
  const n = Number(value);
  const error = !(n >= 1)
    ? t('page.perps.leverageRangeMinError', { min: 1 })
    : n > max
    ? t('page.perps.leverageRangeMaxError', { max })
    : '';
  return (
    <ActionPanel
      error={error}
      submit={() =>
        updateMarginModeLeverage({
          coin: market.name,
          isCross: effectiveMarginMode === 'cross',
          leverage: n,
        })
      }
      success={t('page.perps.toast.leverageChanged', {
        leverage: n,
      })}
      done={closeModal}
    >
      <Row label={<Pair coin={market.name} market={market} />}>
        {effectiveMarginMode} · {leverage}x
      </Row>
      <label className={inputClass}>
        <input
          data-initial-focus
          aria-label="Leverage"
          inputMode="numeric"
          className="min-w-0 flex-1 bg-transparent text-term-body-16 outline-none"
          value={value}
          onChange={(e) => {
            if (/^\d*$/.test(e.target.value)) setValue(e.target.value);
          }}
        />
        ×
      </label>
      <Slider
        min={1}
        max={max}
        value={n}
        label="Adjust leverage"
        onChange={(v) => setValue(String(v))}
      />
      <Row label="1x">{max}x</Row>
      <div className={card}>
        <Row label={'Max position size at ' + max + 'x'}>
          {usd(market.maxUsdValueSize)}
        </Row>
        <p className="text-term-caption-2 text-term-orange-default">
          Higher leverage increases the risk of liquidation.
        </p>
      </div>
    </ActionPanel>
  );
}
