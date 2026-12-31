import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../../store';
import {
  Coin,
  CommonTable,
  time,
  useRefresh,
  Hint,
  signedUsd,
  Column,
} from './CommonTable';
import { numberText, tone, usd } from '../common';
import { formatPerpsCoin } from '../../utils';
import { Fill } from '../../types';
import BigNumber from 'bignumber.js';
const amount = (f: Fill) =>
  numberText(Math.abs(Number(f.sz)), 8) + ' ' + formatPerpsCoin(f.coin);
const value = (f: Fill) => new BigNumber(f.px).times(f.sz).abs().toNumber();
const net = (f: Fill) =>
  new BigNumber(f.closedPnl).minus(f.fee || 0).toNumber();
export function FillsTable({
  rows,
  twap = false,
}: {
  rows: Fill[];
  twap?: boolean;
}) {
  const { t } = useTranslation();
  const label = (key: string) => t('page.perpsPro.userInfo.tab.' + key);
  const size: Column<Fill> = {
    title: label('size'),
    sort: (f) => Number(f.sz),
    render: amount,
  };
  const columns: Column<Fill>[] = [
    { title: label('time'), sort: (f) => f.time, render: (f) => time(f.time) },
    {
      title: label('coin'),
      sort: (f) => f.coin,
      render: (f) => <Coin coin={f.coin} />,
    },
    {
      title: label(twap ? 'direction' : 'trade'),
      sort: (f) => f.dir,
      render: (f) => (
        <span className={tone(f.side === 'B' ? 1 : -1)}>
          {f.liquidation ? 'Liquidation: ' : ''}
          {f.dir}
        </span>
      ),
    },
    {
      title: label('averagePrice'),
      sort: (f) => Number(f.px),
      render: (f) =>
        '$' +
        numberText(
          f.px,
          store.getState().marketDataMap[f.coin]?.pxDecimals ?? 2,
          true
        ),
    },
    {
      title: label('tradeValue'),
      sort: value,
      render: (f) => (
        <>
          {usd(value(f))}
          <div className="text-term-text-foot">{amount(f)}</div>
        </>
      ),
    },
    {
      title: label('fee'),
      sort: (f) => Number(f.fee),
      render: (f) => usd(f.fee),
    },
    {
      title: (
        <Hint title={label('closedPnlTooltip')}>{label('closedPnl')}</Hint>
      ),
      sort: net,
      render: (f) =>
        net(f) ? (
          <span className={tone(net(f))}>{signedUsd(net(f))}</span>
        ) : (
          '-'
        ),
    },
  ];
  columns.splice(twap ? 4 : 2, 0, size);
  return (
    <CommonTable
      rows={rows}
      columns={columns}
      rowKey={(f) => f.tid}
      empty={twap ? 'fillHistory' : 'tradeHistory'}
    />
  );
}
export function TradeHistory() {
  useRefresh(store((s) => s.fetchUserFills));
  return <FillsTable rows={store((s) => s.userFills)} />;
}
