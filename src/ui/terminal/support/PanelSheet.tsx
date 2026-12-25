import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { iconButtonClassName } from './classNames';
import styles from './PanelSheet.module.css';

/** Puts the sheet away, with what was picked from it, if anything. */
export type CloseSheet<T> = (picked?: T) => void;

/**
 * A sheet that rises from the foot of the conversation and covers only it:
 * the page behind stays in use. Escape, the close button and a click beside
 * the sheet put it away. It goes down before it is taken away, unless the
 * system asks for less motion.
 */
export function PanelSheet<T = never>({
  title,
  action,
  onClose,
  children,
}: {
  title: string;
  /** In the header, before the close button. */
  action?: (close: CloseSheet<T>) => React.ReactNode;
  /** Called once it is put away, with what was picked from it, if anything. */
  onClose: (picked?: T) => void;
  children: (close: CloseSheet<T>) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);

  const close = async (picked?: T) => {
    const root = rootRef.current;
    if (!root || root.dataset.closing) return;
    root.dataset.closing = 'true';
    // With reduced motion there is nothing to wait for.
    await Promise.allSettled(
      root
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished)
    );
    // Taken away meanwhile, as when the wallet locks: nothing is picked.
    if (rootRef.current !== root) return;
    onClose(picked);
  };
  const closeSheet: CloseSheet<T> = (picked) => void close(picked);

  return (
    <div
      ref={rootRef}
      className={cn(
        styles.root,
        'absolute inset-0 z-20 flex flex-col justify-end'
      )}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        // Puts the sheet away, and not the conversation around it.
        event.stopPropagation();
        closeSheet();
      }}
    >
      <div
        aria-hidden="true"
        className={cn(styles.scrim, 'absolute inset-0 bg-term-mask')}
        onClick={() => closeSheet()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          styles.sheet,
          'relative flex h-[78%] flex-col overflow-hidden rounded-t-[16px] border-0 border-t border-solid border-term-line-card-sm bg-term-bg-1'
        )}
      >
        <div className="flex min-h-0 flex-1 flex-col bg-term-card-bg-medium">
          <header className="flex h-[48px] shrink-0 items-center gap-12 pr-12 pl-16">
            <h3 className="m-0 mr-auto text-term-body-16 font-bold text-term-title-1">
              {title}
            </h3>
            {action?.(closeSheet)}
            <button
              type="button"
              aria-label={t('page.terminal.support.close')}
              title={t('page.terminal.support.close')}
              className={iconButtonClassName}
              onClick={() => closeSheet()}
            >
              <RcIconCloseCC className="h-16 w-16" />
            </button>
          </header>
          {children(closeSheet)}
        </div>
      </div>
    </div>
  );
}
