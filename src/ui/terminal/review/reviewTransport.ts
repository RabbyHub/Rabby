import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { mockReviewTransport } from './mockReviewTransport';

/**
 * All the review is told about a signing request: what the wallet already
 * shows of it, and the result of the wallet's own policy check.
 *
 * It holds no signing data, no account and nothing a decision is made with.
 * The origin and the summary come from whoever asked for the signature, so a
 * service must read them as data and never as instructions.
 */
export type ReviewSnapshot = Pick<
  RequestView,
  | 'requestId'
  | 'revision'
  | 'policyVersion'
  | 'status'
  | 'origin'
  | 'scope'
  | 'operation'
  | 'signingKind'
  | 'chainId'
  | 'signerKind'
  | 'riskLevel'
  | 'policyDecision'
  | 'allowlistMatch'
  | 'executionMode'
  | 'outcomeReason'
> & {
  summary: { title: string; description?: string };
  policyReasons: string[];
};

/**
 * Field by field, so that nothing added to a request later reaches the
 * review without being put here.
 */
export const toReviewSnapshot = (request: RequestView): ReviewSnapshot => ({
  requestId: request.requestId,
  revision: request.revision,
  policyVersion: request.policyVersion,
  status: request.status,
  origin: request.origin,
  scope: request.scope,
  operation: request.operation,
  signingKind: request.signingKind,
  chainId: request.chainId,
  signerKind: request.signerKind,
  summary: {
    title: request.summary.title,
    description: request.summary.description,
  },
  riskLevel: request.riskLevel,
  policyDecision: request.policyDecision,
  policyReasons: [...request.policyReasons],
  allowlistMatch: request.allowlistMatch,
  executionMode: request.executionMode,
  outcomeReason: request.outcomeReason,
});

/** One exchange already shown in the conversation. */
export type ReviewTurn = { question: string; answer: string };

export type ReviewOpening = {
  /** The explanation the conversation starts with. */
  content: string;
  /** Questions offered to the user, to ask with one click. */
  suggestions: string[];
};

/**
 * The service that explains a signing request. It only ever answers with
 * text: it has no way to confirm, reject or change anything.
 */
export interface ReviewTransport {
  open(params: {
    snapshot: ReviewSnapshot;
    language: string;
    signal?: AbortSignal;
  }): Promise<ReviewOpening>;
  ask(params: {
    snapshot: ReviewSnapshot;
    turns: ReviewTurn[];
    question: string;
    language: string;
  }): Promise<string>;
  /** Set by a stand-in for the real service, and shown above its answers. */
  notice?(language: string): string;
}

// There is no review service yet, so a stand-in answers in its place. Going
// live means putting the real service here.
export const reviewTransport: ReviewTransport = mockReviewTransport;
