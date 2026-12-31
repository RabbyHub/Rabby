import React, { useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { ReactComponent as IconCloseAllWarning } from '@/ui/assets/perps/IconCloseAllWarning.svg';
import { ReactComponent as Down } from '@/ui/assets/perps/icon-arrow-down.svg';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import {
  useTerminalPerpsOrders,
  assertPosition,
  PositionSnapshot,
} from '../../hooks/useTerminalPerpsTrading';
import { useTerminalPerpsStore as store } from '../../store';
import { PositionSize } from '../../types';
import { formatPerpsPx } from '../../utils';
import { Pair, numberText, signed, tone, usd } from '../common';
import {
  ActionPanel,
  card,
  DecimalField,
  Row,
  amountError,
  secondary,
  useAction,
} from './controls';
import { DismissLock } from './PerpsDialog';
import {
  PositionProps,
  PositionSummary,
  priceError,
  Pnl,
} from './PositionSummary';
import { useOrderConfirm } from '../TradingPanel/modal/OrderConfirmProvider';
import { ConfirmAmount } from '../TradingPanel/modal/OrderConfirmLiveValues';
import { PositionSizeInputAndSlider } from '../TradingPanel/components/PositionSizeInputAndSlider';
import { primary } from '../TradingPanel/components/TradingButtons';

function LivePnl({
  position,
  market,
  size,
  limit,
}: PositionProps & { size: string; limit?: string }) {
  const live = store(
    (s) =>
      s.clearinghouseState?.assetPositions.find(
        (x) => x.position.coin === position.coin
      )?.position
  );
  if (!live || live.entryPx !== position.entryPx || live.szi !== position.szi)
    return <>—</>;
  const pnl = limit
    ? (Number(limit) - Number(position.entryPx)) *
      Number(size) *
      Math.sign(Number(position.szi))
    : (Number(live.unrealizedPnl) * Number(size)) / Math.abs(Number(live.szi));
  return (
    <>
      <span className={tone(pnl)}>{signed(pnl)}</span> {market.quoteAsset}
    </>
  );
}

export function useCloseConfirm(
  { position, market }: PositionProps,
  done?: () => void
) {
  const { t } = useTranslation();
  const request = useOrderConfirm();
  const { closeMarket, openLimit } = useTerminalPerpsOrders();
  const lock = React.useContext(DismissLock);
  const { coin, szi } = position;
  return (size: string, limit?: string) => {
    const isBuy = Number(szi) < 0;
    const type = limit ? 'closeLimit' : 'closeMarket';
    const midPx = market.midPx || market.markPx || '';
    const label = (key: string) => t('page.perpsPro.orderConfirm.' + key);
    const params = { coin, isBuy, size, reduceOnly: true };
    return request({
      type,
      dontShowAgainText: t('page.perpsPro.orderConfirm.dontShowAgain', {
        orderType: label('orderTypeName.' + type),
      }),
      content: () => ({
        title: <Pair coin={coin} market={market} />,
        titleSuffix: {
          text: label(isBuy ? 'closeShort' : 'closeLong'),
          tone: isBuy ? 'up' : 'down',
        },
        sections: [
          {
            key: 'close',
            rows: [
              {
                key: 'price',
                label: label('price'),
                value: limit
                  ? numberText(limit, market.pxDecimals) +
                    ' ' +
                    market.quoteAsset
                  : label('marketPrice'),
              },
              {
                key: 'amount',
                label: label('amount'),
                value: (
                  <ConfirmAmount
                    coin={coin}
                    amount={size}
                    price={limit || midPx}
                    quoteAsset={market.quoteAsset}
                  />
                ),
              },
              {
                key: 'pnl',
                label: label('estPnl'),
                value: (
                  <LivePnl
                    position={position}
                    market={market}
                    size={size}
                    limit={limit}
                  />
                ),
              },
            ],
          },
        ],
      }),
      submit: async () => {
        assertPosition(position);
        lock?.(true);
        try {
          if (limit) await openLimit({ ...params, tif: 'Gtc', limitPx: limit });
          else await closeMarket({ ...params, midPx });
          done?.();
        } finally {
          lock?.(false);
        }
      },
    });
  };
}

export function CloseAllModal({ snapshot }: { snapshot: PositionSnapshot }) {
  const { t } = useTranslation();
  const { closeModal } = usePerpsNav();
  const { closeAllPositions } = useTerminalPerpsOrders();
  const { run, busy, error } = useAction();
  const login = store((s) => s.isLogin);
  return (
    <div className="grid justify-items-center gap-16 text-center">
      <IconCloseAllWarning />
      <p>{t('page.perps.closeAllPopup.description')}</p>
      <div className="text-term-text-foot">
        {Array.from(snapshot, ([coin, p]) => (
          <div key={coin}>
            {p.szi} {coin}
          </div>
        ))}
      </div>
      {error && (
        <p className="text-term-red-default" role="alert">
          {error}
        </p>
      )}
      <div className="grid w-full grid-cols-2 gap-12">
        <button disabled={busy} className={secondary} onClick={closeModal}>
          {t('global.Cancel')}
        </button>
        <button
          disabled={busy || !login}
          className={primary}
          onClick={() => run(() => closeAllPositions(snapshot), '', closeModal)}
        >
          {t('global.confirm')}
        </button>
      </div>
    </div>
  );
}
function Reverse({ position: p, market }: PositionProps) {
  const { t } = useTranslation(),
    { closeModal } = usePerpsNav(),
    { reversePosition } = useTerminalPerpsOrders();
  const permitted = store((s) => s.hasPermission);
  const label = (key: string) =>
    t('page.perpsPro.userInfo.positionInfo.' + key);
  const size = new BigNumber(p.szi).abs();
  const summary = (next: boolean) => {
    const long = Number(p.szi) > 0 !== next;
    return (
      <div className={card}>
        <Row label={label(next ? 'newPosition' : 'currentPosition')}>
          <Pair coin={p.coin} market={market} />
        </Row>
        <Row
          label={
            <span className={tone(long ? 1 : -1)}>
              {t(long ? 'page.perps.long' : 'page.perps.short')} ·{' '}
              {p.leverage.value}x · {t('page.perps.' + p.leverage.type)}
            </span>
          }
        >
          {size.toFixed()} {p.coin}
        </Row>
      </div>
    );
  };
  return (
    <ActionPanel
      disabled={!permitted}
      error={
        permitted ? '' : t('page.perpsPro.tradingPanel.notAvailableInRegion')
      }
      submit={() => reversePosition(p)}
      done={closeModal}
      success=""
    >
      {summary(false)}
      <Down
        viewBox="0 0 12 12"
        className="shrink-0 mx-auto h-16 w-16 text-term-text-foot"
      />
      {summary(true)}
      <Row label={t('page.perpsPro.positionTpSl.markPrice')}>
        {numberText(market.markPx, market.pxDecimals)} {market.quoteAsset}
      </Row>
      <Row label={label(Number(p.szi) > 0 ? 'sell' : 'buy')}>
        {size.times(2).toFixed()} {p.coin}
      </Row>
      <p className="text-term-caption-2 text-term-text-foot">
        {label('closePositionReverseTips')}
      </p>
    </ActionPanel>
  );
}
export function ClosePositionModal({
  position,
  market,
  type,
}: PositionProps & { type: 'market' | 'limit' | 'reverse' }) {
  const { closeModal } = usePerpsNav();
  const request = useCloseConfirm({ position, market }, closeModal);
  const max = new BigNumber(position.szi).abs().toFixed();
  const mid = market.midPx || market.markPx || '';
  const [limit, setLimit] = useState(formatPerpsPx(mid, market.szDecimals));
  const price = type === 'limit' ? limit : mid;
  const [unit, setUnit] = useState(store.getState().sizeDisplayUnit);
  const [pct, setPct] = useState(100);
  const [size, setSize] = useState<PositionSize>({
    inputSource: 'slider',
    amount: max,
    notionalValue: new BigNumber(max).times(price).toFixed(2),
  });
  const { t } = useTranslation();
  if (type === 'reverse')
    return <Reverse position={position} market={market} />;
  const receive = new BigNumber(position.marginUsed)
    .times(size.amount || 0)
    .div(max)
    .plus(
      type === 'limit'
        ? (Number(limit) - Number(position.entryPx)) *
            Number(size.amount) *
            Math.sign(Number(position.szi))
        : 0
    );
  return (
    <ActionPanel
      error={
        amountError(size.amount, max, market.szDecimals) ||
        (type === 'limit' ? priceError(limit, market) : '')
      }
      disabled={!size.amount || !(Number(price) > 0)}
      submit={async () => {
        await request(size.amount, type === 'limit' ? limit : undefined);
      }}
      done={() => undefined}
      success=""
    >
      <PositionSummary position={position} market={market} />
      {type === 'limit' ? (
        <div className="flex items-end gap-8">
          <DecimalField
            label="Limit Price"
            value={limit}
            onChange={setLimit}
            unit={market.quoteAsset}
          />
          <button
            className={secondary}
            onClick={() => setLimit(formatPerpsPx(mid, market.szDecimals))}
          >
            Mid
          </button>
        </div>
      ) : (
        <Row label="Market Price">{price}</Row>
      )}
      <PositionSizeInputAndSlider
        price={price}
        maxBuyTradeSize={max}
        maxSellTradeSize={max}
        positionSize={size}
        setPositionSize={setSize}
        percentage={pct}
        setPercentage={setPct}
        baseAsset={position.coin}
        quoteAsset={market.quoteAsset}
        szDecimals={market.szDecimals}
        sizeDisplayUnit={unit}
        onUnitChange={setUnit}
        reduceOnly
      />
      <div className="flex gap-6">
        {[10, 25, 50, 75, 100].map((n) => (
          <button
            className={secondary}
            key={n}
            onClick={() => {
              const amount = new BigNumber(max)
                .times(n)
                .div(100)
                .decimalPlaces(market.szDecimals, BigNumber.ROUND_DOWN);
              setPct(n);
              setSize({
                inputSource: 'slider',
                amount: amount.toFixed(),
                notionalValue: amount.times(price).toFixed(2),
              });
            }}
          >
            {n}%
          </button>
        ))}
      </div>
      <div className={card}>
        <Pnl
          position={position}
          market={market}
          size={size.amount}
          price={price}
          realized
        />
        <Row label={t('page.perpsPro.userInfo.positionInfo.receive')}>
          {usd(receive)}
        </Row>
      </div>
    </ActionPanel>
  );
}
