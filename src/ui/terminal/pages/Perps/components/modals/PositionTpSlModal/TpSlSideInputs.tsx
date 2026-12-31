import { cn } from '@/ui/utils/cn';
import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ThousandsNativeInput } from '../../ThousandsNativeInput';
import type {
  TpSlInputMode,
  TpSlKind,
  TpSlSideView,
  TpSlTriggerError,
} from '../../../positionTpSl';
import { formatSignedValue } from './format';
import { TpSlSectionTitle } from './TpSlSectionTitle';

// 11px padding + the 1px focus/error border = Figma's 12px text inset.
const INPUT_BOX =
  'h-[40px] rounded-[6px] border border-solid bg-term-card-bg-input px-[11px] hover:border-term-brand-default focus-within:border-term-brand-default';

interface TpSlSideInputsProps {
  kind: TpSlKind;
  mode: TpSlInputMode;
  /** Which field the user typed in: the trigger, or the PnL / ROI target. */
  source: 'trigger' | 'mode';
  view: TpSlSideView;
  quoteAsset: string;
  /** `$62,040.56`, for the liquidation error copy. */
  liquidationPriceText: string;
  titleSize?: 'default' | 'large';
  titleExtra?: React.ReactNode;
  disabled?: boolean;
  onTriggerChange: (value: string) => void;
  onModeValueChange: (value: string) => void;
  onModeChange: (mode: TpSlInputMode) => void;
}

export const TpSlSideInputs: React.FC<TpSlSideInputsProps> = ({
  kind,
  mode,
  source,
  view,
  quoteAsset,
  liquidationPriceText,
  titleSize,
  titleExtra,
  disabled,
  onTriggerChange,
  onModeValueChange,
  onModeChange,
}) => {
  const { t } = useTranslation();
  const isTp = kind === 'takeProfit';
  const hasError = view.status === 'invalid';

  const getErrorText = (error: TpSlTriggerError | null) => {
    switch (error) {
      case 'triggerUnavailable':
        return isTp
          ? t('page.perpsPro.editTpSl.tpTriggerInvalid')
          : t('page.perpsPro.editTpSl.slTriggerInvalid');
      case 'invalidForMark':
        return t('page.perpsPro.positionTpSl.invalidTriggerForMark');
      case 'stopLossBelowLiquidation':
        return t('page.perpsPro.editTpSl.triggerHigherThanLiquidation', {
          price: liquidationPriceText,
        });
      case 'stopLossAboveLiquidation':
        return t('page.perpsPro.editTpSl.triggerLowerThanLiquidation', {
          price: liquidationPriceText,
        });
      case 'takeProfitBelowMark':
        return t('page.perpsDetail.PerpsAutoCloseModal.takeProfitTipsLong');
      case 'takeProfitAboveMark':
        return t('page.perpsDetail.PerpsAutoCloseModal.takeProfitTipsShort');
      case 'stopLossAboveMark':
        return t('page.perpsDetail.PerpsAutoCloseModal.stopLossTipsLong');
      case 'stopLossBelowMark':
        return t('page.perpsDetail.PerpsAutoCloseModal.stopLossTipsShort');
      default:
        return '';
    }
  };
  const errorText = getErrorText(view.error);

  const modeOptions: { value: TpSlInputMode; label: string; unit: string }[] = [
    {
      value: 'pnl',
      label: t('page.perpsPro.positionTpSl.pnl'),
      unit: quoteAsset,
    },
    { value: 'roi', label: t('page.perpsPro.positionTpSl.roi'), unit: '%' },
  ];
  const currentMode =
    modeOptions.find((option) => option.value === mode) || modeOptions[0];

  // A typed target takes its side's sign (as on mobile; the estimate below can
  // round to 0). A typed trigger shows the sign of the PnL it implies.
  const sign =
    source === 'trigger' && view.pnl && !view.pnl.isZero()
      ? view.pnl.gt(0)
        ? '+'
        : '-'
      : isTp
      ? '+'
      : '-';
  const showHint = view.status !== 'empty' && view.pnl && view.roi;

  return (
    <section className="flex flex-col gap-[12px]">
      <TpSlSectionTitle kind={kind} size={titleSize} extra={titleExtra} />
      <div className="flex gap-[8px]">
        <ThousandsNativeInput
          aria-label={isTp ? 'TP Trigger Price' : 'SL Trigger Price'}
          value={view.triggerPrice}
          inputMode="decimal"
          disabled={disabled}
          placeholder={
            isTp
              ? t('page.perpsPro.positionTpSl.tpTrigger')
              : t('page.perpsPro.positionTpSl.slTrigger')
          }
          onChange={(e) => onTriggerChange(e.target.value)}
          className={cn(
            INPUT_BOX,
            'min-w-0 flex-1 text-term-body-14 font-medium text-term-title-1 outline-none',
            'placeholder:font-normal placeholder:text-term-text-foot',
            hasError ? 'border-term-red-default' : 'border-term-line-card-sm'
          )}
        />
        <div
          className={cn(
            INPUT_BOX,
            'flex min-w-0 flex-1 items-center',
            hasError ? 'border-term-red-default' : 'border-term-line-card-sm'
          )}
        >
          {view.modeValue ? (
            <span className="shrink-0 text-term-body-14 text-term-title-1">
              {sign}
            </span>
          ) : null}
          <ThousandsNativeInput
            aria-label={(isTp ? 'TP ' : 'SL ') + currentMode.label}
            value={view.modeValue}
            inputMode="decimal"
            disabled={disabled}
            placeholder={currentMode.label}
            onChange={(e) => onModeValueChange(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-term-body-14 text-term-title-1 outline-none placeholder:text-term-text-foot"
          />
          <select
            aria-label={(isTp ? 'TP' : 'SL') + ' calculation'}
            className="ml-8 bg-term-bg-1 text-term-text-body [color-scheme:dark]"
            value={mode}
            disabled={disabled}
            onChange={(e) => onModeChange(e.target.value as TpSlInputMode)}
          >
            {modeOptions.map((o) => (
              <option
                className="bg-term-bg-1 text-term-text-body"
                key={o.value}
                value={o.value}
              >
                {o.value === mode ? currentMode.unit : o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {showHint || errorText ? (
        <div className="flex flex-col gap-[6px] text-term-caption-1">
          {showHint && view.pnl && view.roi ? (
            <div className="text-term-text-foot">
              <Trans
                i18nKey="page.perpsPro.positionTpSl.estimatedPnlHint"
                values={{
                  pnl: formatSignedValue(view.pnl),
                  quoteAsset,
                  roi: formatSignedValue(view.roi),
                }}
                components={{
                  value: (
                    <span
                      className={
                        view.pnl.gte(0)
                          ? 'text-term-green-default'
                          : 'text-term-red-default'
                      }
                    />
                  ),
                }}
              />
            </div>
          ) : null}
          {errorText ? (
            <div className="text-term-red-default">{errorText}</div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
