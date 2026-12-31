import React, { useLayoutEffect, useRef } from 'react';
import dayjs from 'dayjs';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { SelectorStatus } from '../components/SelectorDialog';
import { PanelSheet } from './PanelSheet';
import {
  byLatestSession,
  firstQuestionOf,
  isLiveDeskSession,
  useSupportSessions,
} from './supportSessions';
import type { SupportSession } from './supportSessions';

const key = 'page.terminal.support.history';
const tagClassName =
  'shrink-0 rounded-[4px] px-6 py-2 text-term-tag-label font-bold';

/** A session is known by the first the user said in it. */
const titleOf = (session: SupportSession, t: TFunction) => {
  const first = firstQuestionOf(session);
  // One of the offered questions is told in the language of the moment.
  if (first?.question) {
    return t(`page.terminal.support.question.${first.question}`);
  }
  // A picture went by itself.
  return first?.content || t('page.terminal.support.image.alt');
};

/**
 * The sessions of the conversation, the most lately used first, on a sheet
 * over it (see ./PanelSheet). A click on one shows it: to go on with, unless
 * it is over. A new one is started from here too.
 */
export const SessionHistory = ({
  currentId,
  onClose,
}: {
  /** The session shown behind the sheet. */
  currentId: string | null;
  /**
   * Called once it is put away: with a session's id, with null for a new
   * session, or with nothing.
   */
  onClose: (picked?: string | null) => void;
}) => {
  const { t } = useTranslation();
  const sessions = [...useSupportSessions()].sort(byLatestSession);
  const newRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    newRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <PanelSheet<string | null>
      title={t(`${key}.title`)}
      onClose={onClose}
      action={(close) => (
        <button
          ref={newRef}
          type="button"
          className="h-28 shrink-0 cursor-pointer rounded-term-element border-0 bg-term-brand-2 px-12 font-term text-term-caption-1 font-bold text-term-title-1 outline-none hover:bg-term-brand-disable focus-visible:outline-2 focus-visible:outline-term-brand-default"
          onClick={() => close(null)}
        >
          {t(`${key}.new`)}
        </button>
      )}
    >
      {(close) => (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 pb-8">
          {sessions.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-4 p-0">
              {sessions.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    aria-current={session.id === currentId}
                    className="flex min-h-[52px] w-full cursor-pointer items-center gap-8 rounded-term-element border-0 bg-transparent px-12 py-8 text-left font-term outline-none transition-colors hover:bg-term-card-bg-small focus-visible:outline-2 focus-visible:outline-term-brand-default aria-[current=true]:bg-term-brand-1 aria-[current=true]:hover:bg-term-brand-2"
                    onClick={() => close(session.id)}
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-4">
                      <span className="truncate text-term-body-14 font-medium text-term-title-1">
                        {titleOf(session, t)}
                      </span>
                      <span className="text-term-caption-1 font-normal text-term-text-foot tabular-nums">
                        {dayjs(session.updatedAt).format('MM-DD HH:mm')}
                      </span>
                    </span>
                    {session.id === currentId && (
                      <span
                        className={cn(
                          tagClassName,
                          'bg-term-brand-2 text-term-title-1'
                        )}
                      >
                        {t(`${key}.current`)}
                      </span>
                    )}
                    {isLiveDeskSession(session) && (
                      <span
                        className={cn(
                          tagClassName,
                          'bg-term-green-bg-1 text-term-green-default'
                        )}
                      >
                        {t(`${key}.withTeam`)}
                      </span>
                    )}
                    {session.ended && (
                      <span
                        className={cn(
                          tagClassName,
                          'bg-term-card-bg-small text-term-text-body'
                        )}
                      >
                        {t(`${key}.ended`)}
                      </span>
                    )}
                    {session.unread > 0 && (
                      <span
                        role="img"
                        aria-label={t('page.terminal.support.newReply')}
                        className="h-8 w-8 shrink-0 rounded-full bg-term-red-default"
                      />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-24">
              <SelectorStatus>{t(`${key}.empty`)}</SelectorStatus>
            </div>
          )}
        </div>
      )}
    </PanelSheet>
  );
};
