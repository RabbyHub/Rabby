import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../../store';
import {
  Coin,
  CommonTable,
  time,
  useRefresh,
  FundingTitle,
  signedUsd,
} from './CommonTable';
import { numberText, tone } from '../common';
import { formatPerpsCoin } from '../../utils';
import BigNumber from 'bignumber.js';
export function FundingHistory() {
  const { t } = useTranslation();
  const label = (key: string) => t('page.perpsPro.userInfo.tab.' + key);
  useRefresh(store((s) => s.fetchUserFunding));
  return (
    <CommonTable
      rows={store((s) => s.userFunding)}
      rowKey={(f) => f.coin + f.time}
      empty="fundingHistory"
      columns={[
        {
          title: label('time'),
          sort: (f) => f.time,
          render: (f) => time(f.time),
        },
        {
          title: label('coin'),
          sort: (f) => f.coin,
          render: (f) => <Coin coin={f.coin} />,
        },
        {
          title: label('size'),
          sort: (f) => Number(f.szi),
          render: (f) =>
            numberText(Math.abs(Number(f.szi)), 8) +
            ' ' +
            formatPerpsCoin(f.coin),
        },
        {
          title: label('side'),
          sort: (f) => Math.sign(Number(f.szi)),
          render: (f) => (
            <span className={tone(Number(f.szi))}>
              {t(Number(f.szi) >= 0 ? 'page.perps.long' : 'page.perps.short')}
            </span>
          ),
        },
        {
          title: <FundingTitle />,
          sort: (f) => Number(f.usdc),
          render: (f) => (
            <span className={tone(Number(f.usdc))}>
              {signedUsd(Number(f.usdc), 4)}
            </span>
          ),
        },
        {
          title: label('rate'),
          sort: (f) => Number(f.fundingRate),
          render: (f) =>
            new BigNumber(f.fundingRate).times(100).toFixed(5) + '%',
        },
      ]}
    />
  );
}
