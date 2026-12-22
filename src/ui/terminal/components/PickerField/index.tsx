import React from 'react';
import { InfoTooltip } from '../InfoTooltip';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';

export function PickerField({
  label,
  hint,
  canChoose,
  open,
  busy,
  title,
  onOpen,
  children,
}: {
  label: string;
  hint?: React.ComponentProps<typeof InfoTooltip>;
  canChoose: boolean;
  open: boolean;
  busy: boolean;
  title?: string;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-8 flex items-center gap-4 text-term-caption-1 text-term-text-body">
        {label}
        {hint && <InfoTooltip {...hint} />}
      </div>
      <button
        type="button"
        aria-haspopup={canChoose ? 'dialog' : undefined}
        aria-expanded={canChoose ? open : undefined}
        disabled={busy || !canChoose}
        title={title}
        onClick={onOpen}
        className="flex min-h-[54px] w-full items-center justify-between gap-12 rounded-term-element border border-solid border-term-line-card-sm px-12 py-8 enabled:hover:bg-term-card-bg-small focus-visible:outline-2 focus-visible:outline-term-brand-default aria-expanded:border-term-brand-default"
      >
        {children}
        {canChoose && (
          <img
            className="h-14 w-14 shrink-0 rotate-90"
            src={IconChevron}
            alt=""
          />
        )}
      </button>
    </div>
  );
}
