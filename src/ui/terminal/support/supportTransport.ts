import { mockSupportTransport } from './mockSupportTransport';

/** What the team asks the user to attach, and the answer once given. */
export type SupportAsk = {
  /** What would be attached, in words. */
  label: string;
  answer?: 'allowed' | 'declined';
};

export type SupportMessage = {
  id: string;
  sender: 'user' | 'team';
  content: string;
  createdAt: number;
  /** A picture or a video came with it. They are not loaded. */
  hasAttachment: boolean;
  ask?: SupportAsk;
};

export type SupportMessagesPage = {
  messages: SupportMessage[];
  total: number;
};

/** The service behind the conversation with the team. */
export type SupportTransport = {
  /** Counted from the newest message: the first page is the latest. */
  getMessages(params: {
    deviceId: string;
    start: number;
    limit: number;
  }): Promise<SupportMessagesPage>;
  /** How many replies the user has not read yet. */
  getUnreadCount(deviceId: string): Promise<number>;
  /** Besides its text a message carries the page it was sent from. */
  sendMessage(params: {
    deviceId: string;
    content: string;
    page: string;
  }): Promise<SupportMessage>;
  /** Answers what a message asks to attach, where the service can ask. */
  answerAsk?(params: {
    deviceId: string;
    messageId: string;
    allow: boolean;
  }): Promise<void>;
  /** Tells of a change at once, where the service can. It is polled too. */
  subscribe?(listener: () => void): () => void;
  /** Only on a stand-in for the real service: a note for the conversation. */
  notice?(language: string): string;
};

// Integration with the real service is on hold: for now the conversation
// runs on a stand-in that answers by itself and stays in this tab. To go
// live, put `clientFeedbackTransport` (./clientFeedbackTransport) here.
// Nothing else changes.
export const supportTransport: SupportTransport = mockSupportTransport;
