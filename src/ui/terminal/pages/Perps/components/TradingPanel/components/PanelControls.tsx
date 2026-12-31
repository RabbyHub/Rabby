import React, { useRef } from 'react';
import { cn } from '@/ui/utils/cn';
import { field, PerpsTooltip, PerpsCheckbox as Checkbox } from '../../common';
import { useThousandsCore } from '../hooks/useThousandsInput';

type InputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'prefix'
> & { prefix?: React.ReactNode; suffix?: React.ReactNode };
export function PanelInput({
  value,
  onChange,
  prefix,
  suffix,
  className,
  ...props
}: InputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const { displayValue, handleChange } = useThousandsCore(
    value,
    onChange,
    () => ref.current
  );
  return (
    <div
      className={cn(
        field,
        'flex h-[40px] w-full items-center gap-6 rounded-term-element text-term-body-14',
        className
      )}
    >
      {prefix}
      <input
        ref={ref}
        inputMode="decimal"
        placeholder="0"
        {...props}
        className="min-w-0 flex-1 bg-transparent text-term-title-1 outline-none placeholder:text-term-text-sec"
        value={displayValue}
        onChange={handleChange}
      />
      {suffix}
    </div>
  );
}
export function PerpsCheckbox({
  checked,
  onChange,
  title,
  tooltipText,
  disabled,
  variant,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  tooltipText?: string;
  disabled?: boolean;
  variant?: 'radio';
}) {
  if (variant === 'radio')
    return (
      <label className="inline-flex cursor-pointer select-none items-center gap-6 text-term-caption-1 text-term-title-1">
        <input
          type="radio"
          name="scale-direction"
          checked={checked}
          className="peer sr-only"
          onChange={() => onChange(true)}
        />
        <span
          aria-hidden="true"
          className={cn(
            'grid h-[14px] w-[14px] shrink-0 place-items-center rounded-full border border-solid transition-colors peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-term-brand-default',
            checked ? 'border-term-brand-default' : 'border-term-text-foot'
          )}
        >
          {checked && (
            <span className="h-[6px] w-[6px] rounded-full bg-term-brand-default" />
          )}
        </span>
        {title}
      </label>
    );
  const label = (
    <span
      className={
        tooltipText
          ? 'underline decoration-dashed underline-offset-2'
          : undefined
      }
    >
      {title}
    </span>
  );
  return (
    <Checkbox
      checked={checked}
      onChange={onChange}
      disabled={disabled}
      className="w-fit"
    >
      {tooltipText ? (
        <PerpsTooltip title={tooltipText}>{label}</PerpsTooltip>
      ) : (
        label
      )}
    </Checkbox>
  );
}
