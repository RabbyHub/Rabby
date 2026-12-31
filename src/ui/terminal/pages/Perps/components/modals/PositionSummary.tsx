import React from 'react';
import BigNumber from 'bignumber.js';
import { useTerminalPerpsStore as store } from '../../store';
import type { MarketData, Position } from '../../types';
import { formatPerpsPx } from '../../utils';
import { baseName, numberText, Pair, signed, tone } from '../common';
import { card, Row } from './controls';

export type PositionProps = { position: Position; market: MarketData };
export function usePositionMarket(coin: string) {
  const market = store((s) => s.marketDataMap[coin]);
  const ctx = store((s) =>
    s.wsActiveAssetCtx?.coin === coin ? s.wsActiveAssetCtx.ctx : undefined
  );
  return market && ctx ? { ...market, ...ctx } : market;
}
export function priceError(price: string, market: MarketData) {
  return price &&
    (!/^\d*\.?\d*$/.test(price) ||
      !(Number(price) > 0) ||
      !Number.isFinite(Number(price)) ||
      !new BigNumber(price).eq(formatPerpsPx(price, market.szDecimals)))
    ? 'Enter a valid price for ' + market.name
    : '';
}
export function PositionSummary({ position: p, market }: PositionProps) {
  const long = Number(p.szi) > 0;
  return (
    <div className={card}>
      <div className="flex items-center justify-between font-bold">
        <Pair coin={p.coin} market={market} />
        <span className={tone(Number(p.szi))}>
          {p.leverage.value}x {long ? 'Long' : 'Short'}
        </span>
      </div>
      <Row label="Entry Price">{numberText(p.entryPx, market.pxDecimals)}</Row>
      <Row label="Mark Price">
        {numberText(market.markPx, market.pxDecimals)}
      </Row>
      <Row label="Position Size">
        {new BigNumber(p.szi).abs().toFixed()} {baseName(p.coin, market)}
      </Row>
    </div>
  );
}
export function Pnl({
  position: p,
  market,
  price,
  size,
  realized = false,
}: PositionProps & { price?: string; size: string; realized?: boolean }) {
  const entry = Number(p.entryPx);
  const move = (Number(price) - entry) * Math.sign(Number(p.szi));
  const pnl = move * Number(size);
  const roi = (move / entry) * p.leverage.value * 100;
  return (
    <Row label={realized ? 'Est. Realized PnL' : 'Est. PnL / ROI'}>
      {Number(price) > 0 && Number(size) > 0 ? (
        <span className={tone(pnl)}>
          {signed(pnl)} {market.quoteAsset}
          {!realized && ' / ' + signed(roi) + '%'}
        </span>
      ) : (
        '—'
      )}
    </Row>
  );
}
