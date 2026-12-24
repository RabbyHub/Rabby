import { mockSupportAgent, mockSupportDesk } from '../mocks';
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

/**
 * What the user sends. Besides its text it carries the page it was sent from
 * and what the user attached to it.
 */
export type SupportOutgoing = {
  /** Empty where a picture goes by itself. */
  content: string;
  /** The page behind the conversation, by its id. */
  page: string;
  /** Set when it is one of the offered questions. */
  question?: SupportQuestion;
  record?: SupportRecord;
  /** A picture the user pasted, already drawn anew (see ./image). */
  image?: Blob;
};

/**
 * One thing said in a session, as the page hands it to the other side. A
 * session lives on this page (see ./supportSessions): the other side knows
 * of it what the page gives, each time.
 */
export type SupportTurn = Pick<SupportMessage, 'sender' | 'content'> & {
  question?: SupportQuestion;
  record?: SupportRecord;
  /** A picture went with it. The picture itself is not given again. */
  pictured?: boolean;
};

export type SupportReply = Pick<
  SupportMessage,
  'content' | 'ask' | 'pages' | 'covers'
> & {
  /** It has no answer: the session goes to the people of the team. */
  handoff?: boolean;
};

/**
 * What answers first. It keeps nothing between two questions: where a
 * session begins and ends, and what of it comes along as `context`, the page
 * decides.
 */
export type SupportAgent = {
  answer(params: {
    /** Tied to no address. Nothing is kept by it. */
    sessionId: string;
    /** What was said before in this session, the oldest first. */
    context: SupportTurn[];
    message: SupportOutgoing;
    language: string;
  }): Promise<SupportReply>;
  /**
   * Whether a message can carry a picture. Where it cannot, none can be
   * pasted: a picture is never dropped on the way.
   */
  sendsImages?: boolean;
  /**
   * Goes on once the user allowed or declined what an answer asked to
   * attach, where it can ask.
   */
  answerAsk?(params: {
    sessionId: string;
    context: SupportTurn[];
    allow: boolean;
    language: string;
  }): Promise<SupportReply>;
};

/**
 * The people of the team. They take a session over where the agent has no
 * answer, answer in their own time, and end it when it is done.
 */
export type SupportDesk = {
  /** Takes a session over, with what was said in it. */
  open(params: {
    sessionId: string;
    context: SupportTurn[];
    page: string;
  }): Promise<void>;
  send(params: { sessionId: string; message: SupportOutgoing }): Promise<void>;
  /**
   * What the team said after the message `after`, the oldest first, and
   * whether it ended the session.
   */
  read(params: {
    sessionId: string;
    after?: string;
  }): Promise<{ messages: SupportMessage[]; ended: boolean }>;
  /** The user ends the session, where the service can be told. */
  end?(params: { sessionId: string }): Promise<void>;
  sendsImages?: boolean;
  /** Tells of a change at once, where the service can. It is polled too. */
  subscribe?(listener: () => void): () => void;
};

// Integration with the real services is on hold: for now both sides are
// stand-ins that answer by themselves and stay in this tab, in every build,
// and the page does not say so. They have to go before a release.
//
// - The agent has no service yet: its contract is `SupportAgent`.
// - For the desk, put `clientFeedbackDesk` (./clientFeedbackDesk) here. What
//   it should send of `question`, `record` and a session's `context`, how
//   the user ends a session, and where an answer's `pages` come from, is
//   still to be agreed with the service.
export const supportAgent: SupportAgent = mockSupportAgent;
export const supportDesk: SupportDesk = mockSupportDesk;
