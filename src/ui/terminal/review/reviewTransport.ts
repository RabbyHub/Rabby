import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { mockReviewTransport } from '../mocks';
import type { ReviewCheck, ReviewCheckId } from './reviewChecks';
import type { ReviewQuestion, ReviewScenario } from './reviewQuestions';

/**
 * All the review is told about a signing request: what the wallet already
 * shows of it, and the results of the checks on the card. Those results name
 * the addresses and amounts of the request, or the card could not be
 * explained.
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
  scenario: ReviewScenario;
  checks: ReviewCheck[];
};

/**
 * Field by field, so that nothing added to a request later reaches the
 * review without being put here.
 */
export const toReviewSnapshot = (
  request: RequestView,
  scenario: ReviewScenario,
  checks: ReviewCheck[]
): ReviewSnapshot => ({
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
  scenario,
  checks: checks.map(({ id, level, result }) => ({ id, level, result })),
});

/** One exchange already shown in the conversation. */
export type ReviewTurn = { question: string; answer: string };

export type ReviewAsk = {
  snapshot: ReviewSnapshot;
  turns: ReviewTurn[];
  question: string;
  /** Which of the offered questions it is, if it is one. */
  offered?: ReviewQuestion;
  language: string;
};

export type ReviewAnswer = {
  text: string;
  /**
   * The checks the answer rests on, by name only. The conversation shows
   * their results from the card, so an answer cannot restate them wrongly.
   */
  facts?: ReviewCheckId[];
  /** What the user can do about it. */
  advice?: string;
  /** The offered question it covers, which is then not offered again. */
  covers?: ReviewQuestion;
};

/**
 * The service that explains a signing request. It is called only when the
 * user asks, and only ever answers with words: it has no way to confirm,
 * reject or change anything, the checks' results included.
 */
export interface ReviewTransport {
  ask(params: ReviewAsk): Promise<ReviewAnswer>;
  /** Set by a stand-in for the real service, and shown under its answers. */
  notice?(language: string): string;
}

// There is no review service yet. A stand-in answers in development builds
// only: this page signs for real, so other builds take no questions. Going
// live means putting the real service here.
export const reviewTransport: ReviewTransport | null =
  process.env.BUILD_ENV === 'DEV' ? mockReviewTransport : null;
