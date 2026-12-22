import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { ReviewChat } from '@/ui/terminal/review/ReviewChat';
import { policyCheck, verdictOf } from '@/ui/terminal/review/reviewChecks';
import {
  reviewTransport,
  toReviewSnapshot,
} from '@/ui/terminal/review/reviewTransport';
import type { ReviewAnswer } from '@/ui/terminal/review/reviewTransport';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/ui/terminal/review/reviewTransport', () => ({
  ...jest.requireActual('@/ui/terminal/review/reviewTransport'),
  reviewTransport: { ask: jest.fn() },
}));

const request = (patch: Partial<RequestView> = {}): RequestView => ({
  requestId: 'req-1',
  stepId: 'step-1',
  revision: 3,
  activeApproval: {
    requestId: 'req-1',
    stepId: 'step-1',
    approvalId: 'approval-1',
    approvalComponent: 'TerminalReview',
    revision: 3,
    ownerGeneration: 5,
  },
  origin: 'https://sign.example.org',
  scope: 'external',
  operation: 'personal_sign',
  signingKind: 'personal_sign',
  executionMode: 'dryRun',
  signerKind: 'software',
  accountRef: '0x' + '1'.repeat(40),
  chainId: 1,
  status: 'awaitingApproval',
  summary: { title: 'Sign message' },
  policyVersion: 1,
  allowlistMatch: 'unmatched',
  riskLevel: 'medium',
  policyDecision: 'review',
  policyReasons: ['verifyIntent'],
  aiReview: { status: 'placeholder', redacted: true },
  createdAt: 1,
  updatedAt: 1,
  ...patch,
});

test('the review is told what the wallet shows of a request and nothing to decide with', () => {
  // No account, no approval, no step: adding a field here is a decision.
  expect(
    Object.keys(toReviewSnapshot(request(), 'message', [])).sort()
  ).toEqual([
    'allowlistMatch',
    'chainId',
    'checks',
    'executionMode',
    'operation',
    'origin',
    'outcomeReason',
    'policyDecision',
    'policyReasons',
    'policyVersion',
    'requestId',
    'revision',
    'riskLevel',
    'scenario',
    'scope',
    'signerKind',
    'signingKind',
    'status',
    'summary',
  ]);
});

test('only a review that ran in full, with nothing found, is a pass', () => {
  const t = (key: string) => key;
  const passed = { id: 'website', level: 'ok', result: '' } as const;
  expect(verdictOf([passed], true)).toBe('ok');
  expect(verdictOf([passed], false)).toBe('unknown');
  expect(verdictOf([passed, { ...passed, level: 'unknown' }], true)).toBe(
    'unknown'
  );
  // The wallet's own policy counts, whatever the other checks found.
  const denied = policyCheck(request({ policyDecision: 'deny' }), t)!;
  expect(verdictOf([passed, denied], true)).toBe('danger');
});

test('an answer for a request that changed since is dropped, and a revision starts over', async () => {
  const answers: ((answer: ReviewAnswer) => void)[] = [];
  const service = reviewTransport!.ask as jest.Mock;
  service.mockImplementation(
    () => new Promise<ReviewAnswer>((resolve) => answers.push(resolve))
  );
  const container = document.createElement('div');
  const root = createRoot(container);
  const client = new QueryClient();
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // Query tells its observers a moment after a result arrives.
  const settled = () =>
    act(
      () => new Promise<void>((resolve) => setTimeout(resolve, 10))
    );
  const show = async (view: RequestView) => {
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(ReviewChat, {
            request: view,
            parsed: { status: 'fallback' },
          })
        )
      )
    );
    await settled();
  };
  const ask = async (question: string) => {
    act(() =>
      Array.from(container.querySelectorAll('button'))
        .find((button) => button.textContent?.endsWith(`question.${question}`))!
        .click()
    );
    await settled();
  };
  const answer = async (text: string) => {
    // `minimum` was never checked here, so it must not be shown as a fact.
    answers.shift()!({ text, facts: ['policy', 'minimum'] });
    await settled();
  };
  try {
    await show(request());
    // Nothing is sent until the user asks, and no check ran in this build.
    expect(service).not.toHaveBeenCalled();
    expect(container.textContent).toContain('verdict.unknown');
    await ask('funds');
    await answer('answer A');
    expect(service.mock.calls[0][0].offered).toBe('funds');
    expect(container.textContent).toContain('answer A');
    expect(container.textContent!.split('check.policy')).toHaveLength(3);
    expect(container.textContent).not.toContain('check.minimum');

    await ask('domain');
    const signed = { status: 'signed', settledAt: 2 } as const;
    await show(request({ ...signed, activeApproval: undefined }));
    await answer('answer B');
    expect(container.textContent).toContain('status.signed');
    expect(container.textContent).toContain('page.terminal.review.stale');
    expect(container.textContent).not.toContain('answer B');

    await ask('message');
    await show(request({ ...signed, revision: 4 }));
    await answer('answer C');
    expect(container.textContent).toContain('verdict.unknown');
    expect(container.textContent).not.toContain('answer');
    expect(container.textContent).not.toContain('page.terminal.review.stale');
  } finally {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
