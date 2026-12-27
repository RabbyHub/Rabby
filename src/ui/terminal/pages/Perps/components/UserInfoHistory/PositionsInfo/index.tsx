import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as Edit } from '@/ui/assets/desktop/common/edit-cc.svg';
import { useTerminalPerpsStore as store } from '../../../store';
import { snapshotPositions } from '../../../hooks/useTerminalPerpsTrading';
import { usePerpsNav } from '../../../hooks/useTerminalPerpsModalNav';
import { MarketDataMap, Position } from '../../../types';
import { calculateDistanceToLiquidation } from '../../../utils';
import {
  collectPositionTpSlOrders,
  findNearestTpSlOrder,
  groupTpSlOrders,
} from '../../../positionTpSl';
import { usePositionMarket } from '../../modals/PositionSummary';
import { terminalPerpsToast as toast } from '../../PerpsToast';
import { numberText, Pair, baseName, usd, tone, control } from '../../common';
import {
  action,
  CommonTable,
  FundingTitle,
  Hint,
  signedUsd,
} from '../CommonTable';
import { InlineLimitClose } from './InlineLimitClose';

function TriggerCell({
  position: p,
  partial,
}: {
  position: Position;
  partial: boolean;
}) {
  const { openModal } = usePerpsNav();
  const { t } = useTranslation();
  const { coin, szi } = p;
  const direction = Number(szi) > 0 ? 'Long' : 'Short';
  const market = usePositionMarket(coin);
  const orders = collectPositionTpSlOrders(
    store((s) => s.openOrders),
    { coin, direction }
  );
  const { takeProfit, stopLoss } = groupTpSlOrders(
    orders,
    partial ? 'partial' : 'position',
    direction
  );
  const tp = findNearestTpSlOrder(takeProfit, market?.markPx),
    sl = findNearestTpSlOrder(stopLoss, market?.markPx);
  const label = (key: string) => t('page.perpsPro.positionTpSl.' + key);
  const title = partial ? 'Partial TP/SL' : label('tabPosition');
  return (
    <button
      className={cn(action, 'flex items-center gap-6 text-left')}
      aria-label={title}
      title={title}
      onClick={() => openModal({ type: 'positionTpSl', position: p, partial })}
    >
      {tp || sl ? (
        <>
          <span>
            <span
              className={cn(
                'block',
                tp ? 'text-term-green-default' : 'text-term-text-foot'
              )}
            >
              {tp ? '$' + numberText(tp.triggerPrice, 8) : label('noTp')}
            </span>
            <span
              className={sl ? 'text-term-red-default' : 'text-term-text-foot'}
            >
              {sl ? '$' + numberText(sl.triggerPrice, 8) : label('noSl')}
            </span>
          </span>
          {partial &&
            (takeProfit.length > 1 || stopLoss.length > 1) &&
            '(' + (takeProfit.length + stopLoss.length) + ')'}
          <Edit
            viewBox="0 0 16 16"
            className="shrink-0 h-16 w-16 text-term-text-foot"
          />
        </>
      ) : (
        label('add')
      )}
    </button>
  );
}
function Marks({
  position: p,
  liq = false,
}: {
  position: Position;
  liq?: boolean;
}) {
  const { t } = useTranslation();
  const market = usePositionMarket(p.coin);
  const price = (v?: string) =>
    Number(v) > 0 ? '$' + numberText(v, market?.pxDecimals) : '—';
  if (!liq)
    return (
      <>
        {price(market?.markPx)}
        <div className="text-term-text-foot">{price(p.entryPx)}</div>
      </>
    );
  if (!(Number(p.liquidationPx) > 0)) return <>—</>;
  const percent =
    (
      100 * calculateDistanceToLiquidation(p.liquidationPx, market?.markPx)
    ).toFixed(2) + '%';
  return (
    <Hint
      title={t(
        'page.perpsPro.userInfo.distanceRiskTag.' +
          (Number(p.szi) > 0 ? 'goingDown' : 'goingUp'),
        { percent }
      )}
    >
      <span className="text-term-orange-default">{price(p.liquidationPx)}</span>
    </Hint>
  );
}
function Close({ position }: { position: Position }) {
  const market = usePositionMarket(position.coin);
  return market ? (
    <InlineLimitClose position={position} market={market} />
  ) : (
    <>—</>
  );
}
const EMPTY_MARKETS: MarketDataMap = {};

export function PositionsInfo() {
  const { t } = useTranslation();
  const label = (key: string) => t('page.perpsPro.userInfo.tab.' + key);
  const detail = (key: string) =>
    t('page.perpsPro.userInfo.positionInfo.' + key);
  const { openModal } = usePerpsNav();
  const login = store((s) => s.isLogin);
  const assetPositions = store((s) => s.clearinghouseState?.assetPositions);
  const rows = useMemo(
    () => assetPositions?.map((item) => item.position) ?? [],
    [assetPositions]
  );
  const markets = store((s) =>
    s.clearinghouseState?.assetPositions.length
      ? s.marketDataMap
      : EMPTY_MARKETS
  );
  return (
    <CommonTable
      rows={rows}
      rowKey={(p) => p.coin}
      ascending
      empty="positions"
      onRow={(p) => store.getState().selectCoin(p.coin)}
      columns={[
        {
          title: label('coin'),
          sort: (p) => p.coin,
          render: (p) => (
            <div
              className={cn(
                'border-l-[3px] border-solid pl-8',
                Number(p.szi) > 0
                  ? 'border-term-green-default'
                  : 'border-term-red-default'
              )}
            >
              <Pair coin={p.coin} market={markets[p.coin]} />
              <div className={tone(Number(p.szi))}>
                <button
                  className="mr-6 rounded-[4px] bg-term-card-bg-small px-4 font-medium hover:text-term-brand-default"
                  onClick={() =>
                    openModal({
                      type: 'leverage',
                      coin: p.coin,
                      currentLeverage: p.leverage.value,
                      maxLeverage:
                        markets[p.coin]?.maxLeverage ?? p.maxLeverage,
                      marginMode: p.leverage.type,
                    })
                  }
                >
                  {p.leverage.value}x
                </button>
                {t(Number(p.szi) > 0 ? 'page.perps.long' : 'page.perps.short')}
              </div>
            </div>
          ),
        },
        {
          title: label('size'),
          sort: (p) => Number(p.positionValue),
          render: (p) => (
            <>
              {numberText(p.positionValue)}{' '}
              {markets[p.coin]?.quoteAsset || 'USDC'}
              <div className="text-term-text-foot">
                {numberText(Math.abs(Number(p.szi)), 8)}{' '}
                {baseName(p.coin, markets[p.coin])}
              </div>
            </>
          ),
        },
        {
          title: label('markEntry'),
          sort: (p) => Number(p.entryPx),
          render: (p) => <Marks position={p} />,
        },
        {
          title: label('liqPrice'),
          sort: (p) => Number(p.liquidationPx || 0),
          render: (p) => <Marks position={p} liq />,
        },
        {
          title: label('margin'),
          sort: (p) => Number(p.marginUsed),
          render: (p) => (
            <div className="flex items-center gap-6">
              <div>
                {usd(p.marginUsed)}
                <div className="text-term-text-foot">
                  {t('page.perps.' + p.leverage.type)}
                </div>
              </div>
              {p.leverage.type === 'isolated' && (
                <button
                  type="button"
                  className="inline-flex shrink-0 cursor-pointer items-center text-term-text-foot hover:text-term-brand-default"
                  title={t('page.perpsPro.editMargin.title')}
                  onClick={() => openModal({ type: 'editMargin', position: p })}
                >
                  <Edit viewBox="0 0 16 16" className="h-16 w-16" />
                </button>
              )}
            </div>
          ),
        },
        {
          title: (
            <Hint title={label('unrealizedPnlTooltip')}>
              {label('unrealizedPnl')}
            </Hint>
          ),
          sort: (p) => Number(p.unrealizedPnl),
          render: (p) => (
            <div className={tone(Number(p.unrealizedPnl))}>
              {signedUsd(Number(p.unrealizedPnl))}
              <div>
                {Number(p.unrealizedPnl) < 0 ? '-' : '+'}
                {numberText(Math.abs(Number(p.returnOnEquity)) * 100, 2, true)}%
              </div>
            </div>
          ),
        },
        {
          title: <FundingTitle />,
          sort: (p) => Number(p.cumFunding.sinceOpen),
          render: (p) => {
            const n = -Number(p.cumFunding.sinceOpen);
            return (
              <span
                className={
                  n > 0 ? 'text-term-green-default' : 'text-term-red-default'
                }
              >
                {n
                  ? signedUsd(Math.sign(n) * Math.max(0.01, Math.abs(n)))
                  : '$0.00'}
              </span>
            );
          },
        },
        {
          title: (
            <button
              disabled={!login || !rows.length}
              className={action}
              onClick={() =>
                openModal({
                  type: 'closeAll',
                  snapshot: snapshotPositions(rows),
                })
              }
            >
              MKT Close ALL
            </button>
          ),
          render: (p) => <Close position={p} />,
        },
        {
          title: detail('reverse'),
          render: (p) => (
            <button
              className={cn(control, 'h-24 px-12')}
              disabled={!login}
              onClick={() => {
                if (!store.getState().hasPermission)
                  return toast.error(
                    t('page.perpsPro.tradingPanel.notAvailableInRegion')
                  );
                openModal({
                  type: 'closePosition',
                  mode: 'reverse',
                  position: p,
                });
              }}
            >
              {detail('reverse')}
            </button>
          ),
        },
        {
          title: (
            <Hint title={t('page.perpsPro.positionTpSl.introPositionDesc')}>
              {t('page.perpsPro.positionTpSl.tabPosition')}
            </Hint>
          ),
          render: (p) => <TriggerCell position={p} partial={false} />,
        },
        {
          title: (
            <Hint title={t('page.perpsPro.positionTpSl.introPartialDesc')}>
              Partial TP/SL
            </Hint>
          ),
          render: (p) => <TriggerCell position={p} partial />,
        },
      ]}
    />
  );
}
