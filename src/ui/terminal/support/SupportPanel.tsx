import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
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
  RcIconSoundOffCC,
  RcIconSoundOnCC,
} from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import { ChatBubble, ChatLog, ChatThinking } from '../components/Chat';
import { AntiPhishingMarkBadge } from '../layout/AntiPhishingMark';
import {
  iconButtonClassName,
  noteClassName,
  wordClassName,
} from './classNames';
import { LanguageMenu } from './LanguageMenu';
import { linkedPlace } from './pages';
import { recordQuestions } from './questions';
import type { SupportQuestion } from './questions';
import type { RecordOption } from './records';
import { RecordPicker } from './records/RecordPicker';
import { RecordCard } from './records/RecordSummary';
import { prefetchRecentRecords } from './records/useRecords';
import { playSupportSound, setSupportSound, useSupportSound } from './sound';
import { headForSpot } from './spot';
import { SupportFooter } from './SupportFooter';
import type { SupportSubmit } from './SupportFooter';
import { SupportImage } from './SupportImage';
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

/** A picture in a message. */
const imageClassName =
  'block max-h-[180px] max-w-full rounded-term-element object-contain';
/** Under the message's text, where it has one. */
const imageUnder = (content: string) => cn(imageClassName, content && 'mt-8');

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

/**
 * The pages an answer leads to, and the spots inside them. The conversation
 * stays open on the way, except where the spot opens over the whole window:
 * the conversation would be out of reach behind it, so it closes, and keeps
 * what it holds.
 */
const PageLinks = ({ pages }: { pages: string[] }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const links = pages.flatMap((id) => linkedPlace(id) ?? []);
  if (!links.length) return null;
  return (
    <span className="mt-8 flex flex-wrap gap-8">
      {links.map(({ id, path, labelKey, spot, modal }) => (
        <button
          key={id}
          type="button"
          className="flex cursor-pointer items-center gap-4 rounded-term-element border-0 bg-term-brand-2 py-6 pr-6 pl-10 text-left font-term text-term-caption-1 font-medium text-term-title-1 outline-none hover:bg-term-brand-disable focus-visible:outline-2 focus-visible:outline-term-brand-default"
          onClick={() => {
            if (spot) headForSpot(spot);
            if (modal) closeSupport();
            navigate(path);
          }}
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

/**
 * The conversation with the team, opened from the quick entry or from an
 * error or a notice on a page.
 *
 * - The other side is Rabby Team. A message carries its text, the name of the
 *   page behind the conversation, and the record or the picture the user
 *   attached to it, nothing else.
 * - Everything is drawn as plain text. Pictures and videos the team attaches
 *   are not loaded, and an answer leads only to pages of the terminal. A
 *   picture the user sent is drawn from this page's memory, while it lasts.
 * - Messages are read from the service only once the user has sent one.
 * - What can be sent, and what is refused, is in ./SupportFooter.
 * - It stands over the page without dimming it, so it is told from the page
 *   by its own ground, a brand-coloured edge and a shadow.
 * - It grows out of its entry and shrinks back into it, by the measures the
 *   dock sets (see ./SupportDock), unless the system asks for less motion.
 * - A sound tells of a message that was accepted and of an answer that came
 *   while it is open, unless the user turned the sounds off (see ./sound).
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
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [languagesOpen, setLanguagesOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [lastPicked, setPicked] = useState<Picked | null>(null);
  const [asked, setAsked] = useState<SupportQuestion[]>([]);
  // The offered question the last message was, if it was one.
  const [topic, setTopic] = useState<SupportQuestion | null>(null);
  const soundOn = useSupportSound();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** All of the conversation but the sheet a record is picked from. */
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Where the focus goes once that sheet is put away. */
  const afterPickingRef = useRef<HTMLElement | null>(null);
  /** When this opening began, and the last answer heard in it. */
  const heardRef = useRef<{ since: number; teamId?: string | null }>();
  const nextIdRef = useRef(0);
  const titleId = useId();

  const {
    data,
    dataUpdatedAt,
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
      playSupportSound('sent');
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

  const submit: SupportSubmit = ({ content, question, option, image }) => {
    if (sending || (option && !address)) return false;
    // A record sent with its question is the chosen one from then on.
    const chosen =
      option && address ? { ...option, address, attached: true } : picked;
    // A further question about a record already sent takes it along again.
    const withRecord =
      chosen &&
      (chosen.attached ||
        (question && recordQuestions(chosen.record).includes(question)));
    const item: Outgoing = {
      id: nextIdRef.current++,
      message: {
        content,
        page: pageId,
        question,
        record: withRecord ? chosen.record : undefined,
        image,
      },
      state: 'sending',
    };
    if (question) {
      // Asked of another record, its questions are new ones.
      const renewed = recordQuestions(option?.record);
      setAsked((list) => [
        ...list.filter((entry) => !renewed.includes(entry)),
        question,
      ]);
    }
    // What was clicked to get here has had its turn, taken or not.
    if (clicked) clearClicked();
    setTopic(question ?? null);
    if (chosen) setPicked({ ...chosen, attached: false });
    setOutgoing((list) => [...list, item]);
    void deliver(item);
    return true;
  };

  // The pictures the user sent since the conversation was opened, by the
  // message they went with. They are drawn from memory: the service's copy
  // is not loaded, as no attachment is.
  const sentImages = new Map(
    outgoing.flatMap(({ serverId, message }) =>
      serverId && message.image ? [[serverId, message.image] as const] : []
    )
  );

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
  // What the answer at the end was about: as the service tells, or else the
  // question it was asked.
  const covered =
    !pending.length && last?.sender === 'team' ? last.covers ?? topic : null;

  // An answer that comes while the conversation is open is heard. What the
  // first reading after an opening ends with was there before, and is not
  // news; where no conversation existed yet, every answer is.
  const answerId = last?.sender === 'team' ? last.id : null;
  useEffect(() => {
    if (!open) {
      heardRef.current = undefined;
      return;
    }
    if (!heardRef.current) {
      heardRef.current = {
        since: Date.now(),
        teamId: deviceId ? undefined : null,
      };
    }
    const heard = heardRef.current;
    if (heard.teamId === undefined) {
      if (dataUpdatedAt >= heard.since) heard.teamId = answerId;
      return;
    }
    if (answerId && answerId !== heard.teamId) {
      heard.teamId = answerId;
      playSupportSound('received');
    }
  }, [open, deviceId, dataUpdatedAt, answerId]);

  // There is a sheet to pick from only while there is an account.
  const sheetShown = picking && Boolean(address);

  // While a record is picked, the rest of the conversation is out of reach.
  // After that the focus goes back to where it was, or to the input where a
  // record was picked: the question about it comes next.
  useLayoutEffect(() => {
    bodyRef.current?.toggleAttribute('inert', sheetShown);
    if (sheetShown) return;
    afterPickingRef.current?.focus({ preventScroll: true });
    afterPickingRef.current = null;
  }, [sheetShown]);

  const openPicker = () => {
    const { activeElement } = document;
    afterPickingRef.current =
      activeElement instanceof HTMLElement ? activeElement : null;
    setPicking(true);
  };

  const pick = (option: RecordOption) => {
    if (!address) return;
    setPicked({ ...option, address, attached: true });
    // Asked of another record, these are new questions.
    const questions = recordQuestions(option.record);
    setAsked((list) => list.filter((item) => !questions.includes(item)));
    afterPickingRef.current = inputRef.current;
  };

  /** Puts the sheet away, with the record that was picked from it, if any. */
  const closePicker = (option?: RecordOption) => {
    if (option) pick(option);
    setPicking(false);
  };

  const soundLabel = t(`page.terminal.support.sound.${soundOn ? 'on' : 'off'}`);

  const body = (
    <>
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
        <button
          type="button"
          aria-label={soundLabel}
          title={soundLabel}
          className={cn(iconButtonClassName, 'ml-auto')}
          onClick={() => setSupportSound(!soundOn)}
        >
          {soundOn ? (
            <RcIconSoundOnCC className="h-18 w-18" />
          ) : (
            <RcIconSoundOffCC className="h-18 w-18" />
          )}
        </button>
        <LanguageMenu
          open={languagesOpen}
          onToggle={setLanguagesOpen}
          className={iconButtonClassName}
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

        {messages.map((message) => {
          const sentImage = sentImages.get(message.id);
          return (
            <ChatBubble
              key={message.id}
              mine={message.sender === 'user'}
              text={message.content}
              note={message.record && <RecordCard record={message.record} />}
            >
              {message.pages && <PageLinks pages={message.pages} />}
              {sentImage ? (
                <SupportImage
                  blob={sentImage}
                  alt={t('page.terminal.support.image.alt')}
                  className={imageUnder(message.content)}
                />
              ) : (
                message.hasAttachment && (
                  <span className={cn(noteClassName, 'block')}>
                    {t('page.terminal.support.attachmentHidden')}
                  </span>
                )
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
          );
        })}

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
          >
            {item.message.image && (
              <SupportImage
                blob={item.message.image}
                alt={t('page.terminal.support.image.alt')}
                className={imageUnder(item.message.content)}
              />
            )}
          </ChatBubble>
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

      <SupportFooter
        inputRef={inputRef}
        pageId={pageId}
        pageLabel={pageLabel}
        address={address}
        record={picked?.record}
        recordKey={picked?.key}
        attached={Boolean(picked?.attached)}
        asked={asked}
        covered={covered}
        sending={sending}
        answering={sending || awaitingReply}
        canPick={Boolean(address)}
        onSubmit={submit}
        onPick={openPicker}
        onPickIntent={() => {
          if (address) prefetchRecentRecords(queryClient, address);
        }}
        onDetach={() => setPicked(null)}
      />
    </>
  );

  return (
    <section
      role="dialog"
      aria-labelledby={titleId}
      className={cn(
        'fixed right-(--dock-panel-x) bottom-(--dock-panel-y) z-[60] h-(--dock-panel-h) w-(--dock-panel-w) origin-(--dock-fold-origin) flex-col overflow-hidden rounded-[16px] border border-solid border-term-brand-disable bg-term-bg-1 font-term text-term-title-1 shadow-[0_18px_48px_var(--term-mask)] transition-[scale,opacity,display] transition-discrete motion-reduce:transition-none',
        // Out of its entry and back into it. Each way takes the pace of
        // where it is going, and the closed one is gone once it got there.
        open
          ? 'flex duration-[260ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] starting:scale-(--dock-fold-scale) starting:opacity-0'
          : 'pointer-events-none hidden scale-(--dock-fold-scale) opacity-0 duration-200 ease-in'
      )}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        if (languagesOpen) setLanguagesOpen(false);
        else closeSupport();
      }}
    >
      {/* One step lighter than the page, as a dialog's ground is. */}
      <div
        ref={bodyRef}
        className="flex min-h-0 flex-1 flex-col bg-term-card-bg-medium"
      >
        {body}
      </div>
      {/* Over the conversation and inside it: the page stays in use. */}
      {sheetShown && address && (
        <RecordPicker
          key={address}
          address={address}
          selectedKey={picked?.attached ? picked.key : undefined}
          onClose={closePicker}
        />
      )}
    </section>
  );
}
