import React from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { iconButtonClassName, noteClassName } from '../classNames';
import { recordQuestions } from '../questions';
import type { SupportQuestion } from '../questions';
import type { RecordOption } from '.';
import { RecordTag } from './RecordSummary';

const key = 'page.terminal.support';

/**
 * What the wallet did last, over the input. A card shows the question it
 * asks: one click sends the record with that question. Nothing is sent
 * before the click, and a card can be put away.
 */
export const RecentRecords = ({
  options,
  disabled,
  onAsk,
  onDismiss,
}: {
  options: RecordOption[];
  disabled?: boolean;
  onAsk: (option: RecordOption, question: SupportQuestion) => void;
  onDismiss: (option: RecordOption) => void;
}) => {
  const { t } = useTranslation();
  if (!options.length) return null;

  return (
    <div
      className={cn(
        'grid gap-8',
        options.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
      )}
    >
      {options.map((option) => {
        const { record } = option;
        const [question] = recordQuestions(record);
        const details = [
          record.amounts.join('  '),
          record.chain,
          record.protocol,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <div key={option.key} className="relative min-w-0">
            <button
              type="button"
              disabled={disabled}
              className="flex h-full w-full cursor-pointer flex-col gap-4 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small py-8 pr-28 pl-10 text-left font-term outline-none hover:border-term-brand-disable focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => onAsk(option, question)}
            >
              <span className={noteClassName}>
                {t(
                  record.kind === 'signature'
                    ? `${key}.recent.signature`
                    : `${key}.recent.transaction`
                )}
              </span>
              <span className="flex w-full min-w-0 items-center gap-6">
                <span className="truncate text-term-body-14 font-medium text-term-title-1">
                  {record.title}
                </span>
                <RecordTag record={record} />
              </span>
              {details && (
                <span className="w-full truncate text-term-caption-1 font-normal text-term-text-foot tabular-nums">
                  {details}
                </span>
              )}
              <span className="text-term-caption-1 font-medium [overflow-wrap:anywhere] text-term-blue-default">
                {t(`${key}.question.${question}`)}
              </span>
            </button>
            <button
              type="button"
              aria-label={t(`${key}.recent.dismiss`)}
              title={t(`${key}.recent.dismiss`)}
              className={cn(
                iconButtonClassName,
                'absolute top-4 right-4 h-20 w-20'
              )}
              onClick={() => onDismiss(option)}
            >
              <RcIconCloseCC className="h-14 w-14" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
