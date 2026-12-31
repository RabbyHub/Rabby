import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RcIconCheckCC,
  RcIconCloseCC,
  RcIconSearchCC,
} from 'ui/assets/terminal';
import { ValuePlaceholder } from '../ValuePlaceholder';
import { TerminalDialog } from '../TerminalDialog';

type SelectorDialogProps<T> = {
  title: string;
  header?: React.ReactNode;
  closeLabel?: string;
  className?: string;
  placeholder: string;
  search: string;
  onSearch: (value: string) => void;
  onClose: () => void;
  onSelect: (value: T) => void;
  children: (select: (value: T) => void) => React.ReactNode;
};

export function SelectorOption({
  selected,
  disabled,
  onClick,
  children,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        data-option
        disabled={disabled}
        aria-current={selected}
        onClick={onClick}
        className="flex min-h-[52px] w-full items-center gap-12 rounded-term-element px-12 py-8 text-left transition-colors enabled:hover:bg-term-card-bg-small focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default disabled:opacity-60 aria-[current=true]:bg-term-brand-1 aria-[current=true]:enabled:hover:bg-term-brand-2"
      >
        {children}
        <span className="grid w-16 shrink-0 place-items-center text-term-brand-default">
          {selected && <RcIconCheckCC className="h-16 w-16" />}
        </span>
      </button>
    </li>
  );
}

export function SelectorLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex h-[52px] items-center gap-12 px-12">
          <ValuePlaceholder className="h-28 w-28 rounded-full" />
          <ValuePlaceholder className="w-[108px]" />
          <ValuePlaceholder className="ml-auto mr-28" />
        </div>
      ))}
    </div>
  );
}

export function SelectorStatus({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="status"
      className="flex h-full flex-col items-center justify-center gap-12 px-16 text-center text-term-text-body"
    >
      {children}
    </div>
  );
}

/** Mark the primary button of each row with data-option. Pin buttons and
 * other secondary actions stay in the Tab order, outside arrow navigation. */
export function SelectorDialog<T>({
  placeholder,
  search,
  onSearch,
  onSelect,
  className = 'h-[540px]',
  children,
  ...dialog
}: SelectorDialogProps<T>) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const change = (value: string) => {
    if (list.current) list.current.scrollTop = 0;
    onSearch(value);
  };

  const navigate = (event: React.KeyboardEvent) => {
    if (
      event.nativeEvent.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    const { key, target } = event;
    const fromSearch = target === input.current;
    if (
      !(target instanceof HTMLElement) ||
      (!fromSearch && !target.hasAttribute('data-option'))
    )
      return;
    if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
    const rows = Array.from(
      list.current!.querySelectorAll<HTMLButtonElement>(
        'button[data-option]:enabled'
      )
    );
    if (!rows.length) return;
    event.preventDefault();
    const down = key === 'ArrowDown';
    const index = fromSearch
      ? down
        ? 0
        : rows.length - 1
      : rows.findIndex((row) => row === target) + (down ? 1 : -1);
    (rows[index] ?? input.current)?.focus({ preventScroll: true });
    rows[index]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <TerminalDialog {...dialog} className={className}>
      {(close) => (
        <div className="flex min-h-0 flex-1 flex-col" onKeyDown={navigate}>
          <div
            ref={list}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 py-6"
          >
            {children((value) => close(() => onSelect(value)))}
          </div>
          <div className="shrink-0 border-t border-solid border-term-line px-14 py-10">
            <div className="flex h-[42px] items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 text-term-text-foot transition-colors focus-within:border-term-brand-default">
              <RcIconSearchCC className="h-16 w-16 shrink-0" />
              <input
                ref={input}
                data-initial-focus
                type="text"
                role="searchbox"
                autoComplete="off"
                value={search}
                onChange={(event) => change(event.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-full min-w-0 flex-1 bg-transparent text-term-body-14 text-term-title-1 outline-none placeholder:text-term-text-foot"
              />
              {search && (
                <button
                  type="button"
                  aria-label={t('global.Clear')}
                  onClick={() => {
                    change('');
                    input.current?.focus();
                  }}
                  className="grid h-24 w-24 place-items-center rounded-term-element hover:bg-term-card-bg-small hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default"
                >
                  <RcIconCloseCC className="h-16 w-16" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </TerminalDialog>
  );
}
