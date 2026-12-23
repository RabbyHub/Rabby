import i18n from 'i18next';
import type {
  SupportMessage,
  SupportTransport,
} from '../support/supportTransport';
import { say as sayIn } from './shared';
import type { Text } from './shared';
import { answerSupport } from './supportAnswers';
import type { SupportReply } from './supportAnswers';

// A stand-in for the team, to try the conversation before the real service
// is connected. It answers by itself, from the texts in ./supportAnswers, and
// keeps the conversation in this tab's memory.

const REPLY_DELAY_MS = 900;

const ALLOWED_REPLY: Text = {
  en:
    'Pick the transaction with the button left of the input and send your question again.',
  zh: '点输入框左边的按钮选中那笔交易，再把问题发给我。',
};
const DECLINED_REPLY: Text = {
  en: 'That’s fine. Which step went wrong, and what did you see?',
  zh: '好的，不附带也可以。能再说一下是哪一步出的问题、当时看到了什么吗？',
};

const say = (text: Text) => sayIn(text, i18n.language || 'en');

type Conversation = {
  /** The oldest first. */
  messages: SupportMessage[];
  /** How many of them the user has loaded. */
  read: number;
};

const conversations = new Map<string, Conversation>();
const listeners = new Set<() => void>();
let nextId = 0;

const conversationOf = (deviceId: string) => {
  let conversation = conversations.get(deviceId);
  if (!conversation) {
    conversation = { messages: [], read: 0 };
    conversations.set(deviceId, conversation);
  }
  return conversation;
};

const add = (
  deviceId: string,
  message: Omit<SupportMessage, 'id' | 'createdAt' | 'hasAttachment'>,
  hasAttachment = false
) => {
  const added: SupportMessage = {
    ...message,
    id: `mock-${nextId++}`,
    createdAt: Date.now(),
    hasAttachment,
  };
  conversationOf(deviceId).messages.push(added);
  return added;
};

const replyLater = (deviceId: string, reply: SupportReply) => {
  setTimeout(() => {
    add(deviceId, { sender: 'team', ...reply });
    listeners.forEach((listener) => listener());
  }, REPLY_DELAY_MS);
};

export const mockSupportTransport: SupportTransport = {
  async getMessages({ deviceId, start, limit }) {
    const conversation = conversationOf(deviceId);
    const newestFirst = [...conversation.messages].reverse();
    // Loading the conversation reads it.
    conversation.read = conversation.messages.length;
    return {
      // Copies, as a response would be: an answer given later is a change.
      messages: newestFirst.slice(start, start + limit).map((message) => ({
        ...message,
        ask: message.ask && { ...message.ask },
      })),
      total: newestFirst.length,
    };
  },

  async getUnreadCount(deviceId) {
    const { messages, read } = conversationOf(deviceId);
    return messages.slice(read).filter(({ sender }) => sender === 'team')
      .length;
  },

  // A picture is not kept: all that is known of it is that it came.
  sendsImages: true,

  async sendMessage({ deviceId, content, question, record, image }) {
    const pictured = Boolean(image);
    const sent = add(deviceId, { sender: 'user', content, record }, pictured);
    const language = i18n.language || 'en';
    replyLater(
      deviceId,
      answerSupport({ content, question, record, pictured, language })
    );
    return { ...sent };
  },

  async answerAsk({ deviceId, messageId, allow }) {
    const asked = conversationOf(deviceId).messages.find(
      ({ id }) => id === messageId
    );
    if (!asked?.ask || asked.ask.answer) return;
    asked.ask.answer = allow ? 'allowed' : 'declined';
    replyLater(deviceId, {
      content: say(allow ? ALLOWED_REPLY : DECLINED_REPLY),
    });
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
