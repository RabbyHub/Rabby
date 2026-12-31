import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  RcIconChevronRightCC,
  RcIconCloseCC,
  RcIconHistoryCC,
  RcIconSoundOffCC,
  RcIconSoundOnCC,
} from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';
import {
  ChatBubble,
  ChatEvent,
  ChatLog,
  ChatThinking,
} from '../components/Chat';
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
import { DeskStrip, SessionChoice, SessionEnded } from './SessionBars';
import { SessionHistory } from './SessionHistory';
import { setSupportSound, useSupportSound } from './sound';
import { headForSpot } from './spot';
import {
  answerSupportAsk,
  canRetrySupportMessage,
  endSupportSession,
  removeSupportMessage,
  retrySupportHandoff,
  retrySupportMessage,
  sendSupportMessage,
  supportCanAsk,
  supportImageOf,
  supportSendsImages,
  useSupportDelivery,
} from './supportDelivery';
import { SupportFooter } from './SupportFooter';
import type { SupportSubmit } from './SupportFooter';
import { SupportImage } from './SupportImage';
import {
  isSessionEvent,
  markSupportSessionRead,
  useSupportSessions,
} from './supportSessions';
import type { SessionItem, SessionMessage } from './supportSessions';
import {
  adoptSupportSession,
  clearClicked,
  closeSupport,
  continueSupportSession,
  showSupportSession,
  startSupportSession,
  useSupportStore,
} from './supportStore';
import type { SupportAsk } from './supportTransport';
import type { DragHandlers } from './useDrag';

const NO_ITEMS: SessionItem[] = [];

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
  /** An answer is on its way already: one at a time. */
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
 * - It shows one session at a time (see ./supportSessions): the one the
 *   entry led to, a new one, or one picked from their list, which opens on
 *   a sheet over the conversation. What is typed, chosen and asked belongs
 *   to the session shown, and starts over with another.
 * - An agent answers first. Where it has no answer the session goes to a
 *   person of the team, which the conversation says: from then on that
 *   person answers, until the team or the user ends the session. A session
 *   that is over is only read.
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
  address,
  dragHandlers,
}: {
  /** The page behind the conversation. */
  pageId: string;
  /** The current account's. Unset while it is being read. */
  address?: string;
  /** The conversation is moved by its header. */
  dragHandlers: DragHandlers;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    open,
    openings,
    clicked,
    sessionId,
    choosing,
    turns,
  } = useSupportStore();
  const sessions = useSupportSessions();
  const delivery = useSupportDelivery();
  const [languagesOpen, setLanguagesOpen] = useState(false);
  /** What lies over the conversation, if anything. */
  const [sheet, setSheet] = useState<'records' | 'history' | null>(null);
  const [lastPicked, setPicked] = useState<Picked | null>(null);
  const [asked, setAsked] = useState<SupportQuestion[]>([]);
  // The offered question the last message was, if it was one.
  const [topic, setTopic] = useState<SupportQuestion | null>(null);
  const [turn, setTurn] = useState(turns);
  const soundOn = useSupportSound();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** The button that stands where the input would be. */
  const footButtonRef = useRef<HTMLButtonElement>(null);
  /** All of the conversation but the sheet over it. */
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Where the focus goes once that sheet is put away. */
  const afterSheetRef = useRef<HTMLElement | null>(null);
  /** The opening and the session the focus was last set for. */
  const focusedForRef = useRef('');
  const titleId = useId();

  // Another session: what was chosen and asked belongs to the one before.
  if (turn !== turns) {
    setTurn(turns);
    setSheet(null);
    setPicked(null);
    setAsked([]);
    setTopic(null);
  }

  // Gone meanwhile, as when another tab removed it, it is a new one again.
  const session = sessions.find(({ id }) => id === sessionId);
  const items = session?.items ?? NO_ITEMS;
  const messages = items.filter(
    (item): item is SessionMessage => !isSessionEvent(item)
  );
  const last = messages[messages.length - 1];
  const ended = Boolean(session?.ended);
  // A person of the team answers, in their own time.
  const withDesk = session?.handler === 'desk';
  // What stands at the foot: the input, the choice to go on with the session
  // or start anew, or the word that the session is over.
  const foot = ended ? 'ended' : choosing && session ? 'choice' : 'input';

  const onItsWay = ({ id }: SessionItem) => delivery.sending.includes(id);
  const sending = items.some(onItsWay);
  // An answer is due, or the session is on its way to the team.
  const awaited =
    sending || Boolean(session && delivery.answering.includes(session.id));
  // One at a time, so that messages arrive in the order they were written,
  // and the agent is asked each question with the answer to the one before.
  const blocked = withDesk ? sending : awaited;
  // What the answer at the end was about: as the agent tells, or else the
  // question it was asked.
  const covered =
    !withDesk && !awaited && last?.sender === 'team'
      ? last.covers ?? topic
      : null;

  // Shown, a session is read: the dot goes.
  const unreadId = open && session && session.unread > 0 ? session.id : null;
  useEffect(() => {
    if (unreadId) markSupportSessionRead(unreadId);
  }, [unreadId]);

  // On opening, and on turning to another session, the focus goes to what
  // comes next: the input, or the button standing in its place. Where the
  // foot changes otherwise, as when the user goes on with the session or
  // the team ends it, what held the focus may be gone with the old foot:
  // the focus follows, unless something on the page holds it.
  useEffect(() => {
    const led = `${openings}:${turns}`;
    const byUser = focusedForRef.current !== led;
    focusedForRef.current = led;
    const { activeElement } = document;
    if (
      !byUser &&
      activeElement !== document.body &&
      !bodyRef.current?.contains(activeElement)
    ) {
      return;
    }
    (foot === 'input' ? inputRef : footButtonRef).current?.focus({
      preventScroll: true,
    });
  }, [openings, turns, foot]);

  // Another account's record is not offered to this one.
  const picked = lastPicked?.address === address ? lastPicked : null;

  const submit: SupportSubmit = ({ content, question, option, image }) => {
    if (blocked || foot !== 'input' || (option && !address)) return false;
    // A record sent with its question is the chosen one from then on.
    const chosen =
      option && address ? { ...option, address, attached: true } : picked;
    // A further question about a record already sent takes it along again.
    const withRecord =
      chosen &&
      (chosen.attached ||
        (question && recordQuestions(chosen.record).includes(question)));
    const sentIn = sendSupportMessage(sessionId, {
      content,
      page: pageId,
      question,
      record: withRecord ? chosen.record : undefined,
      image,
    });
    if (!sentIn) return false;
    // A new session begins with its first message.
    adoptSupportSession(sentIn);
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
    return true;
  };

  // The records are an account's: without one there is no sheet of them.
  const shownSheet = sheet === 'records' && !address ? null : sheet;

  // While a sheet lies over it, the rest of the conversation is out of
  // reach. After that the focus goes back to where it was, or to the input
  // where a record was picked: the question about it comes next.
  useLayoutEffect(() => {
    bodyRef.current?.toggleAttribute('inert', Boolean(shownSheet));
    if (shownSheet) return;
    afterSheetRef.current?.focus({ preventScroll: true });
    afterSheetRef.current = null;
  }, [shownSheet]);

  const openSheet = (which: 'records' | 'history') => {
    const { activeElement } = document;
    afterSheetRef.current =
      activeElement instanceof HTMLElement ? activeElement : null;
    setSheet(which);
  };

  const pick = (option: RecordOption) => {
    if (!address) return;
    setPicked({ ...option, address, attached: true });
    // Asked of another record, these are new questions.
    const questions = recordQuestions(option.record);
    setAsked((list) => list.filter((item) => !questions.includes(item)));
    afterSheetRef.current = inputRef.current;
  };

  /** Puts the sheet away, with the record that was picked from it, if any. */
  const closeRecords = (option?: RecordOption) => {
    if (option) pick(option);
    setSheet(null);
  };

  /** Puts the list away, and shows the session picked from it, if any. */
  const closeHistory = (to?: string | null) => {
    setSheet(null);
    if (to === null) startSupportSession();
    else if (to) showSupportSession(to);
  };

  // A person answers in their own time: until then the last message says
  // that it came, and where the answer will be.
  const lastItem = items[items.length - 1];
  const deskAwaitedId =
    withDesk &&
    !ended &&
    lastItem &&
    !isSessionEvent(lastItem) &&
    lastItem.sender === 'user' &&
    !lastItem.pending
      ? lastItem.id
      : null;
  // Other sessions have something to read.
  const newsElsewhere = sessions.some(
    ({ id, unread }) => unread > 0 && id !== session?.id
  );

  const soundLabel = t(`page.terminal.support.sound.${soundOn ? 'on' : 'off'}`);
  const historyLabel = t('page.terminal.support.history.title');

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
          aria-label={
            newsElsewhere
              ? `${historyLabel}: ${t('page.terminal.support.newReply')}`
              : historyLabel
          }
          title={historyLabel}
          className={cn(iconButtonClassName, 'relative ml-auto')}
          onClick={() => openSheet('history')}
        >
          <RcIconHistoryCC className="h-18 w-18" />
          {newsElsewhere && (
            <span
              aria-hidden="true"
              className="absolute top-4 right-4 h-6 w-6 rounded-full bg-term-red-default"
            />
          )}
        </button>
        <button
          type="button"
          aria-label={soundLabel}
          title={soundLabel}
          className={iconButtonClassName}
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

      {session && withDesk && !ended && (
        <DeskStrip
          key={session.id}
          onEnd={() => void endSupportSession(session.id)}
        />
      )}

      <ChatLog
        // Another session is read from its end, as on opening. The footer
        // starts over with the session too: each has a key of its own, or
        // React takes one for the other and leaves the old log behind.
        key={`log:${turns}`}
        active={open}
        followKey={`${items.length}:${lastItem?.id ?? ''}:${awaited}`}
        label={t('page.terminal.support.title')}
      >
        <ChatBubble text={t('page.terminal.support.greeting')} />

        {items.map((item) => {
          if (isSessionEvent(item)) {
            return (
              <ChatEvent key={item.id}>
                {t(`page.terminal.support.desk.event.${item.event}`)}
              </ChatEvent>
            );
          }
          const image = supportImageOf(item.id);
          // Not on its way from here, it was not sent.
          const going = onItsWay(item);
          return (
            <ChatBubble
              key={item.id}
              mine={item.sender === 'user'}
              text={item.content}
              note={
                <>
                  {item.record && <RecordCard record={item.record} />}
                  {item.pending && going && withDesk && (
                    <span className={noteClassName}>
                      {t('page.terminal.support.sending')}
                    </span>
                  )}
                  {item.pending && !going && session && (
                    <span className="flex items-center gap-8 text-term-caption-1 font-normal text-term-red-default">
                      {t('page.terminal.support.notSent')}
                      {!ended && canRetrySupportMessage(item) && (
                        <button
                          type="button"
                          disabled={blocked}
                          className={wordClassName}
                          onClick={() =>
                            retrySupportMessage(session.id, item.id)
                          }
                        >
                          {t('page.terminal.support.retry')}
                        </button>
                      )}
                      <button
                        type="button"
                        className={wordClassName}
                        onClick={() =>
                          removeSupportMessage(session.id, item.id)
                        }
                      >
                        {t('page.terminal.support.remove')}
                      </button>
                    </span>
                  )}
                  {item.id === deskAwaitedId && (
                    <span className={noteClassName}>
                      {t('page.terminal.support.awaiting')}
                    </span>
                  )}
                </>
              }
            >
              {item.pages && <PageLinks pages={item.pages} />}
              {image ? (
                <SupportImage
                  blob={image}
                  alt={t('page.terminal.support.image.alt')}
                  className={imageUnder(item.content)}
                />
              ) : (
                item.hasAttachment && (
                  <span className={cn(noteClassName, 'block')}>
                    {t('page.terminal.support.attachmentHidden')}
                  </span>
                )
              )}
              {item.ask && (
                <AskCard
                  ask={item.ask}
                  busy={blocked}
                  onAnswer={
                    supportCanAsk && session && !ended && !withDesk
                      ? (allow) =>
                          void answerSupportAsk({
                            sessionId: session.id,
                            messageId: item.id,
                            allow,
                          })
                      : undefined
                  }
                />
              )}
            </ChatBubble>
          );
        })}

        {/* The agent's answer then comes whole. */}
        {awaited && !withDesk && (
          <ChatBubble>
            <ChatThinking label={t('page.terminal.support.awaiting')} />
          </ChatBubble>
        )}

        {/* The agent passed the session on, and the team has not got it. */}
        {session?.handoffDue && !awaited && !ended && (
          <p
            role="alert"
            className={cn(noteClassName, 'm-0 flex gap-8 self-center')}
          >
            {t('page.terminal.support.desk.handoffFailed')}
            <button
              type="button"
              className={wordClassName}
              onClick={() => retrySupportHandoff(session.id)}
            >
              {t('page.terminal.support.retry')}
            </button>
          </p>
        )}
      </ChatLog>

      {foot === 'choice' && (
        <SessionChoice
          focusRef={footButtonRef}
          onContinue={continueSupportSession}
          onNew={startSupportSession}
        />
      )}
      {foot === 'ended' && (
        <SessionEnded focusRef={footButtonRef} onNew={startSupportSession} />
      )}
      {/* Kept while something stands in its place: going on with the
          session finds what was typed. Another session starts it over. */}
      <SupportFooter
        key={`footer:${turns}`}
        inputRef={inputRef}
        pageId={pageId}
        address={address}
        record={picked?.record}
        recordKey={picked?.key}
        attached={Boolean(picked?.attached)}
        asked={asked}
        covered={covered}
        sending={blocked}
        answering={awaited}
        canPick={Boolean(address)}
        assisted={!withDesk}
        sendsImages={supportSendsImages(session?.handler ?? 'agent')}
        hidden={foot !== 'input'}
        onSubmit={submit}
        onPick={() => openSheet('records')}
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
      {shownSheet === 'records' && address && (
        <RecordPicker
          key={address}
          address={address}
          selectedKey={picked?.attached ? picked.key : undefined}
          onClose={closeRecords}
        />
      )}
      {shownSheet === 'history' && (
        <SessionHistory
          currentId={session?.id ?? null}
          onClose={closeHistory}
        />
      )}
    </section>
  );
}
