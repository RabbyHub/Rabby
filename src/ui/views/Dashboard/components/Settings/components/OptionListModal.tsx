import React from 'react';
import { PageHeader } from 'ui/component';
import IconCheck from 'ui/assets/check-2.svg';
import { cn } from '@/ui/utils/cn';
import { useDelayedVisible } from '../hooks/useDelayedVisible';
import { SlidePanel } from './SlidePanel';

const OPTION_CLASS_NAME = cn(
  'flex items-center h-[52px] px-[15px] py-[17px] mb-12 rounded-[6px] cursor-pointer',
  'bg-r-neutral-card-2 border border-transparent',
  'text-14 leading-[16px] font-medium text-r-neutral-title-1',
  'hover:bg-[rgba(134,151,255,0.2)] hover:border-r-blue-default'
);

export type OptionListItem<T extends React.Key> = {
  value: T;
  label: React.ReactNode;
};

/**
 * Single-choice list that slides over the settings list (auto-lock time,
 * language, theme mode). Picking an option applies it and closes the panel.
 */
export const OptionListModal = <T extends React.Key>({
  visible,
  title,
  options,
  value,
  onSelect,
  onFinish,
  onCancel,
  className,
}: {
  visible: boolean;
  title: React.ReactNode;
  options: OptionListItem<T>[];
  value: T;
  onSelect(value: T): void;
  onFinish(): void;
  onCancel(): void;
  /** Merged over the panel's own classes; it has no bottom padding by default. */
  className?: string;
}) => {
  const { isVisible, hideThen } = useDelayedVisible(visible);

  const handleCancel = () => {
    hideThen(onCancel);
  };

  const handleSelect = (next: T) => {
    onSelect(next);
    hideThen(onFinish);
  };

  return (
    <SlidePanel
      visible={visible}
      show={isVisible}
      className={cn('pb-0', className)}
    >
      <PageHeader
        forceShowBack
        onBack={handleCancel}
        className="pt-0 mb-[28px]"
      >
        {title}
      </PageHeader>
      <div className="overflow-auto max-h-[calc(100%-48px)]">
        {options.map((item) => {
          return (
            <div
              className={OPTION_CLASS_NAME}
              key={item.value}
              onClick={() => {
                handleSelect(item.value);
              }}
            >
              {item.label}
              {value === item.value && (
                <img src={IconCheck} alt="" className="ml-auto w-16 h-16" />
              )}
            </div>
          );
        })}
      </div>
    </SlidePanel>
  );
};
