import { useEffect, useState } from 'react';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import type { ParsedSigningState } from '../pages/Security/Signatures/actions/useParsedSigningAction';
import { reviewChecks } from './reviewChecks';
import type { DecodedRequest, ReviewCheck } from './reviewChecks';

export type ReviewResult =
  | { status: 'checking' }
  | { status: 'checked'; checks: ReviewCheck[] }
  /** Nothing was checked, which says nothing good about the request. */
  | { status: 'unchecked'; reason: 'unavailable' | 'unreadable' | 'failed' };

type Run = {
  decoded: DecodedRequest;
  language: string;
  /** Not set when the run failed. */
  checks?: ReviewCheck[];
};

/** Checks a request once its data is read. It never blocks a decision. */
export const useReviewChecks = (
  { origin, accountRef, settledAt }: RequestView,
  parsed: ParsedSigningState,
  language: string
) => {
  // As it was when the review was opened: signing it changes no check.
  const [settled] = useState(settledAt !== undefined);
  const [run, setRun] = useState<Run>();
  const [attempt, setAttempt] = useState(0);
  const decoded =
    parsed.status === 'loading' || parsed.status === 'fallback'
      ? undefined
      : parsed;

  useEffect(() => {
    if (!reviewChecks || !decoded) return;
    let cancelled = false;
    const finish = (checks?: ReviewCheck[]) => {
      if (!cancelled) setRun({ decoded, language, checks });
    };
    reviewChecks.run({ decoded, origin, accountRef, settled, language }).then(
      (checks) => finish(checks.length ? checks : undefined),
      () => finish()
    );
    return () => {
      cancelled = true;
    };
  }, [decoded, origin, accountRef, settled, language, attempt]);

  const retry = () => {
    setRun(undefined);
    setAttempt((count) => count + 1);
  };

  let result: ReviewResult;
  if (!reviewChecks) {
    result = { status: 'unchecked', reason: 'unavailable' };
  } else if (parsed.status === 'fallback') {
    result = { status: 'unchecked', reason: 'unreadable' };
  } else if (run && run.decoded === decoded && run.language === language) {
    // A run for other data or another language is never shown.
    result = run.checks
      ? { status: 'checked', checks: run.checks }
      : { status: 'unchecked', reason: 'failed' };
  } else {
    result = { status: 'checking' };
  }
  return { result, retry };
};
