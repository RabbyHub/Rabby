import React, { useState, useEffect } from 'react';
import { cn } from '@/ui/utils/cn';
import BigNumber from 'bignumber.js';
import { ReactComponent as Delete } from '@/ui/assets/perps/IconPerpsDelete.svg';
import { useTerminalPerpsStore as store } from '../../../store';
import { useTerminalPerpsOrders } from '../../../hooks/useTerminalPerpsTrading';
import { formatTpOrSlPrice, formatPerpsCoin } from '../../../utils';
import { PositionProps, priceError } from '../../modals/PositionSummary';
import { useCloseConfirm } from '../../modals/ClosePositionModal';
import { amountError, useAction } from '../../modals/controls';
import { ThousandsNativeInput } from '../../ThousandsNativeInput';
import { useClickedPrice } from '../../TradingPanel/hooks/useClickedPrice';
import { PerpsTooltip, field, numberText, usd, tone } from '../../common';
import { action, signedUsd } from '../CommonTable';

export function InlineLimitClose({ position, market }: PositionProps) {
  const { coin, szi } = position;
  const request = useCloseConfirm({ position, market });
  const login = store((s) => s.isLogin);
  const { cancelOrder } = useTerminalPerpsOrders();
  const { run, busy } = useAction();
  const orders = store((s) => s.openOrders).filter(
    (o) => o.coin === coin && o.reduceOnly && !o.isTrigger
  );
  const { szDecimals } = market;
  const mid = Number(market.midPx || market.markPx);
  const max = new BigNumber(szi).abs().toFixed();
  const [price, setPrice] = useState<string>();
  const [size, setSize] = useState(max);
  const [focus, setFocus] = useState(''),
    [hover, setHover] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const px = price ?? (mid > 0 ? formatTpOrSlPrice(mid, szDecimals) : '');
  const prevMax = React.useRef(max);
  useEffect(() => {
    if (focus !== 'size' && prevMax.current !== max) {
      prevMax.current = max;
      setSize(max);
    }
  }, [max, focus]);
  useClickedPrice((value) => {
    if (store.getState().selectedCoin === coin) setPrice(value);
  });
  const clamped = BigNumber.minimum(size, max).toFixed();
  const invalidPrice = !px || !!priceError(px, market);
  const invalidSize = !size || !!amountError(clamped, max, szDecimals);
  function limit() {
    setShowErrors(true);
    if (Number(size) > Number(max)) setSize(max);
    if (invalidSize || invalidPrice) return;
    void request(clamped, px);
  }
  const pnl =
    (Number(px) - Number(position.entryPx)) *
    Math.sign(Number(szi)) *
    Number(clamped);
  const base = formatPerpsCoin(coin);
  const hint = (
    <div className="grid gap-6" onClick={(e) => e.stopPropagation()}>
      <span>
        Est. PnL{' '}
        <span className={tone(pnl)}>
          {Number.isFinite(pnl) ? signedUsd(pnl) : '-'}
        </span>
      </span>
      <span>Notional {usd(Number(px) * Number(clamped))}</span>
      <span>
        Position Size {numberText(max, 8)} {base}
      </span>
      <div className="flex gap-8">
        {[10, 25, 50, 75, 100].map((n) => (
          <button
            className={action}
            key={n}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              setSize(
                new BigNumber(max)
                  .times(n)
                  .div(100)
                  .decimalPlaces(szDecimals, BigNumber.ROUND_DOWN)
                  .toFixed()
              )
            }
          >
            {n}%
          </button>
        ))}
      </div>
    </div>
  );
  function input(key: 'price' | 'size') {
    const isPrice = key === 'price';
    const invalid =
      (showErrors || focus === key) &&
      (isPrice ? invalidPrice : invalidSize || Number(size) > Number(max));
    return (
      <PerpsTooltip open={(focus || hover) === key} title={hint}>
        <span
          onMouseEnter={() => setHover(key)}
          onMouseLeave={() => setHover('')}
        >
          <ThousandsNativeInput
            aria-label={coin + (isPrice ? ' limit price' : ' close size')}
            inputMode="decimal"
            placeholder={isPrice ? 'Price' : 'Size'}
            value={isPrice ? px : size}
            aria-invalid={invalid}
            className={cn(
              field,
              'h-24 w-80',
              invalid &&
                'border-term-red-default focus-within:border-term-red-default'
            )}
            onFocus={() => setFocus(key)}
            onBlur={() => setFocus('')}
            onChange={(e) => {
              if (/^\d*\.?\d*$/.test(e.target.value))
                (isPrice ? setPrice : setSize)(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                limit();
              }
            }}
          />
        </span>
      </PerpsTooltip>
    );
  }
  return (
    <div
      className="flex items-center gap-6"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        className={action}
        disabled={!login || !(mid > 0)}
        onClick={() => request(max)}
      >
        Market
      </button>
      <PerpsTooltip
        title={
          orders.length ? (
            <div className="grid gap-8">
              {orders.map((o) => (
                <div key={o.oid} className="flex items-center gap-8">
                  <span>
                    {'$' + numberText(o.limitPx, 8)} · {numberText(o.sz, 8)}{' '}
                    {base}
                  </span>
                  <button
                    aria-label={'Cancel order ' + o.oid}
                    disabled={busy || !login}
                    className={action}
                    onClick={() => run(() => cancelOrder({ coin, oid: o.oid }))}
                  >
                    <Delete
                      viewBox="0 0 16 16"
                      className="shrink-0 h-16 w-16"
                    />
                  </button>
                </div>
              ))}
            </div>
          ) : null
        }
      >
        <button className={action} disabled={!login} onClick={limit}>
          Limit{orders.length ? '(' + orders.length + ')' : ''}
        </button>
      </PerpsTooltip>
      {input('price')}
      {input('size')}
    </div>
  );
}
