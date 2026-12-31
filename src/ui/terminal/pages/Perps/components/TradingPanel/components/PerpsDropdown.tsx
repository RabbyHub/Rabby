import React, { useRef, useState } from 'react';
import { Popover } from 'antd';
import { cn } from '@/ui/utils/cn';
import { surface, PerpsTooltip } from '../../common';
export const PERPS_DROPDOWN_TRIGGER_CLASS =
  'inline-flex h-24 cursor-pointer items-center gap-[3px] rounded-term-element border border-solid border-transparent px-6 text-term-title-1 hover:border-term-line';
export function PerpsDropdown({
  options,
  onSelect,
  children,
  placement = 'bottomRight',
  matchTriggerWidth = false,
  selectedKey,
}: {
  options: { key: string; label: React.ReactNode; title?: string }[];
  onSelect: (key: string) => void;
  children: React.ReactElement;
  placement?: 'bottomRight' | 'bottomLeft' | 'topRight' | 'topLeft';
  matchTriggerWidth?: boolean;
  selectedKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const [triggerWidth, setTriggerWidth] = useState<number>();
  const triggerRef = useRef<HTMLDivElement>(null);
  return (
    <Popover
      arrow={false}
      placement={placement}
      trigger="click"
      open={open}
      onOpenChange={(next) => {
        if (next && matchTriggerWidth && triggerRef.current) {
          setTriggerWidth(triggerRef.current.getBoundingClientRect().width);
        }
        setOpen(next);
      }}
      styles={
        matchTriggerWidth && triggerWidth
          ? { root: { width: triggerWidth } }
          : undefined
      }
      classNames={{ container: cn(surface, 'rounded-term-element p-6') }}
      content={
        <div className="grid gap-2">
          {options.map(({ key, label, title }) => (
            <PerpsTooltip key={key} title={title} placement="left">
              <button
                type="button"
                className={cn(
                  'w-full cursor-pointer rounded-[6px] px-10 py-8 text-left transition-colors hover:bg-term-card-bg-small hover:text-term-title-1',
                  selectedKey === key
                    ? 'bg-term-brand-1 font-medium text-term-title-1'
                    : 'text-term-text-body'
                )}
                onClick={() => {
                  setOpen(false);
                  onSelect(key);
                }}
              >
                {label}
              </button>
            </PerpsTooltip>
          ))}
        </div>
      }
    >
      {matchTriggerWidth ? (
        <div ref={triggerRef} className="min-w-0 flex-1">
          {children}
        </div>
      ) : (
        children
      )}
    </Popover>
  );
}
