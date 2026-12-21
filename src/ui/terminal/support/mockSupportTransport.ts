import i18n from 'i18next';
import type { SupportMessage, SupportTransport } from './supportTransport';

// A stand-in for the team, to try the conversation before the real service
// is connected. It answers by itself, keeps the conversation in this tab's
// memory and sends nothing anywhere. Its texts are written here, in two
// languages, and are no part of the product's translations.

type Text = { en: string; zh: string };

const REPLY_DELAY_MS = 900;

const NOTICE: Text = {
  en:
    'Demo conversation: messages stay in this tab and are not sent to the team.',
  zh: '演示对话：消息只留在当前标签页，不会发送给团队。',
};
const FIRST_REPLY: Text = {
  en: 'We’ll look into it. To find the cause we need a little more:',
  zh: '我们来看一下。要定位原因，还需要这些信息：',
};
const LATER_REPLY: Text = {
  en: 'Got it. We’ll reply here once we’ve checked.',
  zh: '收到，我们看完在这里回复你。',
};
const ALLOWED_REPLY: Text = {
  en: 'Thanks, we have it. We’ll reply here once we’ve checked.',
  zh: '收到。我们查完在这里回复你。',
};
const DECLINED_REPLY: Text = {
  en: 'That’s fine. Which step went wrong, and what did you see?',
  zh: '好的，不附带也可以。能再说一下是哪一步出的问题、当时看到了什么吗？',
};
/** What the team asks for when the page's name is not enough, by page. */
const ASKS: Record<string, Text> = {
  assets: {
    en: 'The current address and its token list',
    zh: '当前地址和它的代币列表',
  },
  trade: {
    en: 'The sending address and its latest trade record',
    zh: '发起地址和最近一笔交易记录',
  },
  perps: {
    en: 'The current address and its open positions',
    zh: '当前地址和当前持仓',
  },
};

const say = (text: Text, language = i18n.language) =>
  /^zh/i.test(language || '') ? text.zh : text.en;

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
  message: Pick<SupportMessage, 'sender' | 'content' | 'ask'>
) => {
  const added: SupportMessage = {
    ...message,
    id: `mock-${nextId++}`,
    createdAt: Date.now(),
    hasAttachment: false,
  };
  conversationOf(deviceId).messages.push(added);
  return added;
};

const replyLater = (
  deviceId: string,
  reply: Pick<SupportMessage, 'content' | 'ask'>
) => {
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

  async sendMessage({ deviceId, content, page }) {
    const first = conversationOf(deviceId).messages.length === 0;
    const sent = add(deviceId, { sender: 'user', content });
    replyLater(
      deviceId,
      first
        ? {
            content: say(FIRST_REPLY),
            ask: { label: say(ASKS[page] || ASKS.assets) },
          }
        : { content: say(LATER_REPLY) }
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

  notice: (language) => say(NOTICE, language),
};
