import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { AskingContext } from '../../feedback/AskingContext';
import styles from './TerminalDialog.module.css';

type Close = (afterClose?: () => void) => void;

type TerminalDialogProps = {
  title: string;
  header?: React.ReactNode;
  className?: string;
  closeLabel?: string;
  onClose: () => void;
  children: React.ReactNode | ((close: Close) => React.ReactNode);
};

/**
 * Mount while open. The native top layer keeps the page inert and restores
 * focus before a selection can open another dialog. Unmounting the owner
 * (e.g. a wallet lock) cancels any choice still waiting for the exit motion.
 */
export function TerminalDialog({
  title,
  header,
  closeLabel,
  className,
  onClose,
  children,
}: TerminalDialogProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const backdropDown = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => dialog.close();
  }, []);

  const close: Close = async (afterClose) => {
    const dialog = ref.current;
    if (!dialog?.open || dialog.dataset.closing) return;
    dialog.dataset.closing = 'true';
    // No animations to wait for with reduced motion. Also handle cancellation
    // if the OS preference changes while the dialog is closing.
    const animations = dialog.getAnimations();
    if (animations.length)
      await Promise.allSettled(animations.map((a) => a.finished));
    if (!dialog.open || ref.current !== dialog) return;
    dialog.close();
    onClose();
    afterClose?.();
  };

  const label = closeLabel || t('global.closeButton');
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onPointerDown={(event) => {
        backdropDown.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropDown.current && event.target === event.currentTarget)
          close();
        backdropDown.current = false;
      }}
      className={cn(
        styles.dialog,
        'm-auto w-[410px] max-w-[calc(100vw-32px)] max-h-[calc(100dvh-32px)] overflow-hidden rounded-[16px] border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-body-14 text-term-title-1 backdrop:bg-term-mask',
        className
      )}
    >
      <div className="flex h-full max-h-[calc(100dvh-34px)] flex-col bg-term-card-bg-medium">
        <header className="flex min-h-[50px] shrink-0 items-center justify-between gap-12 border-b border-solid border-term-line pr-12 pl-18">
          {header ?? (
            <h2 className="py-12 text-term-body-16 font-bold text-term-title-1">
              {title}
            </h2>
          )}
          <button
            type="button"
            onClick={() => close()}
            aria-label={label}
            title={label}
            className="grid h-32 w-32 shrink-0 place-items-center rounded-term-element text-term-text-foot transition-colors hover:bg-term-card-bg-small hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </header>
        <AskingContext.Provider value={false}>
          {typeof children === 'function' ? children(close) : children}
        </AskingContext.Provider>
      </div>
    </dialog>
  );
}
