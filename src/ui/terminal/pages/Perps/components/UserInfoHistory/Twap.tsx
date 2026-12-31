import { ReactComponent as ScrollArrow } from '@/ui/assets/arrow-right-cc.svg';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import BigNumber from 'bignumber.js';
import { useTerminalPerpsStore as store } from '../../store';
import { useTerminalPerpsOrders } from '../../hooks/useTerminalPerpsTrading';
import { formatPerpsCoin } from '../../utils';
import { Fill, TwapState } from '../../types';
import { useAction } from '../modals/controls';
import { numberText, tone, tabClass } from '../common';
import {
  action,
  Coin,
  CommonTable,
  time,
  useRefresh,
  Column,
} from './CommonTable';
import { FillsTable } from './TradeHistory';

type Row = TwapState[1] & {
  id: number;
  status: string;
  fills: Fill[];
  average: number;
};
function duration(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
}
function Timer({ row }: { row: Row }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (row.status !== 'activated') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [row.status]);
  const total = row.minutes * 60;
  const seconds =
    row.status === 'activated'
      ? Math.max(0, Math.floor((now - row.timestamp) / 1000))
      : total;
  return (
    <>
      {duration(seconds)} / {duration(total)}
    </>
  );
}
function Slices({ row }: { row: Row }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-4 gap-8 py-8 pl-24">
      <span>#</span>
      <span>{t('page.perpsPro.userInfo.tab.size')}</span>
      <span>{t('page.perpsPro.userInfo.tab.price')}</span>
      <span>{t('page.perpsPro.userInfo.tab.time')}</span>
      {row.fills.map((f, i) => (
        <React.Fragment key={f.tid}>
          <span>{i + 1}</span>
          <span>
            {f.sz} {formatPerpsCoin(f.coin)}
          </span>
          <span>{'$' + f.px}</span>
          <span>{time(f.time)}</span>
        </React.Fragment>
      ))}
    </div>
  );
}
function TwapRows({ active }: { active: boolean }) {
  const states = store((s) => s.twapStates),
    history = store((s) => s.twapHistory),
    items = store((s) => s.twapSliceFills);
  const { t } = useTranslation();
  const { cancelTwap } = useTerminalPerpsOrders(),
    { run, busy } = useAction();
  const login = store((s) => s.isLogin);
  const [expanded, setExpanded] = useState<number[]>([]);
  const label = (key: string) => t('page.perpsPro.userInfo.tab.' + key);
  const rows = useMemo(() => {
    const byId = new Map<number, Fill[]>();
    for (const { twapId, fill } of items) {
      const list = byId.get(twapId) || [];
      list.push(fill);
      byId.set(twapId, list);
    }
    const buildRow = (id: number, state: TwapState[1], status: string): Row => {
      const fills = (byId.get(id) || []).sort((a, b) => a.time - b.time);
      const total = fills.reduce((sum, f) => sum.plus(f.sz), new BigNumber(0));
      const value = fills.reduce(
        (sum, f) => sum.plus(new BigNumber(f.px).times(f.sz)),
        new BigNumber(0)
      );
      return {
        ...state,
        id,
        status,
        fills,
        average: total.gt(0) ? value.div(total).toNumber() : 0,
      };
    };
    return active
      ? states.map(([id, state]) => buildRow(id, state, 'activated'))
      : history
          .filter((o) => o.status.status !== 'activated')
          .map((o) => buildRow(o.twapId, o.state, o.status.status));
  }, [active, states, history, items]);
  const toggle = ({ id }: Row) =>
    setExpanded((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  const yes = (value: boolean) =>
    t(value ? 'page.perpsPro.userInfo.yes' : 'page.perpsPro.userInfo.no');
  const columns: Column<Row>[] = [
    {
      title: label('coin'),
      sort: (r) => r.coin,
      render: (r) => (
        <div className="flex items-center gap-8">
          <button
            className="inline-flex items-center justify-center align-middle"
            aria-expanded={expanded.includes(r.id)}
            aria-label={'Show slices ' + r.id}
            disabled={!r.fills.length}
            onClick={() => toggle(r)}
          >
            <ScrollArrow
              viewBox="0 0 20 20"
              className={
                expanded.includes(r.id)
                  ? 'block h-14 w-14 rotate-90'
                  : 'block h-14 w-14'
              }
            />
          </button>
          <Coin coin={r.coin} />
          <span className={tone(r.side === 'B' ? 1 : -1)}>
            {r.side === 'B' ? 'Long' : 'Short'}
          </span>
        </div>
      ),
    },
    {
      title: 'Executed / Total',
      sort: (r) => Number(r.sz),
      render: (r) =>
        r.executedSz + ' / ' + r.sz + ' ' + formatPerpsCoin(r.coin),
    },
    {
      title: label('averagePrice'),
      sort: (r) => r.average,
      render: (r) =>
        r.average
          ? '$' +
            numberText(
              r.average,
              store.getState().marketDataMap[r.coin]?.pxDecimals ?? 2,
              true
            )
          : '-',
    },
    {
      title: label('runningTimeTotal'),
      sort: (r) => r.minutes,
      render: (r) => <Timer row={r} />,
    },
    {
      title: label('status'),
      sort: (r) => r.status,
      render: (r) =>
        t(
          'page.perpsPro.userInfo.twap.' +
            (r.status === 'finished' ? 'completed' : r.status)
        ),
    },
    {
      title: 'Randomize',
      sort: (r) => Number(r.randomize),
      render: (r) => yes(r.randomize),
    },
    {
      title: label('reduceOnly'),
      sort: (r) => Number(r.reduceOnly),
      render: (r) => yes(r.reduceOnly),
    },
    {
      title: label('creationTime'),
      sort: (r) => r.timestamp,
      render: (r) => time(r.timestamp),
    },
  ];
  if (active)
    columns.push({
      title: '',
      render: (r) => (
        <button
          className={action}
          disabled={!login || busy}
          onClick={() => run(() => cancelTwap({ coin: r.coin, twapId: r.id }))}
        >
          {label('terminate')}
        </button>
      ),
    });
  return (
    <CommonTable
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      initial={7}
      empty={active ? 'activeTwap' : 'twapHistory'}
      onRow={(r) => {
        if (r.fills.length) toggle(r);
      }}
      expanded={(r) => (expanded.includes(r.id) ? <Slices row={r} /> : null)}
    />
  );
}
export function Twap() {
  const { t } = useTranslation();
  const [tab, setTab] = useState('active');
  useRefresh(store((s) => s.fetchUserTwapSliceFills));
  const items = store((s) => s.twapSliceFills);
  const fillRows = useMemo(() => items.map((o) => o.fill), [items]);
  return (
    <>
      <div className="flex h-32 shrink-0 gap-16 px-12">
        {['active', 'history', 'fillHistory'].map((key) => (
          <button
            className={tabClass(key === tab)}
            onClick={() => setTab(key)}
            key={key}
          >
            {t('page.perpsPro.userInfo.' + key)}
          </button>
        ))}
      </div>
      {tab === 'fillHistory' ? (
        <FillsTable rows={fillRows} twap />
      ) : (
        <TwapRows key={tab} active={tab === 'active'} />
      )}
    </>
  );
}
