import React, { useEffect, useId, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  RcIconChevronRightCC,
  RcIconCloseCC,
  RcIconSwapCC,
} from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import {
  ChatBubble,
  ChatComposer,
  ChatLog,
  ChatThinking,
} from '../components/Chat';
import { recentQuestions, useHintLog } from '../feedback/hintLog';
import { AntiPhishingMarkBadge } from '../layout/AntiPhishingMark';
import { LanguageMenu } from './LanguageMenu';
import { linkedPage } from './pages';
import { offeredQuestions, recordQuestions } from './questions';
import type { SupportQuestion } from './questions';
import type { RecordOption, SupportRecord } from './records';
import { RecordPicker } from './records/RecordPicker';
import { RecordSummary } from './records/RecordSummary';
import { looksLikeSecret } from './secret';
import {
  answerSupportAsk,
  collectSupportMessages,
  invalidateSupportMessages,
  markSupportRead,
  sendSupportMessage,
  supportCanAsk,
  supportMessagesQueryOptions,
} from './supportQueries';
import type { OutgoingMessage } from './supportQueries';
import { useSupportDeviceId } from './supportSession';
import { clearClicked, closeSupport, useSupportStore } from './supportStore';
import type {
  SupportAsk,
  SupportMessage,
  SupportMessagesPage,
} from './supportTransport';
import type { DragHandlers } from './useDrag';

const MESSAGES_POLL_MS = 5_000;
const MAX_MESSAGE_LENGTH = 2000;
const NO_MESSAGES: SupportMessage[] = [];

/** A message of the user's that the loaded conversation does not hold yet. */
type Outgoing = {
  id: number;
  message: OutgoingMessage;
  state: 'sending' | 'failed' | 'sent';
  /** Its id in the conversation, once sent. */
  serverId?: string;
};

const selectMessages = (data: InfiniteData<SupportMessagesPage>) =>
  collectSupportMessages(data.pages);

const noteClassName = 'text-term-caption-1 font-normal text-term-text-foot';
const wordClassName =
  'cursor-pointer border-0 bg-transparent p-0 font-term text-term-caption-1 font-medium text-term-blue-default outline-none hover:underline focus-visible:underline disabled:cursor-not-allowed disabled:opacity-50';

/**
 * What the team asks to have attached, under its message. A message carries
 * only the page's name, so anything more goes when the user allows it here,
 * and the answer is kept on the card.
 */
const AskCard = ({
  ask,
  busy,
  onAnswer,
}: {
  ask: SupportAsk;
  busy: boolean;
  /** Unset where no answer can be given. */
  onAnswer?: (allow: boolean) => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="mt-8 flex flex-col gap-2 rounded-term-element border border-solid border-term-line-card-sm px-10 py-8 whitespace-normal">
      <span className={noteClassName}>
        {ask.answer === 'allowed'
          ? t('page.terminal.support.askAllowed')
          : ask.answer === 'declined'
          ? t('page.terminal.support.askDeclined')
          : t('page.terminal.support.askPending')}
      </span>
      <span>{ask.label}</span>
      {!ask.answer && onAnswer && (
        <span className="mt-4 flex gap-16">
          <button
            type="button"
            disabled={busy}
            className={wordClassName}
            onClick={() => onAnswer(true)}
          >
            {t('page.terminal.support.allow')}
          </button>
          <button
            type="button"
            disabled={busy}
            className={cn(wordClassName, 'text-term-text-foot')}
            onClick={() => onAnswer(false)}
          >
            {t('page.terminal.support.decline')}
          </button>
        </span>
      )}
    </div>
  );
};

/** A record on its own surface: by the input and in a message. */
const RecordCard = ({
  record,
  children,
}: {
  record: SupportRecord;
  children?: React.ReactNode;
}) => (
  <div className="flex items-start gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-8">
    <RecordSummary record={record} />
    {children}
  </div>
);

/** The pages an answer leads to. The conversation stays open on the way. */
const PageLinks = ({ pages }: { pages: string[] }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const links = pages.flatMap((id) => linkedPage(id) ?? []);
  if (!links.length) return null;
  return (
    <span className="mt-8 flex flex-wrap gap-8">
      {links.map(({ path, labelKey }) => (
        <button
          key={path}
          type="button"
          className="flex cursor-pointer items-center gap-4 rounded-term-element border-0 bg-term-brand-2 py-6 pr-6 pl-10 text-left font-term text-term-caption-1 font-medium text-term-title-1 outline-none hover:bg-term-brand-disable focus-visible:outline-2 focus-visible:outline-term-brand-default"
          onClick={() => navigate(path)}
        >
          {t('page.terminal.support.goTo', { page: t(labelKey) })}
          <RcIconChevronRightCC className="h-14 w-14 shrink-0" />
        </button>
      ))}
    </span>
  );
};

/** What the user picked, for the account that was in use. */
type Picked = RecordOption & {
  address: string;
  /** False once it went with a message: its questions are still offered. */
  attached: boolean;
};

const iconButtonClassName =
  'grid h-28 w-28 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent p-0 text-term-text-foot outline-none hover:bg-term-card-bg-medium hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default aria-expanded:bg-term-card-bg-medium aria-expanded:text-term-title-1';

/**
 * The conversation with the team, opened from the quick entry or from an
 * error or a notice on a page.
 *
 * - The other side is Rabby Team. A message carries its text, the name of the
 *   page behind the conversation and the record the user attached to it,
 *   nothing else.
 * - Everything is drawn as plain text. Pictures and videos the team attaches
 *   are not loaded, and an answer leads only to pages of the terminal.
 * - A message that seems to hold a seed phrase or a private key is not sent.
 * - Messages are read from the service only once the user has sent one.
 * - A question is offered, never asked, until the user clicks it.
 */
export default function SupportPanel({
  pageId,
  pageLabel,
  address,
  dragHandlers,
}: {
  /** The page behind the conversation. */
  pageId: string;
  pageLabel?: string;
  /** The current account's. Unset while it is being read. */
  address?: string;
  /** The conversation is moved by its header. */
  dragHandlers: DragHandlers;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const deviceId = useSupportDeviceId();
  const { open, openings, clicked } = useSupportStore();
  const hints = recentQuestions(useHintLog((state) => state.hints));
  const [draft, setDraft] = useState('');
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [refused, setRefused] = useState(false);
  const [languagesOpen, setLanguagesOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [lastPicked, setPicked] = useState<Picked | null>(null);
  const [asked, setAsked] = useState<SupportQuestion[]>([]);
  // What the offered questions are drawn from.
  const [context, setContext] = useState({ pageId, hints });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nextIdRef = useRef(0);
  const titleId = useId();

  const {
    data,
    isError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = useInfiniteQuery({
    ...supportMessagesQueryOptions(deviceId),
    enabled: open && Boolean(deviceId),
    // The browser pauses this while the tab is hidden.
    refetchInterval: MESSAGES_POLL_MS,
    select: selectMessages,
  });
  const messages = data ?? NO_MESSAGES;

  const { mutateAsync: send } = useMutation({
    mutationFn: sendSupportMessage,
    onSuccess: ({ deviceId: sentWith }) => {
      void invalidateSupportMessages(queryClient, sentWith);
    },
  });

  const { mutate: answer, isPending: answeringAsk } = useMutation({
    mutationFn: answerSupportAsk,
    onSuccess: ({ deviceId: answeredWith }) => {
      void invalidateSupportMessages(queryClient, answeredWith);
    },
  });

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, [openings]);

  // Opening reads the conversation: the dot goes without the next poll.
  useEffect(() => {
    if (open && deviceId) markSupportRead(queryClient, deviceId);
  }, [open, deviceId, queryClient]);

  const update = (id: number, patch: Partial<Outgoing>) =>
    setOutgoing((list) =>
      list.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );

  const deliver = async (item: Outgoing) => {
    update(item.id, { state: 'sending' });
    try {
      const { message } = await send(item.message);
      update(item.id, { state: 'sent', serverId: message.id });
    } catch {
      // Never sent again by itself: the message may have arrived even though
      // the answer to it was lost.
      update(item.id, { state: 'failed' });
    }
  };

  // One at a time, so that messages arrive in the order they were written.
  const sending = outgoing.some((item) => item.state === 'sending');

  // Another account's record is not offered to this one.
  const picked = lastPicked?.address === address ? lastPicked : null;

  const submit = (content: string, question?: SupportQuestion) => {
    if (sending) return;
    if (!question && looksLikeSecret(content)) {
      setRefused(true);
      return;
    }
    // A further question about a record already sent takes it along again.
    const withRecord =
      picked &&
      (picked.attached ||
        (question && recordQuestions(picked.record).includes(question)));
    const item: Outgoing = {
      id: nextIdRef.current++,
      message: {
        content,
        page: pageId,
        question,
        record: withRecord ? picked.record : undefined,
      },
      state: 'sending',
    };
    if (question) {
      setAsked((list) => [...list, question]);
      if (question === clicked) clearClicked();
    } else {
      setDraft('');
    }
    if (picked) setPicked({ ...picked, attached: false });
    setOutgoing((list) => [...list, item]);
    void deliver(item);
  };

  // A sent message leaves this list once the loaded conversation holds it.
  const loaded = new Set(messages.map((message) => message.id));
  const pending = outgoing.filter(
    (item) => !(item.serverId && loaded.has(item.serverId))
  );
  const last = messages[messages.length - 1];
  const lastPending = pending[pending.length - 1];
  const awaitingReply = lastPending
    ? lastPending.state === 'sent'
    : last?.sender === 'user';

  // The offered questions follow the page and what it just said, but do not
  // change under the user's hands: not while typing, nor before an answer.
  const answering = sending || awaitingReply;
  const latest = { pageId, hints };
  if (
    !draft &&
    !answering &&
    JSON.stringify(latest) !== JSON.stringify(context)
  ) {
    setContext(latest);
  }
  const offers = offeredQuestions({
    ...context,
    clicked,
    record: picked?.record,
    asked,
  });

  const pick = (option: RecordOption) => {
    if (!address) return;
    setPicked({ ...option, address, attached: true });
    // Asked of another record, these are new questions.
    const questions = recordQuestions(option.record);
    setAsked((list) => list.filter((item) => !questions.includes(item)));
    inputRef.current?.focus({ preventScroll: true });
  };

  const panel = (
    <section
      role="dialog"
      aria-labelledby={titleId}
      className={cn(
        'fixed right-(--dock-panel-x) bottom-(--dock-panel-y) z-[60] h-(--dock-panel-h) w-(--dock-panel-w) flex-col overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 font-term text-term-title-1',
        open ? 'flex' : 'hidden'
      )}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        if (languagesOpen) setLanguagesOpen(false);
        else closeSupport();
      }}
    >
      <header
        title={t('page.terminal.support.dragHint')}
        className="flex h-[52px] shrink-0 cursor-grab touch-none items-center gap-8 border-b border-solid border-term-line pr-12 pl-16 select-none active:cursor-grabbing"
        {...dragHandlers}
      >
        <h2
          id={titleId}
          className="m-0 text-term-body-16 font-bold whitespace-nowrap text-term-title-1"
        >
          {t('page.terminal.support.title')}
        </h2>
        <AntiPhishingMarkBadge />
        <LanguageMenu
          open={languagesOpen}
          onToggle={setLanguagesOpen}
          className={cn(iconButtonClassName, 'ml-auto')}
        />
        <button
          type="button"
          aria-label={t('page.terminal.support.close')}
          title={t('page.terminal.support.close')}
          className={iconButtonClassName}
          onClick={closeSupport}
        >
          <RcIconCloseCC className="h-16 w-16" />
        </button>
      </header>

      <p className="m-0 shrink-0 bg-term-card-bg-medium px-16 py-8 text-term-caption-1 font-normal text-term-text-foot">
        {t('page.terminal.support.safety')}
      </p>

      <ChatLog
        active={open}
        followKey={`${last?.id ?? ''}:${
          lastPending?.id ?? ''
        }:${awaitingReply}`}
        label={t('page.terminal.support.title')}
      >
        {hasNextPage ? (
          <button
            type="button"
            disabled={isFetchingNextPage}
            className={cn(wordClassName, 'self-center')}
            onClick={() => void fetchNextPage()}
          >
            {t('page.terminal.support.earlier')}
          </button>
        ) : (
          <ChatBubble text={t('page.terminal.support.greeting')} />
        )}

        {messages.map((message) => (
          <ChatBubble
            key={message.id}
            mine={message.sender === 'user'}
            text={message.content}
            note={message.record && <RecordCard record={message.record} />}
          >
            {message.pages && <PageLinks pages={message.pages} />}
            {message.hasAttachment && (
              <span className={cn(noteClassName, 'block')}>
                {t('page.terminal.support.attachmentHidden')}
              </span>
            )}
            {message.ask && (
              <AskCard
                ask={message.ask}
                busy={answeringAsk}
                onAnswer={
                  supportCanAsk && deviceId
                    ? (allow) =>
                        answer({ deviceId, messageId: message.id, allow })
                    : undefined
                }
              />
            )}
          </ChatBubble>
        ))}

        {pending.map((item) => (
          <ChatBubble
            key={item.id}
            mine
            text={item.message.content}
            note={
              <>
                {item.message.record && (
                  <RecordCard record={item.message.record} />
                )}
                {item.state === 'sending' ? (
                  <span className={noteClassName}>
                    {t('page.terminal.support.sending')}
                  </span>
                ) : item.state === 'failed' ? (
                  <span className="flex items-center gap-8 text-term-caption-1 font-normal text-term-red-default">
                    {t('page.terminal.support.notSent')}
                    <button
                      type="button"
                      disabled={sending}
                      className={wordClassName}
                      onClick={() => void deliver(item)}
                    >
                      {t('page.terminal.support.retry')}
                    </button>
                    <button
                      type="button"
                      className={wordClassName}
                      onClick={() =>
                        setOutgoing((list) =>
                          list.filter((entry) => entry.id !== item.id)
                        )
                      }
                    >
                      {t('page.terminal.support.remove')}
                    </button>
                  </span>
                ) : null}
              </>
            }
          />
        ))}

        {/* The answer then comes whole. */}
        {awaitingReply && (
          <ChatBubble>
            <ChatThinking label={t('page.terminal.support.awaiting')} />
          </ChatBubble>
        )}

        {isError && !data && (
          <p
            role="alert"
            className={cn(noteClassName, 'm-0 flex gap-8 self-center')}
          >
            {t('page.terminal.support.loadFailed')}
            <button
              type="button"
              className={wordClassName}
              onClick={() => void refetch()}
            >
              {t('page.terminal.support.reload')}
            </button>
          </p>
        )}
      </ChatLog>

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
            {offers.map((question) => {
              const text = t(`page.terminal.support.question.${question}`);
              return (
                <button
                  key={question}
                  type="button"
                  disabled={answering}
                  className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-6 text-left font-term text-term-caption-1 font-medium text-term-text-body outline-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={() => submit(text, question)}
                >
                  {text}
                </button>
              );
            })}
          </div>
        )}
        {picked?.attached && (
          <RecordCard record={picked.record}>
            <button
              type="button"
              aria-label={t('page.terminal.support.record.remove')}
              title={t('page.terminal.support.record.remove')}
              className={cn(iconButtonClassName, 'h-20 w-20')}
              onClick={() => setPicked(null)}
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
            disabled={!address}
            aria-haspopup="dialog"
            aria-label={t('page.terminal.support.record.pick')}
            title={t('page.terminal.support.record.pick')}
            className="grid h-[40px] w-[40px] shrink-0 cursor-pointer place-items-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small p-0 text-term-text-body outline-none hover:border-term-brand-disable hover:text-term-title-1 focus-visible:outline-2 focus-visible:outline-term-brand-default disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => setPicking(true)}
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
              onSubmit={submit}
              placeholder={t('page.terminal.support.placeholder')}
              sendLabel={t('page.terminal.support.send')}
              busy={sending}
              maxLength={MAX_MESSAGE_LENGTH}
            />
          </div>
        </div>
      </footer>
    </section>
  );

  return (
    <>
      {panel}
      {/* Beside the conversation, so that Escape closes only this. */}
      {picking && address && (
        <RecordPicker
          key={address}
          address={address}
          selectedKey={picked?.attached ? picked.key : undefined}
          onPick={pick}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
