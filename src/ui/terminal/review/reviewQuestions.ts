import type { ParsedTypedDataActionData } from '@rabby-wallet/rabby-action';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';
import type { ReviewCheck, ReviewCheckId } from './reviewChecks';

/** What a request is about, which decides what is checked and asked. */
export type ReviewScenario =
  | 'swap'
  | 'send'
  | 'approve'
  | 'permit'
  | 'typedData'
  | 'message'
  | 'other';

export type ReviewQuestion =
  | 'worst'
  | 'domain'
  | 'contract'
  | 'minimum'
  | 'price'
  | 'recipient'
  | 'check'
  | 'spender'
  | 'revoke'
  | 'amount'
  | 'expire'
  | 'funds'
  | 'fields'
  | 'message';

const QUESTIONS: Record<ReviewScenario, ReviewQuestion[]> = {
  swap: ['worst', 'domain', 'contract', 'minimum', 'price'],
  send: ['worst', 'recipient', 'domain', 'check'],
  approve: ['worst', 'spender', 'revoke', 'amount'],
  permit: ['worst', 'spender', 'expire', 'revoke'],
  typedData: ['funds', 'domain', 'fields'],
  message: ['funds', 'domain', 'message'],
  other: ['worst', 'domain', 'contract'],
};

/** Questions that only the result of a check can answer. */
const NEEDS: Partial<Record<ReviewQuestion, ReviewCheckId>> = {
  contract: 'contract',
  minimum: 'minimum',
  price: 'minimum',
  recipient: 'recipient',
  spender: 'spender',
  amount: 'allowance',
  expire: 'deadline',
};

export const isAnswerable = (question: ReviewQuestion, checks: ReviewCheck[]) =>
  !NEEDS[question] ||
  checks.some(({ id, level }) => id === NEEDS[question] && level !== 'unknown');

export const belongsTo = (question: ReviewQuestion, scenario: ReviewScenario) =>
  QUESTIONS[scenario].includes(question);

/**
 * The questions to offer next: three to open with, then two at a time, the
 * ones that matter most first. One that could not be answered is left out.
 */
export const nextQuestions = (
  scenario: ReviewScenario,
  checks: ReviewCheck[],
  asked: ReviewQuestion[],
  opening: boolean
) =>
  QUESTIONS[scenario]
    .filter(
      (question) => !asked.includes(question) && isAnswerable(question, checks)
    )
    .slice(0, opening ? 3 : 2);

/** `other` is any request that is not known to be one of the rest. */
export const reviewScenarioOf = (
  parsed: ParsedSigningState,
  signingKind: RequestView['signingKind']
): ReviewScenario => {
  if (parsed.status === 'text' || signingKind === 'personal_sign') {
    return 'message';
  }
  if (parsed.status !== 'transaction' && parsed.status !== 'typed_data') {
    return 'other';
  }
  // Several actions in one request are no single scenario.
  if (parsed.actions.length !== 1) return 'other';

  const data = parsed.actions[0].data as ParsedTypedDataActionData;
  if (data.swap || data.crossToken || data.crossSwapToken) return 'swap';
  if (data.send || data.sendNFT) return 'send';
  if (data.approveToken || data.approveNFT || data.approveNFTCollection) {
    return 'approve';
  }
  if (data.permit || data.permit2 || data.batchPermit2) return 'permit';
  return parsed.status === 'typed_data' ? 'typedData' : 'other';
};
