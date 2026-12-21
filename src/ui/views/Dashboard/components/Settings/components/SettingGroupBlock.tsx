import React from 'react';
import clsx from 'clsx';
import { Field } from 'ui/component';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { cn } from '@/ui/utils/cn';
import type { SettingGroup } from '../types';
import { SettingArrowIcon } from './SettingRowParts';

export const SettingGroupBlock = ({ group }: { group: SettingGroup }) => {
  return (
    // A group that follows another group gets the gap; the first one follows
    // the update card or rating prompt instead.
    <div className="[&+&]:mt-16">
      <div className="text-12 leading-[normal] font-normal text-r-neutral-foot">
        {group.label}
      </div>
      <div className="mt-8 bg-r-neutral-card-2 rounded-[6px]">
        {group.items.map((data, idx) => (
          <Field
            key={`item-${idx}`}
            leftIcon={
              <ThemeIcon
                src={data.leftIcon}
                className={cn('w-20 h-20', data.leftIconClassName)}
                style={data.leftIconStyle}
              />
            }
            rightIcon={data.rightIcon || <SettingArrowIcon />}
            onClick={data.onClick}
            className={clsx(
              'bg-r-neutral-card-2 px-16 py-0 my-0 min-h-[52px]',
              'text-14 leading-[16px] font-medium text-r-neutral-title-1',
              'border border-transparent hover:border-r-blue-default hover:bg-[rgba(134,151,255,0.2)]',
              // One rounded group; a hovered row is rounded on its own.
              'rounded-none first:rounded-t-[6px] last:rounded-b-[6px] hover:rounded-[6px]',
              data.className,
              !!data.description &&
                'h-[64px] pt-12 items-start [&>.field-slot]:flex-wrap [&>.field-slot]:overflow-visible'
            )}
          >
            {data.content}
            {data.description && (
              <p className="w-full mt-4 mb-0 text-12 leading-[14px] font-normal text-[#4b4d59] whitespace-nowrap">
                {data.description}
              </p>
            )}
          </Field>
        ))}
      </div>
    </div>
  );
};
