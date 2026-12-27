import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';

export const DismissLock = React.createContext<
  ((locked: boolean) => void) | null
>(null);
export function PerpsDialog({
  title,
  children,
  dismissDisabled = false,
  onClose,
  customHeader = false,
  widthClass,
}: {
  title: string;
  children: React.ReactNode;
  dismissDisabled?: boolean;
  onClose: () => void;
  customHeader?: boolean;
  widthClass?: string;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const [locked, setLocked] = useState(false);
  const down = useRef(false);
  const disabled = dismissDisabled || locked;
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={cn(
        'm-auto max-h-[calc(100dvh-32px)] max-w-[calc(100vw-32px)] overflow-auto rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-body-14 text-term-title-1 backdrop:bg-term-mask',
        widthClass ?? (customHeader ? 'w-[480px]' : 'w-[410px]')
      )}
      onCancel={(e) => {
        e.preventDefault();
        if (!disabled) onClose();
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget && !disabled;
      }}
      onClick={(e) => {
        if (down.current && !disabled && e.target === e.currentTarget)
          onClose();
        down.current = false;
      }}
    >
      <div className="bg-term-card-bg-medium">
        {!customHeader && (
          <header className="flex min-h-[50px] items-center justify-between border-b border-solid border-term-line px-20">
            <h2 className="m-0 text-term-body-16 font-bold text-term-title-1">
              {title}
            </h2>
            <button
              aria-label={t('global.closeButton')}
              disabled={disabled}
              onClick={onClose}
              className="grid h-32 w-32 place-items-center text-term-text-foot hover:text-term-title-1 disabled:opacity-40"
            >
              <RcIconCloseCC
                viewBox="0 0 20 20"
                className="block h-20 w-20 shrink-0"
              />
            </button>
          </header>
        )}
        <DismissLock.Provider value={setLocked}>
          {children}
        </DismissLock.Provider>
      </div>
    </dialog>
  );
}
