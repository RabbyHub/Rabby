import React, { useContext, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconChatCC } from 'ui/assets/terminal';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { cn } from '@/ui/utils/cn';
import type { SupportQuestion } from '../support/questions';
import { openSupport } from '../support/supportStore';
import { AskingContext } from './AskingContext';
import { showHint } from './hintLog';

/**
 * Put at the end of an error or a notice: a button that opens the
 * conversation with the question it raises. While it is on the screen the
 * conversation offers that question too, also where no button can be shown.
 */
export const AskHint = ({
  question,
  className,
}: {
  question: SupportQuestion;
  className?: string;
}) => {
  const { t } = useTranslation();
  const asking = useContext(AskingContext);
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );

  useEffect(() => showHint(question), [question]);

  if (!asking || !unlocked) return null;
  const label = t('page.terminal.support.askAbout');
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'ml-4 inline-grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent p-0 align-middle text-term-brand-default outline-none hover:bg-term-brand-2 focus-visible:outline-2 focus-visible:outline-term-brand-default',
        className
      )}
      onClick={(event) => {
        // A modal dialog would keep the conversation out of reach.
        event.currentTarget.closest('dialog')?.close();
        openSupport(question);
      }}
    >
      <RcIconChatCC className="h-16 w-16" />
    </button>
  );
};
