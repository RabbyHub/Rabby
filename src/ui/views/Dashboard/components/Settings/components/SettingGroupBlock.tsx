import React from 'react';
import clsx from 'clsx';
import { Field } from 'ui/component';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import type { SettingGroup } from '../types';
import { SettingArrowIcon } from './SettingRowParts';

export const SettingGroupBlock = ({ group }: { group: SettingGroup }) => {
  return (
    <div className="setting-block">
      <div className="setting-title">{group.label}</div>
      <div className="setting-items">
        {group.items.map((data, idx) => (
          <Field
            key={`item-${idx}`}
            leftIcon={
              <ThemeIcon
                src={data.leftIcon}
                className={clsx('icon', data.leftIconClassName)}
                style={data.leftIconStyle}
              />
            }
            rightIcon={data.rightIcon || <SettingArrowIcon />}
            onClick={data.onClick}
            className={clsx(
              'bg-r-neutral-card-2 px-16 py-0 min-h-[52px] hover:bg-[rgba(134,151,255,0.2)]',
              // One rounded group; a hovered row is rounded on its own.
              'rounded-none first:rounded-t-[6px] last:rounded-b-[6px] hover:rounded-[6px]',
              data.className,
              data.description &&
                'has-desc pt-12 items-start [&>.field-slot]:overflow-visible'
            )}
          >
            {data.content}
            {data.description && <p className="desc">{data.description}</p>}
          </Field>
        ))}
      </div>
    </div>
  );
};
