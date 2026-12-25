import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { ChatComposer } from '../components/Chat';
import { recentQuestions, useHintLog } from '../feedback/hintLog';
import { iconButtonClassName } from './classNames';
import { pastedImage, prepareImage } from './image';
import type { ImageRefusal } from './image';
import { QUESTION_KEYWORDS } from './questionKeywords';
import { matchQuestions } from './questionMatch';
import {
  MAX_OFFERED,
  followUp,
  offeredQuestions,
  recordQuestions,
  typedQuestions,
} from './questions';
import type { SupportQuestion } from './questions';
import type { RecordOption, SupportRecord } from './records';
import { RecentRecords } from './records/RecentRecords';
import { RecordCard } from './records/RecordSummary';
import { useLatestRecords } from './records/useRecords';
import { looksLikeSecret } from './secret';
import { SupportImage } from './SupportImage';
import { useSupportStore } from './supportStore';

const MAX_MESSAGE_LENGTH = 2000;
/** One at a time: the list stays out of the conversation's way. */
const MAX_COMPLETIONS = 1;

/** What a paste is meant for, where it is not the conversation. */
const OTHER_FIELDS =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Takes what the user sends. False where nothing can be sent for now. */
export type SupportSubmit = (message: {
  /** Empty where a picture goes by itself. */
  content: string;
  /** Set when it is one of the offered questions. */
  question?: SupportQuestion;
  /** A record to choose and send with it. */
  option?: RecordOption;
  /** A pasted picture, drawn anew (see ./image). */
  image?: Blob;
}) => boolean;

/**
 * The bottom of the conversation: the questions it offers, what goes with
 * the next message, and the input.
 *
 * - A question is offered, never asked, until the user takes it. A click on
 *   one over the input sends it. One from the list that follows the text
 *   being typed, or the one the empty input shows with Tab, only becomes
 *   the text of the input, to be changed or sent. A text that is one of the
 *   questions, word for word, is sent as that question.
 * - That list is matched on the page. Nothing typed leaves it before the
 *   user sends it.
 * - The questions over the input are for arriving, and for what comes up
 *   later. They show while the input is empty and holds no question of its
 *   own, and those on offer when a message goes do not come back by
 *   themselves, so the conversation stays clear (see offeredQuestions).
 * - The questions are the agent's to answer. Once a person of the team
 *   answers, none is offered: over the input, in it, or under what is typed.
 * - Picking a record is an action beside the input, in its row.
 * - While nothing is typed or chosen, what the wallet did last is shown
 *   over the input, to send with one click. It is read from the wallet
 *   itself, and stays on the page until that click.
 * - A text that seems to hold a seed phrase or a private key is not sent.
 * - A picture can be pasted anywhere on the page while the conversation is
 *   open, one for a message. It is shown before anything is sent, and goes
 *   only when the user sends: with the text, or by itself where there is
 *   none. While it waits, no question is offered over the input, since a
 *   click on one would send the picture along; the input shows the one a
 *   picture raises instead. What a picture shows cannot be checked as a
 *   text is, which the note under it says. The other account's picture does
 *   not go with this one's message.
 */
export const SupportFooter = ({
  inputRef,
  pageId,
  address,
  record,
  recordKey,
  attached,
  asked,
  covered,
  sending,
  answering,
  canPick,
  assisted,
  sendsImages,
  hidden,
  onSubmit,
  onPick,
  onPickIntent,
  onDetach,
}: {
  inputRef: Extract<
    React.ComponentPropsWithRef<'textarea'>['ref'],
    { readonly current: HTMLTextAreaElement | null }
  >;
  /** The page behind the conversation. */
  pageId: string;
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
  /** The agent answers: its questions are offered. */
  assisted: boolean;
  /** Whether a picture can go to the one who answers. */
  sendsImages: boolean;
  /**
   * Something else stands in its place for now. It keeps what it holds,
   * and takes nothing meanwhile.
   */
  hidden: boolean;
  onSubmit: SupportSubmit;
  onPick: () => void;
  /** The pointer or the focus is on the way to picking. */
  onPickIntent: () => void;
  onDetach: () => void;
}) => {
  const { t } = useTranslation();
  const open = useSupportStore((state) => state.open) && !hidden;
  const clicked = useSupportStore((state) => state.clicked);
  const hints = recentQuestions(useHintLog((state) => state.hints));
  const latestRecords = useLatestRecords(address, open);
  const [draft, setDraft] = useState('');
  const [refused, setRefused] = useState(false);
  const [dropped, setDropped] = useState<SupportQuestion | null>(null);
  // The records put away, or sent. They are not shown again by themselves.
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [pasted, setPasted] = useState<{
    blob: Blob;
    address?: string;
  } | null>(null);
  const [imageRefused, setImageRefused] = useState<ImageRefusal | null>(null);
  const pastesRef = useRef(0);
  // Another account's picture does not go with this one's message.
  const image = pasted && pasted.address === address ? pasted.blob : undefined;
  // What the offered questions are drawn from.
  const [context, setContext] = useState({ pageId, hints });
  // What was on offer when a message went, taken or not.
  const [passed, setPassed] = useState<SupportQuestion[]>([]);
  const [passedOf, setPassedOf] = useState(recordKey);

  // Asked of another record, its questions are new ones.
  if (passedOf !== recordKey) {
    setPassedOf(recordKey);
    const renewed = recordQuestions(record);
    setPassed((list) => list.filter((question) => !renewed.includes(question)));
  }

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
  // The empty input shows one question, to take with Tab: what a pasted
  // picture raises, since that is what the next message is about, or else
  // what the last answer leaves open.
  const raised: SupportQuestion | undefined = image
    ? 'screenshotMeaning'
    : followUp({ covered, record, asked });
  const next = !assisted || raised === dropped ? undefined : raised;
  const nextText = next && t(`page.terminal.support.question.${next}`);
  const onOffer = assisted
    ? offeredQuestions({ ...context, clicked, record, asked, passed })
    : [];
  // They show while nothing else is in hand: no text, no question in the
  // input, and no picture, which a click on one would send along.
  const offers = draft || next || image ? [] : onOffer.slice(0, MAX_OFFERED);

  // Not while something else is in hand: a text, a record, a picture, an
  // answer due.
  const recent =
    !assisted || draft || answering || attached || image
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
  const matches = assisted
    ? matchQuestions(draft, candidates, MAX_COMPLETIONS)
    : [];

  const submit: SupportSubmit = (message) => {
    // The pasted picture goes with whatever is sent next.
    const taken = onSubmit({ ...message, image });
    if (taken) {
      setPasted(null);
      // What was dropped can be offered again after another answer.
      setDropped(null);
      // What was on offer has had its turn, shown at this moment or not.
      setPassed((list) => [...new Set([...list, ...onOffer])]);
    }
    return taken;
  };

  // A picture pasted anywhere on the page is for the conversation while it
  // is open: the input need not hold the caret. The paste is left alone
  // where it is meant for another field, or where something lies over the
  // conversation, a dialog or the list a record is picked from.
  useEffect(() => {
    if (!open || !sendsImages) return;
    const take = async (file: File) => {
      const turn = ++pastesRef.current;
      setImageRefused(null);
      const result = await prepareImage(file);
      // A later paste replaces this one.
      if (turn !== pastesRef.current) return;
      if ('refused' in result) setImageRefused(result.refused);
      else setPasted({ blob: result.blob, address });
    };
    const onPaste = (event: ClipboardEvent) => {
      const input = inputRef.current;
      const file = pastedImage(event.clipboardData);
      if (!file || !input) return;
      const field =
        event.target instanceof Element && event.target.closest(OTHER_FIELDS);
      if (
        (field && field !== input) ||
        document.querySelector('dialog[open]') ||
        input.closest('[inert]')
      ) {
        return;
      }
      event.preventDefault();
      void take(file);
      // What is typed next is about the picture.
      input.focus({ preventScroll: true });
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [open, sendsImages, address, inputRef]);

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
    // Word for word one of the questions, as when it was taken with Tab and
    // left as it was: it is sent as that question. An empty text is no
    // question: there a picture goes by itself. A person is asked in the
    // user's own words, whatever they are.
    const question = !assisted
      ? undefined
      : content === nextText
      ? next
      : candidates.find(({ text }) => text === content)?.question;
    if (submit({ content, question })) setDraft('');
  };

  return (
    <footer
      className={cn(
        'shrink-0 flex-col gap-6 px-16 pb-16',
        hidden ? 'hidden' : 'flex'
      )}
    >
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
      {imageRefused && (
        <p
          role="alert"
          className="m-0 text-term-caption-1 font-normal text-term-red-default"
        >
          {t(`page.terminal.support.image.${imageRefused}`)}
        </p>
      )}
      {image && (
        <div className="flex flex-col items-start gap-4">
          <div className="relative">
            {/* Whole, and large enough to tell what it shows. */}
            <SupportImage
              blob={image}
              alt={t('page.terminal.support.image.alt')}
              className="block max-h-[96px] max-w-[220px] rounded-term-element border border-solid border-term-line-card-sm"
            />
            <button
              type="button"
              aria-label={t('page.terminal.support.image.remove')}
              title={t('page.terminal.support.image.remove')}
              className={cn(
                iconButtonClassName,
                'absolute -top-6 -right-6 h-20 w-20 rounded-full border border-solid border-term-line-card-sm bg-term-bg-1 hover:bg-term-bg-1'
              )}
              onClick={() => setPasted(null)}
            >
              <RcIconCloseCC className="h-12 w-12" />
            </button>
          </div>
          <p className="m-0 text-term-caption-1 font-normal text-term-orange-default">
            {t('page.terminal.support.image.notice')}
          </p>
        </div>
      )}
      <ChatComposer
        inputRef={inputRef}
        leading={
          <button
            type="button"
            disabled={!canPick}
            aria-haspopup="dialog"
            title={t('page.terminal.support.record.pick')}
            // The input's own surface and height: a control beside it.
            className="h-[40px] shrink-0 cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 font-term text-term-caption-1 font-medium whitespace-nowrap text-term-text-body outline-none enabled:hover:border-term-brand-default enabled:hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
            onClick={onPick}
            // The list is asked for a moment before it is opened.
            onPointerEnter={onPickIntent}
            onFocus={onPickIntent}
          >
            {t('page.terminal.support.record.pickShort')}
          </button>
        }
        value={draft}
        onChange={(value) => {
          setDraft(value);
          setRefused(false);
          setImageRefused(null);
        }}
        allowEmpty={Boolean(image)}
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
        hint={nextText}
        hintKeyLabel={t('page.terminal.support.tabToFill')}
        onDropHint={() => setDropped(next ?? null)}
      />
    </footer>
  );
};
