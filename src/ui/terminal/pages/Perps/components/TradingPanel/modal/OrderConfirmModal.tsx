import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { PerpsCheckbox, surface } from '../../common';
import { Spinner } from '../../modals/controls';
import { primary } from '../components/TradingButtons';
/** Colour treatment for a value cell. */
export type OrderConfirmTone = 'default' | 'up' | 'down';

export interface OrderConfirmRow {
  /** Stable key — labels can repeat across a section (e.g. two `Trigger` rows). */
  key: string;
  label: React.ReactNode;
  value: React.ReactNode;
  tone?: OrderConfirmTone;
  /** Renders label + value in medium weight (TWAP's `Total Size` row). */
  emphasize?: boolean;
}

export interface OrderConfirmSection {
  key: string;
  /** Heading above the rows (`TP/SL`, `Take Profit`, …). */
  heading?: string;
  rows: OrderConfirmRow[];
}

export interface OrderConfirmModalProps {
  /** Primary title, e.g. `BTC-USDC` or a standalone `Order Preview`. */
  title: React.ReactNode;
  /** Direction label rendered after the title in green/red. */
  titleSuffix?: { text: string; tone: Exclude<OrderConfirmTone, 'default'> };
  sections?: OrderConfirmSection[];
  /** Custom body, used by Scale for its order table. Replaces `sections`. */
  children?: React.ReactNode;
  /** Omit entirely to hide the opt-out row (Scale's confirmation is mandatory). */
  dontShowAgain?: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    text: string;
  };
  confirmText?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

function toneClass(tone?: OrderConfirmTone) {
  return tone === 'up'
    ? 'text-term-green-default'
    : tone === 'down'
    ? 'text-term-red-default'
    : 'text-term-title-1';
}
export function OrderConfirmModal({
  title,
  titleSuffix,
  sections,
  children,
  loading,
  onCancel,
  onConfirm,
  dontShowAgain,
  confirmText,
}: OrderConfirmModalProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="perps-confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!loading) onCancel();
      }}
      onClick={(e) => {
        if (!loading && e.target === e.currentTarget) {
          const rect = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          )
            onCancel();
        }
      }}
      className={cn(
        surface,
        'm-auto max-h-[calc(100dvh-32px)] max-w-[calc(100vw-32px)] overflow-auto p-0 text-term-body-14 backdrop:bg-term-mask',
        children ? 'w-[528px]' : 'w-[410px]'
      )}
    >
      <div className="flex items-center gap-8 px-20 py-16">
        <h2
          id="perps-confirm-title"
          className="text-term-subtitle-18 font-bold text-term-title-1"
        >
          {title}
        </h2>
        {titleSuffix && (
          <span className={cn('font-medium', toneClass(titleSuffix.tone))}>
            {titleSuffix.text}
          </span>
        )}
        <button
          aria-label={t('global.closeButton')}
          className="ml-auto grid h-24 w-24 place-items-center text-term-text-foot hover:text-term-title-1 disabled:opacity-40"
          disabled={loading}
          onClick={onCancel}
        >
          <RcIconCloseCC
            viewBox="0 0 20 20"
            className="block h-20 w-20 shrink-0"
          />
        </button>
      </div>
      {children ??
        sections?.map((section) => (
          <div
            key={section.key}
            className="grid gap-12 border-t border-solid border-term-line px-20 py-16"
          >
            {section.heading && (
              <h3 className="font-bold text-term-title-1">{section.heading}</h3>
            )}
            {section.rows.map((row) => (
              <div
                key={row.key}
                className={cn(
                  'flex items-center justify-between gap-12',
                  row.emphasize && 'font-medium'
                )}
              >
                <span className="text-term-text-foot">{row.label}</span>
                <span className={cn('text-right', toneClass(row.tone))}>
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        ))}
      <div className="grid gap-16 border-t border-solid border-term-line px-20 py-16">
        {children && dontShowAgain && (
          <button
            disabled={loading}
            onClick={onCancel}
            className="text-term-brand-default"
          >
            {t('global.back')}
          </button>
        )}
        {dontShowAgain && (
          <PerpsCheckbox
            disabled={loading}
            checked={dontShowAgain.checked}
            onChange={dontShowAgain.onChange}
            className="text-term-caption-1 text-term-text-foot"
          >
            {dontShowAgain.text}
          </PerpsCheckbox>
        )}
        <button className={primary} disabled={loading} onClick={onConfirm}>
          {loading && <Spinner />}
          {confirmText || t('global.confirm')}
        </button>
      </div>
    </dialog>
  );
}
