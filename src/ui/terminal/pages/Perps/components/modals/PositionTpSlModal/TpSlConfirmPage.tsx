import type { MarketData } from '../../../types';
import { useTerminalPerpsStore as store } from '../../../store';
import { splitNumberByStep } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { PositionFormatData } from './format';
import { TpSlCommand, formatTpSlAmount } from '../../../positionTpSl';
import { resolveTriggerComparator } from '../../../utils';
import {
  formatSignedValue,
  formatSizeRatio,
  getAmountUnitLabel,
} from './format';
import { PositionTpSlPositionCard } from './PositionTpSlHeader';
import { TpSlSectionTitle } from './TpSlSectionTitle';

const ConfirmRow: React.FC<{
  label: string;
  value: string;
  tone?: 'up' | 'down';
}> = ({ label, value, tone }) => (
  <div className="flex items-center justify-between gap-[12px] text-term-body-14">
    <span className="shrink-0 text-term-text-foot">{label}</span>
    <span
      className={cn(
        'text-right',
        tone === 'up'
          ? 'text-term-green-default'
          : tone === 'down'
          ? 'text-term-red-default'
          : 'text-term-title-1'
      )}
    >
      {value}
    </span>
  </div>
);

interface TpSlConfirmPageProps {
  command: TpSlCommand;
  position: PositionFormatData;
  marketData: MarketData;
  markPrice: number;
}

export const TpSlConfirmPage: React.FC<TpSlConfirmPageProps> = ({
  command,
  position,
  marketData,
  markPrice,
}) => {
  const { t } = useTranslation();
  const unit = store((s) => s.sizeDisplayUnit);

  const szDecimals = marketData.szDecimals ?? 5;
  const quoteAsset = marketData.quoteAsset || 'USDC';
  const unitLabel = getAmountUnitLabel(unit, position.coin, quoteAsset);
  const isLong = position.direction === 'Long';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-[20px] pt-[12px] pb-[24px]">
        <div className="flex flex-col gap-[24px]">
          <PositionTpSlPositionCard
            position={position}
            marketData={marketData}
            markPrice={markPrice}
            variant="entryOnly"
          />
          {command.legs.map((leg) => (
            <section
              key={leg.kind}
              className={cn(
                'flex flex-col gap-[12px]',
                command.scope === 'partial' && 'px-[10px]'
              )}
            >
              <TpSlSectionTitle kind={leg.kind} size="large" />
              <ConfirmRow
                label={t('page.perpsPro.positionTpSl.triggerPrice')}
                value={`${resolveTriggerComparator(
                  isLong,
                  leg.kind === 'takeProfit'
                )}${splitNumberByStep(leg.triggerPrice)} ${quoteAsset}`}
              />
              {leg.size ? (
                <ConfirmRow
                  label={t('page.perpsPro.positionTpSl.volume')}
                  value={`${splitNumberByStep(
                    formatTpSlAmount({
                      unit,
                      size: leg.size,
                      markPrice,
                      szDecimals,
                    })
                  )} ${unitLabel} (${formatSizeRatio(
                    leg.size,
                    position.size
                  )})`}
                />
              ) : null}
              <ConfirmRow
                label={t('page.perpsPro.positionTpSl.estimatedPnl')}
                value={
                  leg.pnl ? `${formatSignedValue(leg.pnl)} ${quoteAsset}` : '-'
                }
                tone={leg.pnl ? (leg.pnl.gte(0) ? 'up' : 'down') : undefined}
              />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
