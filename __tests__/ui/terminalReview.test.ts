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

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { status?: string }) => options?.status ?? key,
  }),
}));
jest.mock('@/ui/terminal/review/reviewTransport', () => ({
  ...jest.requireActual('@/ui/terminal/review/reviewTransport'),
  reviewTransport: { open: jest.fn(), ask: jest.fn() },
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
  expect(Object.keys(toReviewSnapshot(request())).sort()).toEqual([
    'allowlistMatch',
    'chainId',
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
  const answers: ((answer: string) => void)[] = [];
  (reviewTransport.open as jest.Mock).mockImplementation(
    async ({ snapshot }) => ({
      content: `opening ${snapshot.revision}`,
      suggestions: ['A?', 'B?', 'C?'],
    })
  );
  (reviewTransport.ask as jest.Mock).mockImplementation(
    () => new Promise<string>((resolve) => answers.push(resolve))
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
        .find((button) => button.textContent === question)!
        .click()
    );
    await settled();
  };
  const answer = async (text: string) => {
    answers.shift()!(text);
    await settled();
  };
  try {
    await show(request());
    await ask('A?');
    await answer('answer A');
    expect(container.textContent).toContain('opening 3');
    expect(container.textContent).toContain('answer A');

    await ask('B?');
    await show(request({ status: 'signed', activeApproval: undefined }));
    await answer('answer B');
    expect(container.textContent).toContain('status.signed');
    expect(container.textContent).toContain('page.terminal.review.stale');
    expect(container.textContent).not.toContain('answer B');

    await ask('C?');
    await show(request({ status: 'signed', revision: 4 }));
    await answer('answer C');
    expect(container.textContent).toContain('opening 4');
    expect(container.textContent).not.toContain('answer');
    expect(container.textContent).not.toContain('page.terminal.review.stale');
  } finally {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
