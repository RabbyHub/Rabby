import React, { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGS } from 'consts';
import { RcIconCheckCC, RcIconLanguageCC } from 'ui/assets/terminal';
import { useSelectLanguage } from '../hooks/useSelectLanguage';

/** The same setting as the More page's language list, in the conversation. */
export const LanguageMenu = ({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  /** Of the button. */
  className?: string;
}) => {
  const { t } = useTranslation();
  const { locale, saving, select } = useSelectLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const label = t('page.terminal.more.language');

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onToggle(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, onToggle]);

  return (
    <div ref={rootRef} className="contents">
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={className}
        onClick={() => onToggle(!open)}
      >
        <RcIconLanguageCC className="h-18 w-18" />
      </button>
      {open && (
        <div
          id={menuId}
          role="group"
          aria-label={label}
          className="absolute top-[48px] right-12 z-10 flex max-h-[320px] w-[208px] cursor-default flex-col overflow-y-auto overscroll-contain rounded-term-card border border-solid border-term-brand-disable bg-term-bg-1 p-6 shadow-[0_18px_48px_var(--term-mask)]"
        >
          {LANGS.map(({ code, name }) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={code === locale}
              disabled={saving}
              className="flex min-h-[36px] w-full shrink-0 cursor-pointer items-center justify-between gap-8 rounded-term-element border-0 bg-transparent px-10 py-6 text-left font-term text-term-body-14 font-medium text-term-text-body outline-none hover:bg-term-card-bg-medium focus-visible:bg-term-card-bg-medium disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:text-term-title-1"
              onClick={() => void select(code).then(() => onToggle(false))}
            >
              {name}
              {code === locale && (
                <RcIconCheckCC className="h-16 w-16 shrink-0 text-term-brand-default" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
