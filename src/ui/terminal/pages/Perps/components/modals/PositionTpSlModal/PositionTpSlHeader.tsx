import type { MarketData } from '../../../types';
import { splitNumberByStep } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ReactComponent as RcIconBackCC } from 'ui/assets/back-cc.svg';
import { ReactComponent as RcIconCloseCC } from 'ui/assets/component/close-cc.svg';
import { Pair } from '../../common';
import type { PositionFormatData } from './format';

const ICON_BUTTON =
  'flex h-[20px] w-[20px] items-center justify-center border-0 bg-transparent p-0 disabled:cursor-not-allowed disabled:opacity-50';

export const PositionTpSlTitleBar: React.FC<{
  title: string;
  onBack?: () => void;
  onClose: () => void;
  disabled?: boolean;
}> = ({ title, onBack, onClose, disabled }) => (
  <div className="grid h-[56px] shrink-0 grid-cols-[20px_1fr_20px] items-center gap-[16px] px-[20px]">
    {onBack ? (
      <button
        type="button"
        className={cn(ICON_BUTTON, 'text-term-title-1')}
        disabled={disabled}
        aria-label="Back"
        onClick={onBack}
      >
        <RcIconBackCC
          viewBox="0 0 20 20"
          className="shrink-0 h-[20px] w-[20px]"
        />
      </button>
    ) : (
      <span />
    )}
    <span className="truncate text-center text-term-title-20 font-medium text-term-title-1">
      {title}
    </span>
    <button
      type="button"
      className={cn(ICON_BUTTON, 'text-term-text-body')}
      disabled={disabled}
      aria-label="Close"
      onClick={onClose}
    >
      <RcIconCloseCC
        viewBox="0 0 20 20"
        className="shrink-0 h-[20px] w-[20px]"
      />
    </button>
  </div>
);

export const PositionTpSlPositionCard: React.FC<{
  position: PositionFormatData;
  marketData: MarketData;
  markPrice: number;
  /** `entryOnly`: the confirmation page's one-row card. */
  variant?: 'full' | 'entryOnly';
}> = ({ position, marketData, markPrice, variant = 'full' }) => {
  const { t } = useTranslation();
  const pxDecimals = marketData.pxDecimals ?? 2;
  const items = [
    {
      key: 'entry',
      label: t('page.perpsPro.positionTpSl.entryPrice'),
      value: splitNumberByStep(position.entryPx),
    },
    {
      key: 'mark',
      label: t('page.perpsPro.positionTpSl.markPrice'),
      value:
        markPrice > 0 ? splitNumberByStep(markPrice.toFixed(pxDecimals)) : '-',
    },
    {
      key: 'liq',
      label: t('page.perpsPro.positionTpSl.estLiqPrice'),
      value:
        Number(position.liquidationPx) > 0
          ? splitNumberByStep(position.liquidationPx)
          : '-',
    },
  ];

  return (
    <div
      className={cn(
        'flex flex-col rounded-[6px] bg-term-card-bg-large',
        variant === 'full' ? 'gap-[12px] p-[16px]' : 'gap-[8px] p-[16px]'
      )}
    >
      <div className="flex items-center gap-[6px]">
        <Pair coin={position.coin} market={marketData} />
        <span
          className={cn(
            'flex h-[16px] items-center rounded-[3px] px-[4px] text-term-tag-label font-medium text-term-title-1',
            position.direction === 'Long'
              ? 'bg-term-green-bg-2'
              : 'bg-term-red-bg-2'
          )}
        >
          {position.direction.toLowerCase()} {position.leverage}x
        </span>
      </div>
      {variant === 'full' ? (
        <div className="flex gap-[48px]">
          {items.map((item) => (
            <div
              key={item.key}
              className="flex min-w-0 flex-1 flex-col gap-[3px]"
            >
              <span className="text-term-caption-1 text-term-text-foot">
                {item.label}
              </span>
              <span className="text-term-caption-1 font-medium text-term-title-1">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <span className="text-term-caption-1 text-term-text-foot">
            {items[0].label}
          </span>
          <span className="text-term-caption-1 font-medium text-term-title-1">
            {items[0].value}
          </span>
        </div>
      )}
    </div>
  );
};
