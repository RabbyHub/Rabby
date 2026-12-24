import i18n from 'i18next';
import type {
  SupportAgent,
  SupportDesk,
  SupportMessage,
} from '../support/supportTransport';
import { later, say } from './shared';
import type { Text } from './shared';
import { answerSupport } from './supportAnswers';

// Stand-ins for the two sides of the conversation, to try it before the
// real services are connected.
//
// - The agent answers from the texts in ./supportAnswers and keeps nothing:
//   each answer is made from what comes with the question. It hands the
//   session over where it has no answer, or where the user asks for a person
//   ("human", "人工", "客服").
// - The desk is one made-up person. Taking a session over, it greets after a
//   moment; it answers every message with the same line; and it ends the
//   session once the user says the matter is settled ("thanks", "solved",
//   "谢谢", "解决了"). What it said is kept in this tab's memory until it is
//   read, so a reload makes it forget the sessions it had.

const AGENT_DELAY_MS = 900;
/** A person takes longer. */
const DESK_DELAY_MS = 3_000;

const ALLOWED_REPLY: Text = {
  en:
    'Pick the transaction with the button left of the input and send your question again.',
  zh: '点输入框左边的按钮选中那笔交易，再把问题发给我。',
};
const DECLINED_REPLY: Text = {
  en: 'That’s fine. Which step went wrong, and what did you see?',
  zh: '好的，不附带也可以。能再说一下是哪一步出的问题、当时看到了什么吗？',
};
const DESK_GREETING: Text = {
  en:
    'Hi, I am with the Rabby team. I have read the conversation above and will look into it.',
  zh: '你好，我是 Rabby 团队的客服。上面的对话我已经看到了，这就帮你看。',
};
const DESK_NOTED: Text = {
  en: 'Got it. I will reply here once I have checked.',
  zh: '收到，我看完在这里回复你。',
};
const DESK_GOODBYE: Text = {
  en:
    'Glad that is settled. I am ending this conversation now. Start a new one whenever you need.',
  zh: '好的，问题解决就好。这次会话我先结束了，有需要随时再来。',
};
const SETTLED = /thanks|thank you|solved|resolved|谢谢|解决了|没问题了/i;

export const mockSupportAgent: SupportAgent = {
  // A picture is not looked at: all that is known of it is that it came.
  sendsImages: true,

  answer: ({ message: { content, question, record, image }, language }) =>
    later(
      () =>
        answerSupport({
          content,
          question,
          record,
          pictured: Boolean(image),
          language,
        }),
      AGENT_DELAY_MS
    ),

  answerAsk: ({ allow, language }) =>
    later(
      () => ({
        content: say(allow ? ALLOWED_REPLY : DECLINED_REPLY, language),
      }),
      AGENT_DELAY_MS
    ),
};

type DeskSession = {
  /** What the person said, the oldest first. */
  messages: SupportMessage[];
  ended: boolean;
};

const deskSessions = new Map<string, DeskSession>();
const listeners = new Set<() => void>();
let nextId = 0;

const deskSessionOf = (sessionId: string) => {
  let session = deskSessions.get(sessionId);
  if (!session) {
    session = { messages: [], ended: false };
    deskSessions.set(sessionId, session);
  }
  return session;
};

/** The person says something after a while, and may end the session by it. */
const sayLater = (sessionId: string, text: Text, ends = false) => {
  setTimeout(() => {
    const session = deskSessionOf(sessionId);
    if (session.ended) return;
    session.messages.push({
      // Told apart from what was said before a reload, too.
      id: `mock-desk-${Date.now()}-${nextId++}`,
      sender: 'team',
      content: say(text, i18n.language || 'en'),
      createdAt: Date.now(),
      hasAttachment: false,
    });
    session.ended = ends;
    listeners.forEach((listener) => listener());
  }, DESK_DELAY_MS);
};

export const mockSupportDesk: SupportDesk = {
  sendsImages: true,

  async open({ sessionId }) {
    sayLater(sessionId, DESK_GREETING);
  },

  async send({ sessionId, message: { content } }) {
    if (deskSessionOf(sessionId).ended) {
      throw new Error('The session has ended');
    }
    const settled = SETTLED.test(content);
    sayLater(sessionId, settled ? DESK_GOODBYE : DESK_NOTED, settled);
  },

  async read({ sessionId, after }) {
    const { messages, ended } = deskSessionOf(sessionId);
    // Not found, as after a reload, all that was said since is new.
    const from = messages.findIndex(({ id }) => id === after) + 1;
    return { messages: messages.slice(from).map((m) => ({ ...m })), ended };
  },

  async end({ sessionId }) {
    deskSessionOf(sessionId).ended = true;
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
