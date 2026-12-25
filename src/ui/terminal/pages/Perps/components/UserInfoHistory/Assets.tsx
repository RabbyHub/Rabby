import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTerminalPerpsStore as store } from '../../store';
import BigNumber from 'bignumber.js';
import {
  ALL_PERPS_QUOTE_ASSETS,
  PerpsQuoteAsset,
} from '@/utils/perps/quoteAsset';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { action, CommonTable } from './CommonTable';
const PERPS_LOW_BALANCE_THRESHOLD = 0.1;
const getSpotBalanceKey = (asset: PerpsQuoteAsset) =>
  asset === 'USDT' ? 'USDT0' : asset;

export function Assets() {
  const { t } = useTranslation();
  const { openPerpsPopup } = usePerpsNav();
  const userAbstraction = store((s) => s.userAbstraction),
    spotState = store((s) => s.spotState),
    clearinghouseState = store((s) => s.clearinghouseState);
  const manual =
    userAbstraction !== 'unifiedAccount' &&
    userAbstraction !== 'portfolioMargin';
  type AssetRow = {
    key: string;
    label: string;
    coin: PerpsQuoteAsset;
    total: number;
    available: number;
    actionType: 'swap' | 'transfer-to-perps' | 'none';
  };
  const balancesMap = spotState?.balancesMap ?? {};
  const assetRows: AssetRow[] = manual
    ? (() => {
        const spotUsdc = balancesMap[getSpotBalanceKey('USDC')];
        const perpsWithdrawable = Number(clearinghouseState?.withdrawable || 0);
        const perpsTotal =
          Number(clearinghouseState?.marginSummary?.accountValue || 0) ||
          perpsWithdrawable;
        return [
          {
            key: 'usdc-spot',
            label: t('page.perpsPro.userInfo.assets.usdcSpot'),
            coin: 'USDC',
            total: Number(spotUsdc?.total || 0),
            available: Number(spotUsdc?.available || 0),
            actionType: 'transfer-to-perps',
          },
          {
            key: 'usdc-perps',
            label: t('page.perpsPro.userInfo.assets.usdcPerps'),
            coin: 'USDC',
            total: perpsTotal,
            available: perpsWithdrawable,
            actionType: 'none',
          },
        ];
      })()
    : ALL_PERPS_QUOTE_ASSETS.map((coin) => {
        const b = balancesMap[getSpotBalanceKey(coin)];
        return {
          key: coin,
          label: coin,
          coin,
          total: Number(b?.total || 0),
          available: Number(b?.available || 0),
          actionType: 'swap' as const,
        };
      });

  const label = (key: string) =>
    t('page.perpsPro.userInfo.assets.column' + key);
  return (
    <CommonTable
      rows={assetRows}
      rowKey={(r) => r.key}
      empty="assets"
      initial={1}
      columns={[
        {
          title: label('Asset'),
          sort: (r) => r.label,
          render: (r) => <span className="text-term-title-1">{r.label}</span>,
        },
        {
          title: label('Total'),
          sort: (r) => r.total,
          render: (r) => new BigNumber(r.total).toFixed(2) + ' ' + r.coin,
        },
        {
          title: label('Available'),
          sort: (r) => r.available,
          render: (r) => (
            <span
              className={
                r.available < PERPS_LOW_BALANCE_THRESHOLD
                  ? 'text-term-text-foot'
                  : undefined
              }
            >
              {new BigNumber(r.available).toFixed(2)} {r.coin}
            </span>
          ),
        },
        {
          title: label('Action'),
          render: (item) =>
            item.actionType === 'none' ? null : (
              <button
                type="button"
                className={action}
                onClick={() => {
                  if (item.actionType === 'transfer-to-perps') {
                    openPerpsPopup('transfer-to-perps');
                  } else {
                    openPerpsPopup(
                      'swap',
                      item.coin === 'USDC'
                        ? { source: 'USDC' }
                        : { target: item.coin }
                    );
                  }
                }}
              >
                {item.actionType === 'transfer-to-perps'
                  ? t('page.perpsPro.userInfo.assets.transferToPerps')
                  : t('page.perpsPro.userInfo.assets.swapStablecoins')}
              </button>
            ),
        },
      ]}
    />
  );
}
