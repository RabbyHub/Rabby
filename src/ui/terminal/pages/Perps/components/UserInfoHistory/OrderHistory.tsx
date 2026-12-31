import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../../store';
import {
  Coin,
  CommonTable,
  time,
  useRefresh,
  Hint,
  ReduceOnlyTitle,
} from './CommonTable';
import { tone, numberText, usd } from '../common';
import { HistoricalOrder } from '../../types';
export function formatPerpsOrderStatus(
  { order, status }: HistoricalOrder,
  t: (key: string) => string
) {
  const label = (key: string) => t('page.perpsPro.userInfo.status.' + key);
  const rejected = [
    'perpMarginRejected',
    'minTradeNtlRejected',
    'iocCancelRejected',
    'badAloPxRejected',
  ];
  const canceled = ['siblingFilledCanceled', 'reduceOnlyCanceled'];
  if (rejected.includes(status) || canceled.includes(status))
    return {
      statusStr: label(rejected.includes(status) ? 'rejected' : 'canceled'),
      tipsStr: label(status),
    };
  return {
    statusStr: ['filled', 'open', 'triggered', 'canceled', 'rejected'].includes(
      status
    )
      ? label(status)
      : status,
    tipsStr:
      status === 'filled' &&
      Number(order.sz) > 0 &&
      Number(order.sz) < Number(order.origSz)
        ? label('partiallyFilled')
        : '',
  };
}
const fillSize = ({ order: o }: HistoricalOrder) =>
  Number(o.sz) || Number(o.origSz);
export function OrderHistory() {
  const { t } = useTranslation();
  const label = (key: string) => t('page.perpsPro.userInfo.tab.' + key);
  useRefresh(store((s) => s.fetchUserHistoricalOrders));
  return (
    <CommonTable
      className="min-w-[1300px]"
      rows={store((s) => s.historicalOrders)}
      rowKey={(r) => r.order.oid + '-' + r.status}
      empty="orderHistory"
      columns={[
        {
          title: label('time'),
          sort: (r) => r.statusTimestamp,
          render: (r) => time(r.statusTimestamp),
        },
        {
          title: label('type'),
          sort: (r) => r.order.orderType,
          render: (r) => r.order.orderType,
        },
        {
          title: label('coin'),
          sort: (r) => r.order.coin,
          render: (r) => <Coin coin={r.order.coin} />,
        },
        {
          title: label('side'),
          sort: (r) => r.order.side,
          render: ({ order: o }) => (
            <span className={tone(o.side === 'B' ? 1 : -1)}>
              {o.reduceOnly
                ? t(
                    o.side === 'B'
                      ? 'page.perpsPro.orderConfirm.closeShort'
                      : 'page.perpsPro.orderConfirm.closeLong'
                  )
                : t(o.side === 'B' ? 'page.perps.long' : 'page.perps.short')}
            </span>
          ),
        },
        {
          title: label('size'),
          sort: (r) => Number(r.order.origSz),
          render: (r) =>
            Number(r.order.origSz) ? numberText(r.order.origSz, 8) : '-',
        },
        {
          title: label('filled'),
          sort: fillSize,
          render: (r) =>
            r.status === 'filled' ? numberText(fillSize(r), 8) : '-',
        },
        {
          title: label('value'),
          sort: (r) => Number(r.order.limitPx) * fillSize(r),
          render: (r) =>
            r.order.orderType.includes('Market')
              ? '-'
              : usd(Number(r.order.limitPx) * Math.abs(fillSize(r))),
        },
        {
          title: label('price'),
          sort: (r) => Number(r.order.limitPx),
          render: (r) =>
            r.order.orderType.includes('Market')
              ? 'Market'
              : '$' + numberText(r.order.limitPx, 8),
        },
        {
          title: <ReduceOnlyTitle />,
          sort: (r) => Number(r.order.reduceOnly),
          render: (r) =>
            t(
              r.order.reduceOnly
                ? 'page.perpsPro.userInfo.yes'
                : 'page.perpsPro.userInfo.no'
            ),
        },
        {
          title: label('trigger'),
          sort: (r) => r.order.triggerCondition,
          render: (r) => r.order.triggerCondition || '-',
        },
        {
          title: label('status'),
          sort: (r) => r.status,
          render: (r) => {
            const { statusStr, tipsStr } = formatPerpsOrderStatus(r, t);
            return tipsStr ? (
              <Hint title={tipsStr}>{statusStr}</Hint>
            ) : (
              statusStr
            );
          },
        },
      ]}
    />
  );
}
