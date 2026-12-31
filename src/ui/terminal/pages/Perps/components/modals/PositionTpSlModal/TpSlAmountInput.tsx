import { ReactComponent as SwitchUnit } from '@/ui/assets/perps/IconSwitchCC.svg';
import { cn } from '@/ui/utils/cn';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { TerminalPerpsSlider } from '../../TerminalPerpsSlider';
import { ThousandsNativeInput } from '../../ThousandsNativeInput';

const MARKS = { 0: ' ', 25: ' ', 50: ' ', 75: ' ', 100: ' ' };

interface TpSlAmountInputProps {
  source: 'slider' | 'manual';
  percent: number;
  /** Size the slider selects, formatted in the active unit. */
  sliderAmountText: string;
  inputValue: string;
  unitLabel: string;
  onSwitch: () => void;
  /** Whole position, formatted in the active unit. */
  positionAmountText: string;
  titleSize?: 'default' | 'large';
  disabled?: boolean;
  hasError?: boolean;
  /** Shown under the input in red; also turns the border red. */
  errorText?: string;
  /** Focus the manual input on mount (after switching from the slider). */
  autoFocusInput?: boolean;
  onBeginManual: () => void;
  onInputChange: (value: string) => void;
  onPercentChange: (percent: number) => void;
}

export const TpSlAmountInput: React.FC<TpSlAmountInputProps> = ({
  source,
  percent,
  sliderAmountText,
  inputValue,
  unitLabel,
  onSwitch,
  positionAmountText,
  titleSize = 'default',
  disabled,
  hasError,
  errorText,
  autoFocusInput,
  onBeginManual,
  onInputChange,
  onPercentChange,
}) => {
  const { t } = useTranslation();
  const sliderText = `${percent}% (${
    percent === 100 ? '' : '≈'
  }${sliderAmountText})`;

  return (
    <section className="flex flex-col gap-[12px]">
      <div
        className={cn(
          'font-medium text-term-title-1',
          titleSize === 'large' ? 'text-term-body-16' : 'text-term-body-14'
        )}
      >
        {t('page.perpsPro.positionTpSl.amount')}
      </div>
      <div
        className={cn(
          'flex h-[40px] items-center gap-[8px] rounded-[6px] border border-solid bg-term-card-bg-input px-[11px]',
          'hover:border-term-brand-default focus-within:border-term-brand-default',
          hasError || errorText
            ? 'border-term-red-default'
            : 'border-term-line-card-sm'
        )}
      >
        {source === 'slider' ? (
          // Display-only while the slider drives the amount; clicking or typing
          // hands control to typing (the slider drops to 0, per the PRD). Focus
          // alone (e.g. Tab) must not switch modes.
          <input
            type="text"
            readOnly
            aria-label="Partial amount"
            value={sliderText}
            disabled={disabled}
            onMouseDown={(e) => {
              // This input is swapped for the editable one (which autofocuses)
              // during this mousedown; without preventDefault the browser's
              // default focus targets the removed element and blurs the new one.
              e.preventDefault();
              onBeginManual();
            }}
            onKeyDown={(e) => {
              if (
                e.key.length === 1 ||
                e.key === 'Backspace' ||
                e.key === 'Delete'
              ) {
                onBeginManual();
              }
            }}
            className="min-w-0 flex-1 cursor-text border-0 bg-transparent p-0 text-term-body-14 text-term-title-1 outline-none"
          />
        ) : (
          <ThousandsNativeInput
            autoFocus={autoFocusInput}
            aria-label="Partial amount"
            value={inputValue}
            inputMode="decimal"
            disabled={disabled}
            onChange={(e) => onInputChange(e.target.value)}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-term-body-14 text-term-title-1 outline-none"
          />
        )}
        <span className="shrink-0 text-term-body-14 text-term-title-1">
          <button
            className="inline-flex items-center gap-4 align-middle"
            aria-label="Switch amount unit"
            disabled={disabled}
            onClick={onSwitch}
          >
            {unitLabel}{' '}
            <SwitchUnit viewBox="0 0 12 12" className="h-12 w-12 shrink-0" />
          </button>
        </span>
      </div>
      {errorText ? (
        <div className="-mt-[4px] text-term-caption-1 text-term-red-default">
          {errorText}
        </div>
      ) : null}
      <div className="flex flex-col gap-[6px]">
        {/* Figma: the rail is inset 4px each side so the 8px end marks sit
            inside the row instead of overhanging it. */}
        <div className="px-[4px]">
          <TerminalPerpsSlider
            min={0}
            max={100}
            step={1}
            marks={MARKS}
            value={source === 'slider' ? percent : 0}
            disabled={disabled}
            onChange={(value: number) => onPercentChange(value)}
          />
        </div>
        <div className="text-term-caption-1 text-term-text-foot">
          {t('page.perpsPro.positionTpSl.positionAmount', {
            amount: positionAmountText,
            unit: unitLabel,
          })}
        </div>
      </div>
    </section>
  );
};
