import { mockSupportTransport } from '../mocks';
import type { SupportQuestion } from './questions';
import type { SupportRecord } from './records';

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
  /** What the user attached to a question. */
  record?: SupportRecord;
  /**
   * The pages an answer leads to, by page id (see ./pages). Their buttons are
   * the only links in a conversation.
   */
  pages?: string[];
  /**
   * The question an answer was about, where the service tells. The next one
   * worth asking follows from it (see `followUp` in ./questions).
   */
  covers?: SupportQuestion;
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
  /**
   * Besides its text a message carries the page it was sent from and what the
   * user attached to it.
   */
  sendMessage(params: {
    deviceId: string;
    content: string;
    page: string;
    /** Set when it is one of the offered questions. */
    question?: SupportQuestion;
    record?: SupportRecord;
    /** A picture the user pasted, already drawn anew (see ./image). */
    image?: Blob;
  }): Promise<SupportMessage>;
  /**
   * Whether a message can carry a picture. Where it cannot, none can be
   * pasted: a picture is never dropped on the way.
   */
  sendsImages?: boolean;
  /** Answers what a message asks to attach, where the service can ask. */
  answerAsk?(params: {
    deviceId: string;
    messageId: string;
    allow: boolean;
  }): Promise<void>;
  /** Tells of a change at once, where the service can. It is polled too. */
  subscribe?(listener: () => void): () => void;
};

// Integration with the real service is on hold: for now the conversation
// runs on a stand-in that answers by itself and stays in this tab, in every
// build, and the page does not say so. It has to go before a release. To go
// live, put `clientFeedbackTransport` (./clientFeedbackTransport) here; what
// it should send of `question` and `record`, and where an answer's `pages`
// come from, is still to be agreed with the service.
export const supportTransport: SupportTransport = mockSupportTransport;
