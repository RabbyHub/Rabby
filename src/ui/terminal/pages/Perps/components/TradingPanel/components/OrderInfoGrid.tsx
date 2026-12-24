import React from 'react';
import { OrderSideInfo, SizeDisplayUnit } from '../../../types';
import { formatPerpsCoin } from '../../../utils';
import { useTranslation } from 'react-i18next';
import { splitNumberByStep } from '@/ui/utils';
import BigNumber from 'bignumber.js';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';

interface OrderInfoGridProps {
  buy: OrderSideInfo;
  sell: OrderSideInfo;
  displayUnit: SizeDisplayUnit;
  selectedCoin: string;
  reduceOnly?: boolean;
  hideLiqPrice?: boolean;
  quoteAsset: PerpsQuoteAsset;
  price?: number | string;
}

export const OrderInfoGrid: React.FC<OrderInfoGridProps> = ({
  buy,
  sell,
  displayUnit,
  selectedCoin,
  reduceOnly,
  hideLiqPrice,
  price,
  quoteAsset,
}) => {
  const { t } = useTranslation();

  const formatMax = (max: string) => {
    if (displayUnit === 'usd' && price && Number(max) > 0) {
      return `${splitNumberByStep(
        new BigNumber(max).multipliedBy(price).toFixed(2)
      )} ${quoteAsset}`;
    }
    return `${max} ${formatPerpsCoin(selectedCoin)}`;
  };

  return (
    <div className="space-y-[6px]">
      {/* Liq. Price row (hidden when reduceOnly) */}
      {!reduceOnly && !hideLiqPrice && (
        <div className="flex items-baseline justify-between gap-x-[8px]">
          <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-[4px] gap-y-[2px]">
            <span className="text-term-text-foot text-term-caption-1 whitespace-nowrap shrink-0">
              {t('page.perpsDetail.PerpsEditMarginPopup.liqPrice')}
            </span>
            <span className="text-term-text-body text-term-caption-1">
              {buy.liqPrice || '-'}
            </span>
          </div>
          <div className="flex-1 min-w-0 flex flex-wrap items-baseline justify-end gap-x-[4px] gap-y-[2px]">
            <span className="text-term-text-foot text-term-caption-1 whitespace-nowrap shrink-0">
              {t('page.perpsDetail.PerpsEditMarginPopup.liqPrice')}
            </span>
            <span className="text-term-text-body text-term-caption-1">
              {sell.liqPrice || '-'}
            </span>
          </div>
        </div>
      )}

      {/* Cost row */}
      <div className="flex items-baseline justify-between gap-x-[8px]">
        <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-[4px] gap-y-[2px]">
          <span className="text-term-text-foot text-term-caption-1 whitespace-nowrap shrink-0">
            {t('page.perpsPro.tradingPanel.cost')}
          </span>
          <span className="text-term-text-body text-term-caption-1">
            {buy.cost}
          </span>
        </div>
        <div className="flex-1 min-w-0 flex flex-wrap items-baseline justify-end gap-x-[4px] gap-y-[2px]">
          <span className="text-term-text-foot text-term-caption-1 whitespace-nowrap shrink-0">
            {t('page.perpsPro.tradingPanel.cost')}
          </span>
          <span className="text-term-text-body text-term-caption-1">
            {sell.cost}
          </span>
        </div>
      </div>

      {/* Max row */}
      <div className="flex items-baseline justify-between gap-x-[8px]">
        <div className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-[4px] gap-y-[2px]">
          <span className="text-term-text-foot text-term-caption-1 whitespace-nowrap shrink-0">
            {t('page.perpsPro.tradingPanel.max')}
          </span>
          <span className="text-term-text-body text-term-caption-1">
            {formatMax(buy.max)}
          </span>
        </div>
        <div className="flex-1 min-w-0 flex flex-wrap items-baseline justify-end gap-x-[4px] gap-y-[2px]">
          <span className="text-term-text-foot text-term-caption-1 whitespace-nowrap shrink-0">
            {t('page.perpsPro.tradingPanel.max')}
          </span>
          <span className="text-term-text-body text-term-caption-1">
            {formatMax(sell.max)}
          </span>
        </div>
      </div>
    </div>
  );
};
