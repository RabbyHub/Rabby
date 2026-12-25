import i18n from 'i18next';
import { create } from 'zustand';
import { playSupportSound } from './sound';
import {
  contextOf,
  findSupportSession,
  getSupportSessions,
  isSessionEvent,
  updateSupportSession,
  updateSupportSessions,
} from './supportSessions';
import type {
  SessionEvent,
  SessionEventKind,
  SessionItem,
  SessionMessage,
  SupportSession,
} from './supportSessions';
import { useSupportStore } from './supportStore';
import { supportAgent, supportDesk } from './supportTransport';
import type { SupportOutgoing, SupportReply } from './supportTransport';

// What the user sends, and what comes back for it.
//
// - A message is put in its session at once, marked as pending until the
//   other side has it: the agent's answer, or the desk's word that it came.
//   Pending and not on its way from this tab, it was not sent, and is the
//   user's to send again or remove. It is never sent again by itself: it may
//   have arrived even though the answer to it was lost.
// - The agent is given what was said in the session before the message
//   (see `contextOf`). Once it hands a session over, all that follows goes
//   to the desk, until the session is ended.
// - A sound tells of a message that went, and of an answer the user is shown
//   or is newly led to by the dot on the entry (see ./sound).
// - Locking the wallet is a session boundary: what comes back after it is
//   dropped.

type Delivery = {
  /** The messages on their way from this tab. */
  sending: string[];
  /** The sessions that are being handed over, or owe a further answer. */
  answering: string[];
};

export const useSupportDelivery = create<Delivery>(() => ({
  sending: [],
  answering: [],
}));

/**
 * The pictures the user sent, by the message they went with. They are drawn
 * from this page's memory, while it lasts: the service's copy is not loaded,
 * as no attachment is.
 */
const images = new Map<string, Blob>();

export const supportImageOf = (messageId: string) => images.get(messageId);

/** Counts the locks. */
let epoch = 0;

export const resetSupportDelivery = () => {
  epoch += 1;
  images.clear();
  useSupportDelivery.setState({ sending: [], answering: [] });
};

const begin = (list: keyof Delivery, id: string) =>
  useSupportDelivery.setState((state) => ({
    ...state,
    [list]: [...state[list], id],
  }));

const finish = (list: keyof Delivery, id: string, at: number) => {
  if (at !== epoch) return;
  useSupportDelivery.setState((state) => {
    const index = state[list].indexOf(id);
    return {
      ...state,
      [list]: state[list].filter((_, position) => position !== index),
    };
  });
};

/** Whether the agent can ask the user to attach something. */
export const supportCanAsk = Boolean(supportAgent.answerAsk);

/** Whether a picture can go with a message, to the one who answers. */
export const supportSendsImages = (handler: SupportSession['handler']) =>
  Boolean((handler === 'desk' ? supportDesk : supportAgent).sendsImages);

const newId = () => crypto.randomUUID();

const eventItem = (event: SessionEventKind): SessionEvent => ({
  id: newId(),
  createdAt: Date.now(),
  event,
});

const isNews = (item: SessionItem) =>
  isSessionEvent(item) ? item.event === 'endedByTeam' : item.sender === 'team';

/**
 * Adds what came for a session, once: another tab may have read the same
 * from the desk. A session that is over takes nothing more.
 */
const receive = (
  sessionId: string,
  items: SessionItem[],
  change: Partial<SupportSession> = {}
) => {
  const { open, sessionId: shownId } = useSupportStore.getState();
  const shown = open && shownId === sessionId;
  // The dot on the entry is news once, when it comes up.
  const dotted = getSupportSessions().some(({ unread }) => unread > 0);
  let news = 0;
  updateSupportSession(sessionId, (session) => {
    if (session.ended) return session;
    const known = new Set(session.items.map(({ id }) => id));
    const added = items.filter(({ id }) => !known.has(id));
    news = added.filter(isNews).length;
    return {
      ...session,
      ...change,
      updatedAt: added.length ? Date.now() : session.updatedAt,
      unread: shown ? 0 : session.unread + news,
      items: [...session.items, ...added],
    };
  });
  if (news && (shown || !dotted)) playSupportSound('received');
};

/**
 * Hands a session to the desk, with what was said in it. Until the desk has
 * taken it, the session is due to it: the next message tries again, and so
 * can the user.
 */
const handOver = async (sessionId: string) => {
  const at = epoch;
  const session = findSupportSession(sessionId);
  if (!session || session.ended || session.handler === 'desk') return;
  if (useSupportDelivery.getState().answering.includes(sessionId)) return;
  const asked = [...session.items]
    .reverse()
    .find(
      (item): item is SessionMessage =>
        !isSessionEvent(item) && item.sender === 'user'
    );
  begin('answering', sessionId);
  try {
    await supportDesk.open({
      sessionId,
      context: contextOf(session),
      page: asked?.page ?? '',
    });
    if (at !== epoch) return;
    receive(sessionId, [eventItem('handoff')], {
      handler: 'desk',
      handoffDue: undefined,
    });
  } catch {
    // It stays due.
  } finally {
    finish('answering', sessionId, at);
  }
};

export const retrySupportHandoff = (sessionId: string) =>
  void handOver(sessionId);

const takeReply = (sessionId: string, { handoff, ...reply }: SupportReply) => {
  receive(
    sessionId,
    [
      {
        ...reply,
        id: newId(),
        sender: 'team',
        createdAt: Date.now(),
        hasAttachment: false,
      },
    ],
    handoff ? { handoffDue: true } : {}
  );
  if (handoff) void handOver(sessionId);
};

const settle = (sessionId: string, messageId: string) =>
  updateSupportSession(sessionId, (session) => ({
    ...session,
    items: session.items.map(
      (item): SessionItem =>
        item.id === messageId && !isSessionEvent(item)
          ? { ...item, pending: undefined }
          : item
    ),
  }));

const deliver = async (sessionId: string, messageId: string) => {
  const at = epoch;
  if (useSupportDelivery.getState().sending.includes(messageId)) return;
  let session = findSupportSession(sessionId);
  const message = session?.items.find(({ id }) => id === messageId);
  if (
    !session ||
    session.ended ||
    !message ||
    isSessionEvent(message) ||
    !message.pending
  ) {
    return;
  }
  const outgoing: SupportOutgoing = {
    content: message.content,
    page: message.page ?? '',
    question: message.question,
    record: message.record,
    image: images.get(messageId),
  };
  begin('sending', messageId);
  try {
    if (session.handoffDue) {
      await handOver(sessionId);
      if (at !== epoch) return;
      session = findSupportSession(sessionId);
      // Not taken over yet: the message waits with the session.
      if (session?.handler !== 'desk') return;
    }
    if (session.handler === 'desk') {
      await supportDesk.send({ sessionId, message: outgoing });
      if (at !== epoch) return;
      settle(sessionId, messageId);
      playSupportSound('sent');
      return;
    }
    // The agent gives no sign of a question before its answer: the sound
    // tells that it went.
    playSupportSound('sent');
    const reply = await supportAgent.answer({
      sessionId,
      context: contextOf(session, messageId),
      message: outgoing,
      language: i18n.language || 'en',
    });
    if (at !== epoch) return;
    settle(sessionId, messageId);
    takeReply(sessionId, reply);
  } catch {
    // It stays pending, for the user to send again or remove.
  } finally {
    finish('sending', messageId, at);
  }
};

/**
 * Puts a message in its session and sends it. Where there is no session
 * yet, this begins one. Tells the session's id at once, or null where
 * nothing can be sent: the session is over.
 */
export const sendSupportMessage = (
  sessionId: string | null,
  { image, ...outgoing }: SupportOutgoing
) => {
  if (findSupportSession(sessionId)?.ended) return null;
  const now = Date.now();
  const id = sessionId ?? newId();
  const message: SessionMessage = {
    ...outgoing,
    id: newId(),
    sender: 'user',
    createdAt: now,
    hasAttachment: Boolean(image),
    pending: true,
  };
  if (image) images.set(message.id, image);
  updateSupportSessions((sessions) => {
    const session: SupportSession = sessions.find(
      (candidate) => candidate.id === id
    ) ?? {
      id,
      startedAt: now,
      updatedAt: now,
      handler: 'agent',
      unread: 0,
      items: [],
    };
    // Ended meanwhile, in another tab.
    if (session.ended) return sessions;
    return [
      ...sessions.filter((candidate) => candidate.id !== id),
      { ...session, updatedAt: now, items: [...session.items, message] },
    ];
  });
  void deliver(id, message.id);
  return id;
};

/** Sends again a message that was not sent. */
export const retrySupportMessage = (sessionId: string, messageId: string) =>
  void deliver(sessionId, messageId);

/** Whether a message that was not sent can go again, whole. */
export const canRetrySupportMessage = ({ id, hasAttachment }: SessionMessage) =>
  // Its picture is gone with the page's memory: a picture is never dropped
  // on the way, so what is left of the message can only be removed.
  !hasAttachment || images.has(id);

/** Takes away a message that was not sent. */
export const removeSupportMessage = (sessionId: string, messageId: string) => {
  images.delete(messageId);
  updateSupportSessions((sessions) =>
    sessions.flatMap((session) => {
      if (session.id !== sessionId) return [session];
      const items = session.items.filter(
        (item) => item.id !== messageId || isSessionEvent(item) || !item.pending
      );
      // A session that never held more is gone with it.
      return items.length ? [{ ...session, items }] : [];
    })
  );
};

/**
 * Answers what a message asks to attach. The answer holds for that one
 * message: nothing is attached later on the strength of it.
 */
export const answerSupportAsk = async ({
  sessionId,
  messageId,
  allow,
}: {
  sessionId: string;
  messageId: string;
  allow: boolean;
}) => {
  const at = epoch;
  let answered = false;
  updateSupportSession(sessionId, (session) => ({
    ...session,
    items: session.items.map(
      (item): SessionItem => {
        if (
          item.id !== messageId ||
          isSessionEvent(item) ||
          !item.ask ||
          item.ask.answer
        ) {
          return item;
        }
        answered = true;
        return {
          ...item,
          ask: { ...item.ask, answer: allow ? 'allowed' : 'declined' },
        };
      }
    ),
  }));
  const session = findSupportSession(sessionId);
  if (
    !answered ||
    !session ||
    session.ended ||
    session.handler !== 'agent' ||
    !supportAgent.answerAsk
  ) {
    return;
  }
  begin('answering', sessionId);
  try {
    const reply = await supportAgent.answerAsk({
      sessionId,
      context: contextOf(session),
      allow,
      language: i18n.language || 'en',
    });
    if (at !== epoch) return;
    takeReply(sessionId, reply);
  } catch {
    // The answer stays on its card.
  } finally {
    finish('answering', sessionId, at);
  }
};

/**
 * The user ends a session. It is over on this page whether or not the desk
 * can be told.
 */
export const endSupportSession = async (sessionId: string) => {
  const session = findSupportSession(sessionId);
  if (!session || session.ended) return;
  const now = Date.now();
  updateSupportSession(sessionId, (current) =>
    current.ended
      ? current
      : {
          ...current,
          ended: { by: 'user', at: now },
          updatedAt: now,
          unread: 0,
          items: [...current.items, eventItem('endedByUser')],
        }
  );
  if (session.handler !== 'desk') return;
  try {
    await supportDesk.end?.({ sessionId });
  } catch {
    // Nothing more is read from it either way.
  }
};

/**
 * Reads what the team said in a session it took over, and whether it ended
 * it. Tells the last message read.
 */
export const syncSupportDesk = async (sessionId: string) => {
  const at = epoch;
  const session = findSupportSession(sessionId);
  if (!session || session.ended || session.handler !== 'desk') return null;
  const { messages, ended } = await supportDesk.read({
    sessionId,
    after: session.deskCursor,
  });
  const last = messages[messages.length - 1];
  const cursor = last?.id ?? session.deskCursor ?? null;
  if (at !== epoch) return cursor;
  receive(
    sessionId,
    [...messages, ...(ended ? [eventItem('endedByTeam')] : [])],
    {
      ...(last && { deskCursor: last.id }),
      ...(ended && { ended: { by: 'team' as const, at: Date.now() } }),
    }
  );
  return cursor;
};
