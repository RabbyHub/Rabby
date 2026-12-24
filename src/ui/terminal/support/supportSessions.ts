import { useSyncExternalStore } from 'react';
import type { SupportQuestion } from './questions';
import type { SupportMessage, SupportTurn } from './supportTransport';

// The sessions of the conversation, and what was said in each. They live on
// this page: the agent keeps nothing between two questions, so where a
// session begins and ends, and what of it goes along with a question, is
// decided here, together with the user (see `entryTarget`).
//
// - They are kept in this page's localStorage, like the terminal's other own
//   data, within the limits below, and are tied to no address.
// - A picture is not kept, nor anything typed that was not sent. A record
//   names no address and no hash (see ./records).
// - Locking the wallet takes the conversation off the screen and out of
//   memory. Unlocked, it is read from here again.

const STORAGE_KEY = 'rabby:terminal:support-sessions';
const VERSION = 1;
export const MAX_SESSIONS = 20;
export const MAX_SESSION_ITEMS = 200;
/** In characters of what is stored. */
const MAX_STORED_LENGTH = 500_000;
/** How much of a session goes along with a question. */
const CONTEXT_TURNS = 20;

/** What happened to a session, said in it between the messages. */
export type SessionEventKind = 'handoff' | 'endedByTeam' | 'endedByUser';

export type SessionMessage = SupportMessage & {
  /** The user's: set when it is one of the offered questions. */
  question?: SupportQuestion;
  /** The user's: the page it was sent from. */
  page?: string;
  /** The user's: not accepted yet, or never (see ./supportDelivery). */
  pending?: boolean;
};

export type SessionEvent = {
  id: string;
  createdAt: number;
  event: SessionEventKind;
};

export type SessionItem = SessionMessage | SessionEvent;

export const isSessionEvent = (item: SessionItem): item is SessionEvent =>
  'event' in item;

export type SupportSession = {
  /** Random, and tied to no address. */
  id: string;
  startedAt: number;
  /** When something was last said in it, or when it was ended. */
  updatedAt: number;
  /** Who answers: the agent, until it hands the session to the desk. */
  handler: 'agent' | 'desk';
  /** The agent handed it over, and the desk has not taken it yet. */
  handoffDue?: boolean;
  /** The last message read from the desk. */
  deskCursor?: string;
  /** Set once it is over. From then on it is only read. */
  ended?: { by: 'user' | 'team'; at: number };
  /** What came while it was not shown. */
  unread: number;
  /** The oldest first. */
  items: SessionItem[];
};

const listeners = new Set<() => void>();
/** What is kept where storage is blocked or full: it then lasts until reload. */
let memory: string | null = null;
/** What was read last. Dropped when another tab writes. */
let cached: SupportSession[] | undefined;

const readStored = () => {
  if (memory !== null) return memory;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const parse = (raw: string | null): SupportSession[] => {
  if (!raw) return [];
  try {
    const stored = JSON.parse(raw);
    if (stored?.version !== VERSION || !Array.isArray(stored.sessions)) {
      return [];
    }
    return stored.sessions.filter(
      (session: Partial<SupportSession> | null) =>
        typeof session?.id === 'string' && Array.isArray(session.items)
    );
  } catch {
    return [];
  }
};

const serialize = (sessions: SupportSession[]) =>
  JSON.stringify({ version: VERSION, sessions });

/** A session the team took over and has not ended. It is never dropped. */
export const isLiveDeskSession = ({ handler, ended }: SupportSession) =>
  handler === 'desk' && !ended;

/** The most lately used first. */
export const byLatestSession = (a: SupportSession, b: SupportSession) =>
  b.updatedAt - a.updatedAt;

/**
 * Keeps the sessions within their limits: the last of what was said in
 * each, and of the sessions those used last.
 */
export const fitSupportSessions = (sessions: SupportSession[]) => {
  let kept = sessions.map((session) =>
    session.items.length > MAX_SESSION_ITEMS
      ? { ...session, items: session.items.slice(-MAX_SESSION_ITEMS) }
      : session
  );
  let raw = serialize(kept);
  while (kept.length > MAX_SESSIONS || raw.length > MAX_STORED_LENGTH) {
    const oldest = kept
      .filter((session) => !isLiveDeskSession(session))
      .sort(byLatestSession)
      .pop();
    if (!oldest) break;
    kept = kept.filter((session) => session !== oldest);
    raw = serialize(kept);
  }
  return { kept, raw };
};

export const getSupportSessions = () => {
  if (!cached) cached = parse(readStored());
  return cached;
};

/**
 * Changes the sessions as storage holds them at this moment: another tab
 * may have written since they were read here.
 */
export const updateSupportSessions = (
  change: (sessions: SupportSession[]) => SupportSession[]
) => {
  const { kept, raw } = fitSupportSessions(change(parse(readStored())));
  try {
    localStorage.setItem(STORAGE_KEY, raw);
    memory = null;
  } catch {
    memory = raw;
  }
  cached = kept;
  listeners.forEach((listener) => listener());
};

export const updateSupportSession = (
  id: string,
  change: (session: SupportSession) => SupportSession
) =>
  updateSupportSessions((sessions) =>
    sessions.map((session) => (session.id === id ? change(session) : session))
  );

export const findSupportSession = (id: string | null) =>
  id ? getSupportSessions().find((session) => session.id === id) : undefined;

/** The session was shown: what came in it is read. */
export const markSupportSessionRead = (id: string) => {
  if (!findSupportSession(id)?.unread) return;
  updateSupportSession(id, (session) => ({ ...session, unread: 0 }));
};

const subscribe = (listener: () => void) => {
  // Another terminal tab wrote, or storage was cleared.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    cached = undefined;
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

export const useSupportSessions = () =>
  useSyncExternalStore(subscribe, getSupportSessions);

/**
 * Where the quick entry leads. Neither the time that passed nor what was
 * said tells reliably whether the user comes back to the same matter, so
 * the user is asked, except where there is nothing to ask:
 *
 * - a session with something unread is the one to read, the latest first;
 * - a session the team took over goes on until it is ended, by the team or
 *   by the user;
 * - after an ended session, or without any, a new one begins.
 *
 * Otherwise the last session is shown, and the user chooses to go on with
 * it or to start a new one.
 */
export const entryTarget = (
  sessions: SupportSession[]
): { sessionId: string | null; choosing: boolean } => {
  const latestFirst = [...sessions].sort(byLatestSession);
  const unread = latestFirst.find((session) => session.unread > 0);
  if (unread) return { sessionId: unread.id, choosing: false };
  const [latest] = latestFirst;
  if (!latest || latest.ended) return { sessionId: null, choosing: false };
  return { sessionId: latest.id, choosing: latest.handler === 'agent' };
};

/**
 * What goes along with a question: the last of what was said in its session
 * before the message `before`, as it was sent. Nothing that still waits to
 * be sent, and nothing of another session.
 */
export const contextOf = (
  session: SupportSession | undefined,
  before?: string
): SupportTurn[] => {
  if (!session) return [];
  const until = before
    ? session.items.findIndex(({ id }) => id === before)
    : -1;
  return (until < 0 ? session.items : session.items.slice(0, until))
    .filter(
      (item): item is SessionMessage => !isSessionEvent(item) && !item.pending
    )
    .slice(-CONTEXT_TURNS)
    .map(({ sender, content, question, record, hasAttachment }) => ({
      sender,
      content,
      ...(question && { question }),
      ...(record && { record }),
      ...(hasAttachment && { pictured: true }),
    }));
};

/** What a session is known by in the list: the first the user said in it. */
export const firstQuestionOf = ({ items }: SupportSession) =>
  items.find(
    (item): item is SessionMessage =>
      !isSessionEvent(item) && item.sender === 'user'
  );
