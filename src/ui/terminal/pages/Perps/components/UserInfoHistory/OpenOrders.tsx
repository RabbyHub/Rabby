import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../../store';
import {
  Coin,
  CommonTable,
  time,
  action,
  ReduceOnlyTitle,
} from './CommonTable';
import { cn } from '@/ui/utils/cn';
import { tone, numberText, usd } from '../common';
import { useTerminalPerpsOrders } from '../../hooks/useTerminalPerpsTrading';
import { formatPerpsCoin } from '../../utils';
import { useAction } from '../modals/controls';
import { OpenOrder } from '../../types';
import BigNumber from 'bignumber.js';
function Children({ order }: { order: OpenOrder }) {
  const children = order.children?.filter(
    (o) => o.isTrigger && Number(o.triggerPx) > 0
  );
  const tp = children?.find((o) => o.orderType === 'Take Profit Market'),
    sl = children?.find((o) => o.orderType === 'Stop Market');
  if (!tp && !sl) return <>-</>;
  return (
    <>
      <span className="text-term-green-default">
        {tp ? '$' + numberText(tp.triggerPx, 8) : '-'}
      </span>{' '}
      /{' '}
      <span className="text-term-red-default">
        {sl ? '$' + numberText(sl.triggerPx, 8) : '-'}
      </span>
    </>
  );
}
export function OpenOrders() {
  const { t } = useTranslation();
  const label = (key: string) => t('page.perpsPro.userInfo.openOrders.' + key);
  const allOpenOrders = store((s) => s.openOrders);
  const rows = useMemo(
    () => allOpenOrders.filter((o) => !o.coin.includes('@')),
    [allOpenOrders]
  );
  const { cancelOrder, cancelAllOrders } = useTerminalPerpsOrders();
  const { run, busy } = useAction();
  const login = store((s) => s.isLogin);
  const disabled = busy || !login;
  const market = (o: OpenOrder) => o.orderType.includes('Market');
  return (
    <CommonTable
      rows={rows}
      initial={1}
      rowKey={(o) => o.oid}
      empty="openOrders"
      onRow={(o) => store.getState().selectCoin(o.coin)}
      columns={[
        {
          title: label('order'),
          sort: (o) => o.side,
          render: (o) => (
            <div
              className={cn(
                'border-l-[3px] border-solid pl-8',
                o.side === 'B'
                  ? 'border-term-green-default'
                  : 'border-term-red-default'
              )}
            >
              <Coin coin={o.coin} />
              <div className={tone(o.side === 'B' ? 1 : -1)}>
                {t(o.side === 'B' ? 'page.perps.long' : 'page.perps.short')}
              </div>
            </div>
          ),
        },
        {
          title: label('time'),
          sort: (o) => o.timestamp,
          render: (o) => time(o.timestamp),
        },
        {
          title: label('type'),
          sort: (o) => o.orderType,
          render: (o) => o.orderType,
        },
        {
          title: label('orderValueSize'),
          sort: (o) => Number(o.origSz),
          render: (o) =>
            Number(o.origSz) ? (
              <>
                {market(o)
                  ? 'Market'
                  : usd(new BigNumber(o.origSz).times(o.limitPx))}
                <div className="text-term-text-foot">
                  {o.origSz} {formatPerpsCoin(o.coin)}
                </div>
              </>
            ) : (
              '-'
            ),
        },
        {
          title: label('filled'),
          sort: (o) => Number(o.origSz) - Number(o.sz),
          render: (o) =>
            Number(o.origSz)
              ? new BigNumber(o.origSz).minus(o.sz).toFixed() +
                ' / ' +
                o.origSz +
                ' ' +
                formatPerpsCoin(o.coin)
              : '-',
        },
        {
          title: label('price'),
          sort: (o) => Number(o.limitPx),
          render: (o) =>
            market(o) ? 'Market' : '$' + numberText(o.limitPx, 8),
        },
        {
          title: <ReduceOnlyTitle />,
          sort: (o) => Number(o.reduceOnly),
          render: (o) =>
            t(
              o.reduceOnly
                ? 'page.perpsPro.userInfo.yes'
                : 'page.perpsPro.userInfo.no'
            ),
        },
        {
          title: label('triggerConditions'),
          sort: (o) => o.triggerCondition,
          render: (o) => o.triggerCondition || '-',
        },
        { title: label('tpSl'), render: (o) => <Children order={o} /> },
        {
          title: (
            <button
              className={action}
              disabled={disabled || !rows.length}
              onClick={() => run(() => cancelAllOrders())}
            >
              {label('cancelAll')}
            </button>
          ),
          render: (o) => (
            <button
              className={action}
              disabled={disabled}
              onClick={() =>
                run(() => cancelOrder({ coin: o.coin, oid: o.oid }))
              }
            >
              {label('cancel')}
            </button>
          ),
        },
      ]}
    />
  );
}
