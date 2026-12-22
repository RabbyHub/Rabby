import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { mockReviewChecks } from '../mocks';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';
import { hostOf } from './host';

// The checks a review starts with. They are rules applied to the request's
// own data: the AI has no part in them and cannot change their result.

const key = 'page.terminal.review';
const reasonKey = 'page.terminal.security.signaturesPage.reason';

export type ReviewCheckId =
  | 'website'
  | 'contract'
  | 'assets'
  | 'minimum'
  | 'allowance'
  | 'recipient'
  | 'amount'
  | 'network'
  | 'spender'
  | 'lasts'
  | 'kind'
  | 'deadline'
  | 'text'
  | 'policy';

/** `unknown`: the check could not run, which is never a pass. */
export type ReviewCheckLevel = 'ok' | 'warn' | 'danger' | 'unknown';

export type ReviewCheck = {
  id: ReviewCheckId;
  level: ReviewCheckLevel;
  /** What was found, in the user's language. */
  result: string;
};

/** A request whose data was read. */
export type DecodedRequest = Exclude<
  ParsedSigningState,
  { status: 'loading' | 'fallback' }
>;

/** Runs the checks. It rejects, or finds none, when it cannot tell. */
export interface ReviewCheckSource {
  run(params: {
    decoded: DecodedRequest;
    origin: string;
    /** The address that signs. */
    accountRef: string;
    /** Closed requests are not simulated again. */
    settled: boolean;
    language: string;
  }): Promise<ReviewCheck[]>;
  /** Set by a stand-in for the real checks, and shown on the card. */
  notice?(language: string): string;
}

// The checks are not connected to the wallet's security engine yet. A
// stand-in runs in development builds only: this page signs for real, so
// other builds say that a request could not be reviewed. Going live means
// putting the engine here.
export const reviewChecks: ReviewCheckSource | null =
  process.env.BUILD_ENV === 'DEV' ? mockReviewChecks : null;

/** The worst level decides. Only a review that ran in full can be a pass. */
export const verdictOf = (
  checks: ReviewCheck[],
  complete: boolean
): ReviewCheckLevel =>
  (['danger', 'warn', 'unknown'] as const).find((level) =>
    checks.some((check) => check.level === level)
  ) ?? (complete ? 'ok' : 'unknown');

/** Closed without a signature. */
const UNSIGNED: RequestView['status'][] = [
  'rejected',
  'expired',
  'cancelled',
  'blocked',
  'unavailable',
];

/** The one thing to look at first, said under the verdict. */
export const adviceOf = (
  checks: ReviewCheck[],
  { status, origin }: RequestView,
  t: (textKey: string, options?: Record<string, string>) => string
) => {
  const level = verdictOf(checks, true);
  const first = checks.find((check) => check.level === level);
  if (first && level !== 'ok') {
    return t(`${key}.advice.lookFirst`, {
      label: t(`${key}.check.${first.id}`),
      result: first.result,
    });
  }
  if (UNSIGNED.includes(status)) return t(`${key}.advice.unsigned`);
  return t(`${key}.advice.${status === 'signed' ? 'signed' : 'pending'}`, {
    host: hostOf(origin),
  });
};

/**
 * The result of the terminal's own signing policy, as one more check, so
 * that the card never looks better than the policy does. It is real in every
 * build. Requests signed in the popup never went through that policy.
 */
export const policyCheck = (
  { policyDecision, policyReasons, riskLevel }: RequestView,
  t: (textKey: string) => string
): ReviewCheck | undefined => {
  if (!policyReasons.length) return undefined;
  const level =
    policyDecision === 'deny' || riskLevel === 'critical'
      ? 'danger'
      : policyDecision === 'unavailable' || riskLevel === 'high'
      ? 'warn'
      : 'ok';
  return {
    id: 'policy',
    level,
    result:
      level === 'ok'
        ? t(`${key}.policyClear`)
        : policyReasons.map((reason) => t(`${reasonKey}.${reason}`)).join(' '),
  };
};
