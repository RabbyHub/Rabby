import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC, RcIconSwapCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { ChatComposer } from '../components/Chat';
import { recentQuestions, useHintLog } from '../feedback/hintLog';
import { iconButtonClassName, noteClassName } from './classNames';
import { QUESTION_KEYWORDS } from './questionKeywords';
import { matchQuestions } from './questionMatch';
import { followUp, offeredQuestions, typedQuestions } from './questions';
import type { SupportQuestion } from './questions';
import type { RecordOption, SupportRecord } from './records';
import { RecentRecords } from './records/RecentRecords';
import { RecordCard } from './records/RecordSummary';
import { useLatestRecords } from './records/useRecords';
import { looksLikeSecret } from './secret';
import { useSupportStore } from './supportStore';

const MAX_MESSAGE_LENGTH = 2000;
const MAX_COMPLETIONS = 3;

/** Takes what the user sends. False where nothing can be sent for now. */
export type SupportSubmit = (message: {
  content: string;
  /** Set when it is one of the offered questions. */
  question?: SupportQuestion;
  /** A record to choose and send with it. */
  option?: RecordOption;
}) => boolean;

/**
 * The bottom of the conversation: the questions it offers, what goes with
 * the next message, and the input.
 *
 * - A question is offered, never asked, until the user takes it: with a
 *   click, from the list that follows the text being typed, or with Tab
 *   where the empty input shows the one an answer leaves open.
 * - That list is matched on the page. Nothing typed leaves it before the
 *   user sends it.
 * - While nothing is typed or chosen, what the wallet did last is shown
 *   over the input, to send with one click. It is read from the wallet
 *   itself, and stays on the page until that click.
 * - A text that seems to hold a seed phrase or a private key is not sent.
 */
export const SupportFooter = ({
  inputRef,
  pageId,
  pageLabel,
  address,
  record,
  recordKey,
  attached,
  asked,
  covered,
  sending,
  answering,
  canPick,
  onSubmit,
  onPick,
  onDetach,
}: {
  inputRef: React.RefObject<HTMLTextAreaElement>;
  /** The page behind the conversation. */
  pageId: string;
  pageLabel?: string;
  /** The current account's. Unset while it is being read. */
  address?: string;
  /** The record the user chose, whose questions are offered. */
  record?: SupportRecord;
  recordKey?: string;
  /** It goes with the next message. */
  attached: boolean;
  /** Not offered again, unless the user clicks for it again. */
  asked: SupportQuestion[];
  /** What the answer at the end of the conversation was about. */
  covered?: SupportQuestion | null;
  /** A message is on its way: one at a time. */
  sending: boolean;
  /** Sending, or waiting for the answer. */
  answering: boolean;
  /** False while there is no account to pick records of. */
  canPick: boolean;
  onSubmit: SupportSubmit;
  onPick: () => void;
  onDetach: () => void;
}) => {
  const { t } = useTranslation();
  const open = useSupportStore((state) => state.open);
  const clicked = useSupportStore((state) => state.clicked);
  const hints = recentQuestions(useHintLog((state) => state.hints));
  const latestRecords = useLatestRecords(address, open);
  const [draft, setDraft] = useState('');
  const [refused, setRefused] = useState(false);
  const [dropped, setDropped] = useState<SupportQuestion | null>(null);
  // The records put away, or sent. They are not shown again by themselves.
  const [dismissed, setDismissed] = useState<string[]>([]);
  // What the offered questions are drawn from.
  const [context, setContext] = useState({ pageId, hints });

  // The offered questions follow the page and what it just said, but do not
  // change under the user's hands: not while typing, nor before an answer.
  const current = { pageId, hints };
  if (
    !draft &&
    !answering &&
    JSON.stringify(current) !== JSON.stringify(context)
  ) {
    setContext(current);
  }
  // What the last answer leaves open waits in the input, and not among the
  // offered questions as well.
  const leftOpen = followUp({ covered, record, asked });
  const next = leftOpen === dropped ? undefined : leftOpen;
  const offers = offeredQuestions({
    ...context,
    clicked,
    record,
    asked,
  }).filter((question) => question !== next);

  // Not while something else is in hand: a text, a record, an answer due.
  const recent =
    draft || answering || attached
      ? []
      : latestRecords.filter(
          ({ key }) => key !== recordKey && !dismissed.includes(key)
        );
  const dismiss = ({ key }: RecordOption) =>
    setDismissed((list) => [...list, key]);

  const candidates = useMemo(
    () =>
      typedQuestions(record).map((question) => ({
        question,
        text: t(`page.terminal.support.question.${question}`),
        keywords: QUESTION_KEYWORDS[question],
      })),
    [record, t]
  );
  const matches = matchQuestions(draft, candidates, MAX_COMPLETIONS);

  const submit: SupportSubmit = (message) => {
    const taken = onSubmit(message);
    // What was dropped can be offered again after another answer.
    if (taken) setDropped(null);
    return taken;
  };

  /** One of the offered questions, in its own words. */
  const ask = (question: SupportQuestion) =>
    submit({
      content: t(`page.terminal.support.question.${question}`),
      question,
    });

  const send = (content: string) => {
    if (looksLikeSecret(content)) {
      setRefused(true);
      return;
    }
    if (submit({ content })) setDraft('');
  };

  return (
    <footer className="flex shrink-0 flex-col gap-6 px-16 pb-16">
      {refused && (
        <p
          role="alert"
          className="m-0 text-term-caption-1 font-normal text-term-red-default"
        >
          {t('page.terminal.support.secretRefused')}
        </p>
      )}
      {offers.length > 0 && (
        <div
          role="group"
          aria-label={t('page.terminal.support.suggestions')}
          className="mb-4 flex flex-wrap gap-8"
        >
          {offers.map((question) => (
            <button
              key={question}
              type="button"
              disabled={answering}
              className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-6 text-left font-term text-term-caption-1 font-medium text-term-text-body outline-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => ask(question)}
            >
              {t(`page.terminal.support.question.${question}`)}
            </button>
          ))}
        </div>
      )}
      <RecentRecords
        options={recent}
        disabled={sending}
        onAsk={(option, question) => {
          const sent = submit({
            content: t(`page.terminal.support.question.${question}`),
            question,
            option,
          });
          if (sent) dismiss(option);
        }}
        onDismiss={dismiss}
      />
      {record && attached && (
        <RecordCard record={record}>
          <button
            type="button"
            aria-label={t('page.terminal.support.record.remove')}
            title={t('page.terminal.support.record.remove')}
            className={cn(iconButtonClassName, 'h-20 w-20')}
            onClick={onDetach}
          >
            <RcIconCloseCC className="h-14 w-14" />
          </button>
        </RecordCard>
      )}
      {pageLabel && (
        <p className={cn(noteClassName, 'm-0')}>
          {t('page.terminal.support.carry', { page: pageLabel })}
        </p>
      )}
      <div className="flex items-end gap-8">
        <button
          type="button"
          disabled={!canPick}
          aria-haspopup="dialog"
          aria-label={t('page.terminal.support.record.pick')}
          title={t('page.terminal.support.record.pick')}
          className="grid h-[40px] w-[40px] shrink-0 cursor-pointer place-items-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small p-0 text-term-text-body outline-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
          onClick={onPick}
        >
          <RcIconSwapCC className="h-16 w-16" />
        </button>
        <div className="min-w-0 flex-1">
          <ChatComposer
            inputRef={inputRef}
            value={draft}
            onChange={(value) => {
              setDraft(value);
              setRefused(false);
            }}
            onSubmit={send}
            placeholder={t('page.terminal.support.placeholder')}
            sendLabel={t('page.terminal.support.send')}
            busy={sending}
            maxLength={MAX_MESSAGE_LENGTH}
            completions={matches.map(({ question, ranges }) => ({
              key: question.question,
              text: question.text,
              ranges,
            }))}
            completionsLabel={t('page.terminal.support.completions')}
            // Taken, it is sent as the question it is, and not as typed.
            onComplete={(key) => {
              const taken = matches.find(
                ({ question }) => question.question === key
              );
              if (taken && ask(taken.question.question)) setDraft('');
            }}
            hint={next && t(`page.terminal.support.question.${next}`)}
            hintKeyLabel={t('page.terminal.support.tabToSend')}
            onTakeHint={() => next && ask(next)}
            onDropHint={() => setDropped(next ?? null)}
          />
        </div>
      </div>
    </footer>
  );
};
