import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from 'react-router';
import type {
  TerminalApprovalRef,
  TerminalSigningRequestView as RequestView,
  TerminalAllowlistConfig,
} from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { DappViewer } from '@/ui/terminal/pages/Dapps/DappViewer';
import { DAPPS } from '@/ui/terminal/pages/Dapps/catalog';
import SignaturesPage from '@/ui/terminal/pages/Security/Signatures';
import { AllowlistDrawer } from '@/ui/terminal/pages/Security/Signatures/AllowlistDrawer';
import { PolicyBlockedToast } from '@/ui/terminal/pages/Security/Signatures/PolicyBlockedToast';

jest.mock('@/ui/utils/WalletContext', () => ({ useWallet: () => mockWallet }));
jest.mock('@/ui/state/contactBook', () => ({
  useContactAlias: (address?: string) =>
    (address && mockAliases[address.toLowerCase()]) || '',
}));
jest.unmock(
  '@/ui/terminal/pages/Security/Signatures/actions/useParsedSigningAction'
);
jest.mock('qrcode.react', () => {
  const QRCode = ({ value }: { value: string }) =>
    React.createElement('div', {
      'data-testid': 'terminal-qr-code',
      'data-value': value,
    });
  return {
    __esModule: true,
    default: QRCode,
    QRCodeSVG: QRCode,
  };
});
const mockDecodeFromVideoDevice = jest.fn();
jest.mock('@zxing/browser', () => ({
  BrowserQRCodeReader: class {
    decodeFromVideoDevice(...args: unknown[]) {
      return mockDecodeFromVideoDevice(...args);
    }
  },
}));
jest.mock('ui/assets/terminal', () => ({
  RcIconCloseCC: () => null,
  RcIconChatCC: () => null,
  RcIconSendCC: () => null,
  RcIconExternalCC: () => null,
  RcIconSignatureCC: () => null,
  RcIconSignatureHistoryCC: () => null,
  RcIconGuardCC: () => null,
}));
jest.mock('@/ui/terminal/pages/Dapps/SiteSwitch', () => ({
  SiteSwitch: () => null,
}));
jest.mock('@/ui/terminal/pages/Dapps/DappLogo', () => ({
  DappLogo: () => null,
}));
jest.mock('react-i18next', () => {
  const messages = jest.requireActual('../../_raw/locales/en/messages.json');
  const t = (key: string, opts?: Record<string, unknown>) => {
    const raw = key.split('.').reduce((obj, part) => obj[part], messages);
    if (typeof raw !== 'string' || !opts) return raw;
    return raw.replace(/\{\{(\w+)\}\}/g, (_, k) =>
      opts[k] !== undefined ? String(opts[k]) : `{{${k}}}`
    );
  };
  return { useTranslation: () => ({ t }) };
});
jest.mock('@/constant', () => ({ ALIAS_ADDRESS: {} }));
jest.mock('@rabby-wallet/rabby-action', () => ({
  formatSecurityEngineContext: jest.fn(async (input) => input),
}));
jest.mock('@/utils/chain', () => {
  const eth = {
    id: 1,
    serverId: 'eth',
    nativeTokenSymbol: 'ETH',
    nativeTokenAddress: 'eth',
    eip: { '1559': true },
  };
  return {
    findChain: () => eth,
    findChainByID: () => eth,
    getEthChain: () => eth,
  };
});
jest.mock('@/ui/utils/token', () => ({}));
jest.mock('@/ui/utils', () => ({}));
jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (k: string) => k },
}));

const mockAliases: Record<string, string> = {};
const mockWallet = {
  getTerminalSigningRequests: jest.fn(),
  getTerminalSigningRequest: jest.fn(),
  getTerminalSigningDisplayPayload: jest.fn(),
  claimTerminalSigningHandoff: jest.fn(),
  decideTerminalSigningRequest: jest.fn(),
  async decideTerminalSigningWithStatus(
    ...args: unknown[]
  ): Promise<{ accepted: boolean; busy: boolean }> {
    return {
      accepted: await mockWallet.decideTerminalSigningRequest(...args),
      busy: false,
    };
  },
  cancelTerminalSigningRequest: jest.fn(),
  getTerminalQRSigningRequest: jest.fn(),
  submitTerminalQRSignature: jest.fn(),
  signTerminalKeystoneViaUSB: jest.fn(),
  getTerminalSigningAllowlist: jest.fn(),
  updateTerminalSigningAllowlist: jest.fn(),
  requestKeyring: jest.fn(),
  gridPlusIsConnect: jest.fn(),
};
const path = '/security/signatures';
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom lacks the native modal and animation APIs used by TerminalDialog.
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
    getAnimations: () => [],
  });
  document.body.appendChild(container);
});
afterAll(() => {
  container.remove();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});
beforeEach(() => {
  jest.resetAllMocks();
  mockWallet.getTerminalSigningRequests.mockResolvedValue([]);
  mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue(null);
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

function request(
  id: number,
  status: RequestView['status'] = 'awaitingApproval'
): RequestView {
  const now = Date.now() - id * 1000;
  const ref: TerminalApprovalRef = {
    requestId: 'req-' + id,
    stepId: 'step-' + id,
    approvalId: 'approval-' + id,
    approvalComponent: 'TerminalReview',
    revision: 3,
    ownerGeneration: 5,
  };
  return {
    requestId: ref.requestId,
    stepId: ref.stepId,
    revision: ref.revision,
    activeApproval: status === 'awaitingApproval' ? ref : undefined,
    origin: 'https://sign.example.org',
    scope: 'external',
    operation: 'personal_sign',
    signingKind: 'personal_sign',
    executionMode: 'dryRun',
    signerKind: 'software',
    accountRef: '0x' + '1'.repeat(40),
    chainId: 1,
    status,
    summary: { title: 'Request #' + id, description: 'Sign message ' + id },
    policyVersion: 1,
    allowlistMatch: 'unmatched',
    riskLevel: 'medium',
    policyDecision: 'review',
    policyReasons: ['verifyIntent'],
    aiReview: { status: 'placeholder', redacted: true },
    createdAt: now,
    updatedAt: now,
    settledAt: [
      'queued',
      'awaitingApproval',
      'transferring',
      'signing',
    ].includes(status)
      ? undefined
      : now,
  };
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <div data-navigation={useNavigationType()}>{pathname + search}</div>;
}
async function openPage(search = '') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[path + search]}>
          <LocationProbe />
          <Routes>
            <Route path={path} element={<SignaturesPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
  });
}
function expectLocation(search: string) {
  const probe = container.querySelector('[data-navigation]')!;
  expect(probe.textContent).toBe(path + search);
  expect(probe.getAttribute('data-navigation')).toBe('REPLACE');
}
function button(label: string) {
  const match = Array.from(container.querySelectorAll('button')).find(
    (el) => el.getAttribute('aria-label') === label || el.textContent === label
  );
  if (!match) throw new Error('Missing button ' + label);
  return match;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
function rows() {
  return Array.from(container.querySelectorAll('button')).filter((el) =>
    el.textContent?.includes('Request #')
  );
}
function expectNoDecision() {
  const labels = Array.from(
    container.querySelectorAll('button'),
    (el) => el.textContent
  );
  expect(labels).not.toContain('Confirm');
  expect(labels).not.toContain('Reject');
}

test.each([
  {
    view: {
      callerSurface: 'terminalWebsite',
      allowlistMatch: 'matched',
      policyReasons: ['websiteGuardPassed'],
    },
    source: 'Guard Mode',
    pill: 'Matched',
    message: 'matches the site’s rules',
  },
  {
    view: { policyReasons: ['unmatchedTarget'] },
    source: 'External DApp',
    pill: 'Manual review',
    message: 'No rule matches',
  },
  {
    view: {
      callerSurface: 'terminalWebsite',
      status: 'blocked',
      policyDecision: 'deny',
      allowlistMatch: 'blocked',
      policyReasons: ['websiteKindForbidden'],
    },
    source: 'Guard Mode',
    pill: 'Blocked',
    message: 'cannot request this signing type',
  },
  {
    view: {
      scope: 'internal',
      riskLevel: 'none',
      status: 'signed',
      policyDecision: 'eligible',
      allowlistMatch: 'matched',
      policyReasons: ['moduleAllowed'],
    },
    source: 'Rabby Internal',
    pill: 'Verified',
    message: 'passed all checks',
  },
  {
    view: { policyReasons: ['unknownFutureReason'] },
    source: 'External DApp',
    pill: 'Manual review',
    message: 'Manual review required',
  },
] as const)(
  'shows $source policy in the left signing card ($pill)',
  async ({ view, source, pill, message }) => {
    mockWallet.getTerminalSigningRequests.mockResolvedValue([
      {
        ...request(1, 'status' in view ? view.status : 'awaitingApproval'),
        ...view,
      },
    ]);
    await openPage('?requestId=req-1');
    const notice = container.querySelector(
      'article section[aria-label="Signing policy"]'
    )!;
    for (const text of [source, pill, message])
      expect(notice.textContent).toContain(text);
    expect(notice.textContent).not.toContain(view.policyReasons[0]);
    expect(notice.closest('article')?.querySelector('footer')).toBeTruthy();
  }
);

test('omits the policy notice for clean imported popup history', async () => {
  mockWallet.getTerminalSigningRequests.mockResolvedValue([
    {
      ...request(1, 'signed'),
      allowlistMatch: 'not_applicable',
      policyReasons: [],
    },
  ]);
  await openPage('?requestId=req-1');
  expect(container.querySelector('article footer')).toBeTruthy();
  expect(
    container.querySelector('article section[aria-label="Signing policy"]')
  ).toBeNull();
});

async function openWebsite() {
  const dapp = DAPPS.find((item) => item.id === 'aave')!;
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/dapps/aave']}>
        <LocationProbe />
        <DappViewer dapp={dapp} logos={new Map()} />
      </MemoryRouter>
    );
  });
}

test('shows Guard Mode rules from background allowlist and defaults to manual review when empty', async () => {
  mockWallet.getTerminalSigningAllowlist
    .mockResolvedValueOnce({
      websiteRules: {
        'https://app.aave.com': {
          label: 'Aave',
          allowedKinds: [
            'eth_sendTransaction',
            'erc20_approve',
            'eth_signTypedData_v4',
          ],
          allowFastSign: false,
        },
      },
    })
    .mockRejectedValueOnce(new Error('Unavailable'));
  await openWebsite();
  await click(button('Guard Mode'));
  expect(container.textContent).toContain('Allowlist configured in code');
  expect(container.textContent).toContain(
    'Transactions, Token approvals, Typed data'
  );
  expect(container.textContent).toContain('Manual confirmation required');
  expect(container.textContent).toContain('blocked targets');
  await click(button('app.aave.com'));
  await click(button('Guard Mode'));
  expect(container.textContent).toContain('Default manual review');
  expect(container.textContent).not.toContain('Allowed signing types');
});

test('shows PolicyBlockedToast only for newly blocked requests and navigates to details', async () => {
  const oldBlocked: RequestView = {
    ...request(90, 'blocked'),
    policyDecision: 'deny',
    allowlistMatch: 'blocked',
    policyReasons: ['blockedTarget'],
  };
  const newBlocked: RequestView = {
    ...request(91, 'blocked'),
    origin: 'https://app.aave.com',
    callerSurface: 'terminalWebsite',
    policyDecision: 'deny',
    allowlistMatch: 'blocked',
    policyReasons: ['websiteKindForbidden'],
  };
  let list: RequestView[] = [oldBlocked];
  mockWallet.getTerminalSigningRequests.mockImplementation(async () => list);

  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/dapps/aave']}>
        <LocationProbe />
        <PolicyBlockedToast />
      </MemoryRouter>
    );
    await Promise.resolve();
  });
  // Existing blocked history on mount must not pop a toast.
  expect(
    container.querySelector('[data-testid="terminal-policy-blocked-toast"]')
  ).toBeNull();

  // Newly blocked request triggers toast on terminalSigningUpdated.
  list = [newBlocked, oldBlocked];
  await act(async () => {
    eventBus.emit('terminalSigningUpdated');
    await Promise.resolve();
  });

  const toast = container.querySelector(
    '[data-testid="terminal-policy-blocked-toast"]'
  );
  expect(toast).toBeTruthy();
  expect(toast?.textContent).toContain('Signature blocked by policy');
  expect(toast?.textContent).toContain(
    'This site cannot request this signing type in Guard Mode.'
  );

  await click(button('View details'));
  expect(
    container.querySelector('[data-testid="terminal-policy-blocked-toast"]')
  ).toBeNull();
  expect(container.querySelector('[data-navigation]')?.textContent).toBe(
    path + '?requestId=req-91'
  );
});

test('lists only this origin in time order, refreshes and opens an encoded request ID', async () => {
  await openWebsite();
  expect(mockWallet.getTerminalSigningRequests).not.toHaveBeenCalled();
  await click(button('Signature History'));
  expect(container.textContent).toContain(
    'Signature requests from this website will be listed here.'
  );
  mockWallet.getTerminalSigningRequests.mockResolvedValue([
    { ...request(3, 'signed'), origin: 'https://app.aave.com/path' },
    { ...request(2), origin: 'https://app.aave.com.example' },
    { ...request(4), origin: 'invalid URL' },
    { ...request(5), origin: 'https://app.aave.com:8080' },
    {
      ...request(1),
      origin: 'https://APP.AAVE.COM:443/',
      requestId: 'popup:1&x=2',
      callerSurface: 'terminalWebsite',
    },
  ]);
  await act(async () => eventBus.emit('terminalSigningUpdated'));
  expect(rows()).toHaveLength(2);
  expect(rows()[0].textContent).toContain('Request #1');
  expect(rows()[0].textContent).toContain('0x111111…111111');
  expect(rows()[1].textContent).toContain('Signed');
  expect(rows()[0].textContent).toContain('Just now');
  await click(rows()[0]);
  expect(container.querySelector('[data-navigation]')?.textContent).toBe(
    path + '?requestId=popup%3A1%26x%3D2'
  );
  expect(mockWallet.decideTerminalSigningRequest).not.toHaveBeenCalled();
  await click(button('Guard Mode'));
  await act(async () => eventBus.emit('terminalSigningUpdated'));
  expect(mockWallet.getTerminalSigningRequests).toHaveBeenCalledTimes(2);
});

test('shows later Supply above its Permit even within the same relative hour', async () => {
  const start = Date.now() - 75 * 60_000;
  const history = [0, 1, 2, 3].map<RequestView>((i) => {
    const permit = i % 2 === 0;
    const createdAt = start + i * 5000;
    return {
      ...request(i, permit ? 'signed' : 'rejected'),
      actionLabel: permit ? 'Permit Token Approval' : 'Supply Token',
      signingKind: permit ? 'eth_signTypedData_v4' : 'eth_sendTransaction',
      createdAt,
      updatedAt: createdAt + 1000,
      settledAt: createdAt + 1000,
    };
  });
  mockWallet.getTerminalSigningRequests.mockResolvedValue([
    history[0],
    history[2],
    history[1],
    history[3],
  ]);
  await openPage();
  const times = Array.from(
    container.querySelectorAll<HTMLSpanElement>('button span[title]')
  );
  expect(times).toHaveLength(4);
  history.reverse().forEach(({ createdAt, actionLabel }, i) => {
    expect(times[i].closest('button')?.textContent).toContain(actionLabel);
    expect(times[i].title).toBe(new Date(createdAt).toISOString());
  });
});

test('filters grouped status counts, paginates and opens a request in a new tab', async () => {
  const statuses: RequestView['status'][] = [
    'signed',
    'cancelled',
    'signed',
    'expired',
    'rejected',
    'signed',
    'blocked',
    'unavailable',
    'queued',
    'awaitingApproval',
    'signing',
    'transferring',
    ...Array<RequestView['status']>(10).fill('signed'),
  ];
  const olderSigned = Array.from({ length: 10 }, (_, i) => 13 + i);
  mockWallet.getTerminalSigningRequests.mockResolvedValue(
    statuses.map((status, i) => ({
      ...request(i + 1, status),
      // A transaction turned down unsigned leaves nothing to open.
      ...(i === 1 ? { signingKind: 'eth_sendTransaction' } : {}),
    }))
  );
  await openPage();
  const tabs = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  expect(
    tabs().map((tab) => Array.from(tab.children, (el) => el.textContent))
  ).toEqual([
    ['All', '22'],
    ['Awaiting signature', '4'],
    ['Signed', '13'],
    ['Cancelled', '5'],
  ]);
  expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  const rowIds = () =>
    rows()
      .map((el) => el.textContent?.match(/Request #(\d+)/)?.[1])
      .map(Number);
  expect(rowIds()).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  expect(
    rows().flatMap((row, i) => (row.disabled ? rowIds()[i] : []))
  ).toEqual([2]);
  expect(button('Previous page').disabled).toBe(true);
  await click(button('Next page'));
  expect(container.textContent).toContain('2 / 2');
  expect(rowIds()).toEqual([21, 22]);
  expect(button('Next page').disabled).toBe(true);
  const open = jest.spyOn(window, 'open').mockReturnValue(null);
  await click(rows()[0]);
  // A request opens in a tab of its own, by its ID alone.
  expect(open.mock.calls).toEqual([
    [path + '?requestId=req-21', '_blank', 'noopener'],
  ]);
  open.mockRestore();
  expect(container.querySelector('article')).toBeNull();
  expect(rows()[0].getAttribute('aria-pressed')).toBe('true');
  expect(rowIds()).toEqual([21, 22]);
  await click(button('Previous page'));
  expect(container.textContent).toContain('1 / 2');
  await click(tabs()[1]);
  expect(rowIds()).toEqual([9, 10, 11, 12]);
  await click(tabs()[2]);
  expect(rowIds()).toEqual([1, 3, 6, ...olderSigned]);
  await click(tabs()[3]);
  expect(rowIds()).toEqual([2, 4, 5, 7, 8]);
  expect(tabs()[3].getAttribute('aria-selected')).toBe('true');
  await click(tabs()[0]);
  expect(rows()).toHaveLength(20);
});

test.each(['confirm', 'reject'] as const)(
  'claims once, replaces the token and binds %s to the refreshed approval',
  async (decision) => {
    const claimed = request(1);
    mockWallet.claimTerminalSigningHandoff.mockImplementationOnce(async () => {
      // The coordinator broadcasts the ownership change during a claim.
      eventBus.emit('terminalSigningUpdated');
      return claimed;
    });
    mockWallet.getTerminalSigningRequests.mockResolvedValue([claimed]);
    await openPage('?handoffId=tok-1');
    expectLocation('?requestId=req-1');
    const article = container.querySelector('article')!;
    const aside = container.querySelector('aside')!;
    expect(article.parentElement).toBe(aside.parentElement);
    expect(article.parentElement?.classList.contains('grid-cols-12')).toBe(
      true
    );
    expect(article.classList.contains('col-span-4')).toBe(true);
    expect(aside.classList.contains('col-span-8')).toBe(true);
    expect(aside.textContent).toContain('Security review');
    expect(article.textContent).toContain(
      'Simulation only. Confirming will not create a signature.'
    );
    expect(article.textContent).toContain('Sign message 1');

    const refreshed = {
      ...claimed,
      revision: 4,
      activeApproval: {
        ...claimed.activeApproval!,
        approvalId: 'fresh',
        revision: 4,
        ownerGeneration: 6,
      },
    };
    mockWallet.getTerminalSigningRequests.mockResolvedValue([refreshed]);
    await act(async () => eventBus.emit('terminalSigningUpdated'));
    expect(mockWallet.decideTerminalSigningRequest).not.toHaveBeenCalled();

    if (decision === 'confirm') {
      const attempt = jest
        .spyOn(mockWallet, 'decideTerminalSigningWithStatus')
        .mockResolvedValueOnce({ accepted: false, busy: true });
      await click(button('Confirm'));
      expect(document.body.textContent).toContain('Another signing operation');
      expect(mockWallet.decideTerminalSigningRequest).not.toHaveBeenCalled();
      attempt.mockRestore();
    }
    const closed: RequestView = {
      ...refreshed,
      activeApproval: undefined,
      settledAt: Date.now(),
      status: decision === 'confirm' ? 'unavailable' : 'rejected',
      outcomeReason: decision === 'confirm' ? 'dryRun' : undefined,
    };
    mockWallet.decideTerminalSigningRequest.mockImplementation(async () => {
      mockWallet.getTerminalSigningRequests.mockResolvedValue([closed]);
      return true;
    });
    await click(button(decision === 'confirm' ? 'Confirm' : 'Reject'));
    expect(mockWallet.decideTerminalSigningRequest.mock.calls).toStrictEqual([
      [
        {
          requestId: 'req-1',
          stepId: 'step-1',
          approvalId: 'fresh',
          approvalComponent: 'TerminalReview',
          revision: 4,
          ownerGeneration: 6,
        },
        decision,
      ],
    ]);
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      decision === 'confirm' ? 'Unavailable' : 'Rejected'
    );
    if (decision === 'confirm')
      expect(article.textContent).toContain(
        'Simulation complete. No signature was created.'
      );
    expectNoDecision();
    expect(mockWallet.claimTerminalSigningHandoff.mock.calls).toEqual([
      ['tok-1'],
    ]);
  }
);

test('shows the live notice for a display-only wallet response and withdraws controls when ownership changes', async () => {
  const live: RequestView = { ...request(2), executionMode: 'live' };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([live]);
  await openPage('?requestId=req-2');
  expect(container.textContent).not.toContain('Simulation only');
  expect(container.textContent).not.toContain('Hardware wallet signing');
  expect(button('Confirm').disabled).toBe(false);
  mockWallet.getTerminalSigningRequests.mockResolvedValue([
    {
      ...live,
      activeApproval: {
        ...live.activeApproval!,
        approvalComponent: 'DappPopup',
      },
    },
  ]);
  await act(async () => eventBus.emit('terminalSigningUpdated'));
  expectNoDecision();
  expect(container.textContent).toContain(
    'This request cannot be approved in this tab right now.'
  );
  expect(mockWallet.decideTerminalSigningRequest).not.toHaveBeenCalled();
});

test('an expired handoff returns to the list without replaying the token', async () => {
  mockWallet.claimTerminalSigningHandoff.mockResolvedValue(undefined);
  await openPage('?handoffId=expired');
  expect(container.textContent).toContain(
    'This handoff is invalid or has expired.'
  );
  expectNoDecision();
  await click(button('View requests'));
  expectLocation('');
  expect(mockWallet.claimTerminalSigningHandoff.mock.calls).toEqual([
    ['expired'],
  ]);
  expect(container.querySelector('[role="tablist"]')).not.toBeNull();
});

test('does not expose the Allowlist entry on Signature Requests while AllowlistDrawer still saves successive policy versions', async () => {
  await openPage();
  expect(
    Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Allowlist'
    )
  ).toBeUndefined();

  const initial: TerminalAllowlistConfig = {
    policyVersion: 7,
    internalModules: [],
    trustedDappOrigins: [],
    websiteRules: {},
    contractsByChain: {},
    blockedAddresses: [],
  };
  const contract = '0x' + 'a'.repeat(40);
  const spender = '0x' + 'b'.repeat(40);
  mockWallet.updateTerminalSigningAllowlist.mockImplementation(
    async (next: TerminalAllowlistConfig) => next
  );
  const Harness = () => {
    const [open, setOpen] = React.useState(true);
    const [cfg, setCfg] = React.useState(initial);
    return (
      <AllowlistDrawer
        open={open}
        onClose={() => setOpen(false)}
        config={cfg}
        onSave={async (next) => {
          const updated = await mockWallet.updateTerminalSigningAllowlist(next);
          setCfg(updated);
        }}
      />
    );
  };
  await act(async () => {
    root.render(<Harness />);
  });
  const dialog = container.querySelector<HTMLDialogElement>(
    'dialog[aria-label="Signing allowlist"]'
  )!;
  expect(dialog.open).toBe(true);
  const version = () => dialog.querySelector('[aria-live]')?.textContent;
  expect(version()).toBe('Policy version 7');
  await click(dialog.querySelector('summary')!);
  const field = (name: string) =>
    dialog.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  field('chain').value = '1';
  field('label').value = 'Test router';
  field('address').value = contract;
  await click(button('Add rule'));
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    'Select at least one signing kind'
  );
  expect(mockWallet.updateTerminalSigningAllowlist).not.toHaveBeenCalled();
  await click(
    dialog.querySelector<HTMLInputElement>('input[value="erc20_approve"]')!
  );
  await click(button('Add rule'));
  const withRule = {
    ...initial,
    policyVersion: 8,
    contractsByChain: {
      1: {
        [contract]: {
          label: 'Test router',
          allowedKinds: ['erc20_approve'],
          allowFastSign: false,
        },
      },
    },
  };
  expect(mockWallet.updateTerminalSigningAllowlist).toHaveBeenNthCalledWith(
    1,
    withRule
  );
  expect(version()).toBe('Policy version 8');
  expect(dialog.textContent).toContain('Test router · Chain 1');
  expect(dialog.textContent).toContain('erc20_approve · Fast sign off');
  field('spender').value = spender;
  await click(button('Block spender'));
  expect(mockWallet.updateTerminalSigningAllowlist).toHaveBeenCalledTimes(2);
  expect(mockWallet.updateTerminalSigningAllowlist).toHaveBeenNthCalledWith(2, {
    ...withRule,
    policyVersion: 9,
    blockedAddresses: [spender],
  });
  expect(version()).toBe('Policy version 9');
  expect(dialog.textContent).toContain('Blocked spenders (1)');
  expect(dialog.textContent).toContain(spender);
  expect(dialog.textContent).toContain(contract);
  await click(dialog.querySelector<HTMLButtonElement>('header button')!);
  expect(container.querySelector('dialog')).toBeNull();
});

test('renders pre-sign Gas UI for eth_sendTransaction, validates custom gas, and forwards gasOverride on Confirm', async () => {
  const txReq: RequestView = {
    ...request(9),
    operation: 'eth_sendTransaction',
    signingKind: 'eth_sendTransaction',
    action: 'eth_sendTransaction',
    summary: { title: 'Supply Token', description: '0x0 wei' },
    executionMode: 'live',
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([txReq]);
  mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
    kind: 'eth_sendTransaction',
    tx: {
      from: txReq.accountRef,
      to: '0x' + '8'.repeat(40),
      value: '0x0',
      data: '0x69328dec',
    },
  });
  (mockWallet as any).gasMarketV2 = jest.fn().mockResolvedValue([
    { level: 'slow', price: 1_000_000_000, priority_price: 500_000_000 },
    { level: 'normal', price: 2_000_000_000, priority_price: 1_000_000_000 },
    { level: 'fast', price: 4_000_000_000, priority_price: 2_000_000_000 },
  ]);
  (mockWallet as any).requestETHRpc = jest
    .fn()
    .mockImplementation(async ({ method }: { method: string }) => {
      if (method === 'eth_estimateGas') return '0x186a0'; // 100,000
      if (method === 'eth_getBalance') return '0xde0b6b3a7640000'; // 1 ETH
      return '0x0';
    });
  (mockWallet as any).openapi = {
    ...(mockWallet as any).openapi,
    getToken: jest.fn().mockResolvedValue({ price: 2000 }),
    preExecTx: jest.fn().mockResolvedValue(null),
    parseTx: jest.fn().mockResolvedValue(null),
  };
  mockWallet.decideTerminalSigningRequest.mockResolvedValue(true);

  await openPage('?requestId=req-9');
  expect((mockWallet as any).requestETHRpc).toHaveBeenCalledWith(
    {
      method: 'eth_estimateGas',
      params: [expect.objectContaining({ chainId: '0x1', value: '0x0' })],
    },
    'eth'
  );
  const gasBox = container.querySelector(
    '[data-testid="terminal-gas-selector"]'
  )!;
  expect(gasBox).not.toBeNull();
  expect(gasBox.textContent).toContain('Normal');
  expect(gasBox.textContent).toContain('$0.40');

  // Open speed selector and switch to Fast (4 Gwei / 2 Gwei priority)
  const toggleBtn = gasBox.querySelector<HTMLButtonElement>(
    'button[aria-expanded]'
  )!;
  await click(toggleBtn);
  const fastBtn = Array.from(gasBox.querySelectorAll('button')).find((b) =>
    b.textContent?.includes('Fast')
  )!;
  await click(fastBtn);
  expect(toggleBtn.textContent).toContain('Fast');

  // Confirm forwards validated gasOverride (150,000 buffered gas limit + Fast tier)
  await click(button('Confirm'));
  expect(mockWallet.decideTerminalSigningRequest).toHaveBeenCalledWith(
    txReq.activeApproval,
    'confirm',
    {
      payment: { method: 'native' },
      gasOverride: {
        gasLimit: '0x249f0',
        maxFeePerGas: '0xee6b2800',
        maxPriorityFeePerGas: '0x77359400',
      },
    }
  );
  delete (mockWallet as any).gasMarketV2;
});

test.each([
  'gasAccount',
  'gasless',
  'insufficient',
  'login',
  'unsupported',
  'unavailable',
])('terminal gas selection %s', async (mode) => {
  jest.useFakeTimers();
  const wallet = mockWallet as any;
  const req: RequestView = {
    ...request(11),
    executionMode: 'live',
    signingKind: 'eth_sendTransaction',
    operation: 'eth_sendTransaction',
    action: 'eth_sendTransaction',
  };
  wallet.getTerminalSigningRequests.mockResolvedValue([req]);
  wallet.getTerminalSigningDisplayPayload.mockResolvedValue({
    kind: 'eth_sendTransaction',
    tx: {
      from: req.accountRef,
      to: '0x' + '8'.repeat(40),
      gas: mode === 'gasAccount' ? undefined : '0x5208',
      value: '0x0',
    },
  });
  wallet.gasMarketV2 = jest.fn().mockResolvedValue([
    { level: 'normal', price: 1000 },
    { level: 'fast', price: 2000 },
  ]);
  wallet.requestETHRpc = jest
    .fn()
    .mockImplementation(async ({ method, params }) => {
      if (method !== 'eth_estimateGas') return '0x0';
      if (params[0].chainId !== '0x1') throw new Error('Invalid RPC quantity');
      return '0x5208';
    });
  wallet.quoteTerminalGas = jest.fn().mockResolvedValue({
    id: 'quote',
    reason: mode === 'unavailable' ? 'transaction' : undefined,
    status: ['gasAccount', 'gasless'].includes(mode) ? 'ready' : mode,
    accountId: req.accountRef,
    free: mode === 'gasless',
    estimate: 0.4,
    overhead: 0.1,
    max: 0.7,
  });
  wallet.decideTerminalSigningRequest.mockResolvedValue(true);
  const tab = (name: string) =>
    container.querySelector<HTMLButtonElement>('[data-method="' + name + '"]')!;
  const tick = async () =>
    act(async () => {
      jest.advanceTimersByTime(301);
    });
  try {
    await openPage('?requestId=req-11');
    await tick();
    expect(tab('native')).toBeTruthy();
    expect(tab('gasAccount')).toBeTruthy();
    if (mode === 'gasless') {
      expect(tab('native').getAttribute('aria-pressed')).toBe('true');
      await click(button('Use Free Gas'));
    } else if (mode === 'gasAccount') {
      expect(tab('gasAccount').getAttribute('aria-pressed')).toBe('true');
      expect(container.textContent).toContain('$0.50');
      await click(tab('native'));
      expect(button('Confirm').disabled).toBe(true);
      await click(tab('gasAccount'));
      await click(
        container.querySelector<HTMLButtonElement>(
          '[data-testid="terminal-gas-selector"] button[aria-expanded]'
        )!
      );
      await click(
        Array.from(container.querySelectorAll('button')).find(
          (b) =>
            b.getAttribute('aria-pressed') === 'false' &&
            /Normal|Fast/.test(b.textContent || '')
        )!
      );
      expect(button('Confirm').disabled).toBe(true);
      await tick();
    } else {
      await click(tab('gasAccount'));
      expect(button('Confirm').disabled).toBe(true);
      if (mode === 'unavailable') {
        expect(container.textContent).toContain(
          'Could not prepare the transaction'
        );
        wallet.quoteTerminalGas.mockResolvedValue({
          id: 'retry',
          status: 'ready',
          free: false,
          estimate: 0.1,
          max: 0.3,
          overhead: 0.1,
        });
        await click(button('Refresh'));
        await tick();
        expect(button('Confirm').disabled).toBe(false);
        expect(container.textContent).toContain('$0.20');
        return;
      }
      if (mode !== 'unsupported')
        expect(
          container.querySelector('a[href="#/more/gas-account"]')
        ).toBeTruthy();
      return;
    }
    expect(button('Confirm').disabled).toBe(false);
    await click(button('Confirm'));
    expect(wallet.decideTerminalSigningRequest).toHaveBeenCalledWith(
      req.activeApproval,
      'confirm',
      expect.objectContaining({ payment: { method: mode, quoteId: 'quote' } })
    );
  } finally {
    delete wallet.quoteTerminalGas;
    delete wallet.gasMarketV2;
    delete wallet.requestETHRpc;
    jest.useRealTimers();
  }
});

test('renders production-aligned Ledger Begin signing process button, waiting modal, and cancels cleanly', async () => {
  const ledgerReq: RequestView = {
    ...request(20, 'awaitingApproval'),
    signerKind: 'hardware',
    executionMode: 'live',
    hardwareDevice: { keyringType: 'Ledger Hardware', brandName: 'Ledger' },
  };
  let currentList: RequestView[] = [ledgerReq];
  mockWallet.getTerminalSigningRequests.mockImplementation(async () =>
    currentList.map((r) => ({ ...r }))
  );

  let resolveDecision!: (accepted: boolean) => void;
  mockWallet.decideTerminalSigningRequest.mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        resolveDecision = resolve;
      })
  );
  mockWallet.cancelTerminalSigningRequest.mockImplementation(async () => {
    currentList = [
      {
        ...ledgerReq,
        status: 'cancelled',
        activeApproval: undefined,
        hardwareStage: undefined,
        settledAt: Date.now(),
      },
    ];
    return true;
  });

  await openPage('?requestId=req-20');
  expect(button('Begin signing process')).toBeTruthy();
  expect(button('Cancel')).toBeTruthy();

  // Start signing; background immediately broadcasts status='signing' while decide RPC is in-flight.
  await act(async () => {
    button('Begin signing process').click();
  });
  currentList = [
    {
      ...ledgerReq,
      status: 'signing',
      activeApproval: undefined,
      hardwareStage: 'confirming',
    },
  ];
  await act(async () => {
    eventBus.emit('terminalSigningUpdated');
    await Promise.resolve();
  });

  const modal = container.querySelector(
    '[data-testid="terminal-hardware-waiting"]'
  );
  expect(modal).toBeTruthy();
  expect(modal?.textContent).toContain('Sending signing request');

  // Cancel from the waiting modal before broadcast.
  const cancelBtn = Array.from(modal!.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === 'Cancel'
  )!;
  await click(cancelBtn);
  expect(mockWallet.cancelTerminalSigningRequest).toHaveBeenCalledWith(
    'req-20'
  );

  await act(async () => {
    resolveDecision(false);
    await Promise.resolve();
  });
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.textContent).toContain('Cancelled');
});

test('keeps Ledger modal open with Fail to create, production rejection copy, and Cancel/Retry without bogus Connect', async () => {
  const initialLedger: RequestView = {
    ...request(21, 'awaitingApproval'),
    signerKind: 'hardware',
    executionMode: 'live',
    hardwareDevice: { keyringType: 'Ledger Hardware', brandName: 'Ledger' },
  };
  const retriedApproval = {
    ...initialLedger.activeApproval!,
    approvalId: 'approval-21-retry',
    ownerGeneration: 2,
  };
  const failedLedger: RequestView = {
    ...initialLedger,
    activeApproval: retriedApproval,
    hardwareErrorCode: 'device_rejected',
    hardwareError: 'EthAppCommandError Condition not satisfied 6985 0x6985',
  };
  let currentList: RequestView[] = [initialLedger];
  mockWallet.getTerminalSigningRequests.mockImplementation(async () =>
    currentList.map((r) => ({ ...r }))
  );
  mockWallet.getTerminalSigningRequest.mockImplementation(
    async () => currentList[0]
  );
  mockWallet.decideTerminalSigningRequest.mockImplementationOnce(async () => {
    currentList = [failedLedger];
    return false;
  });

  await openPage('?requestId=req-21');
  await click(button('Begin signing process'));

  const failedModal = container.querySelector(
    '[data-testid="terminal-hardware-failed"]'
  );
  expect(failedModal).toBeTruthy();
  expect(failedModal?.textContent).toContain('Fail to create');
  expect(failedModal?.textContent).toContain(
    'Transaction is rejected on your Ledger'
  );
  expect(failedModal?.textContent).not.toContain('EthAppCommandError');
  expect(failedModal?.textContent).not.toContain('Connect');
  expect(failedModal?.textContent).not.toContain('Grant USB permission');

  mockWallet.decideTerminalSigningRequest.mockImplementationOnce(async () => {
    currentList = [
      {
        ...failedLedger,
        status: 'signed',
        activeApproval: undefined,
        settledAt: Date.now(),
      },
    ];
    return true;
  });
  await click(button('Retry'));
  expect(mockWallet.decideTerminalSigningRequest).toHaveBeenLastCalledWith(
    retriedApproval,
    'confirm'
  );
  expect(
    container.querySelector('[data-testid="terminal-hardware-failed"]')
  ).toBeNull();
  expect(container.textContent).toContain('Signed');
});

test('runs Keystone background-bound QR display -> camera scan -> received -> Submit flow while signing', async () => {
  const { ETHSignature } = jest.requireActual('@keystonehq/bc-ur-registry-eth');
  const { UR, UREncoder } = jest.requireActual('@ngraveio/bc-ur');
  const uuid = jest.requireActual('uuid');

  const signRequestId = '11111111-2222-4333-8444-555555555555';
  const signedEthSig = new ETHSignature(
    Buffer.alloc(65, 0x1b),
    Buffer.from(uuid.parse(signRequestId))
  );
  const signedCborHex = signedEthSig.toCBOR().toString('hex');
  const scannedUr = new UREncoder(
    new UR(Buffer.from(signedCborHex, 'hex'), 'eth-signature'),
    200
  )
    .nextPart()
    .toUpperCase();

  let scanCallback: ((result: { getText(): string }) => void) | undefined;
  mockDecodeFromVideoDevice.mockImplementation(
    async (
      _dev: unknown,
      _el: unknown,
      cb: (r: { getText(): string }) => void
    ) => {
      scanCallback = cb;
      return { stop: jest.fn() };
    }
  );
  mockWallet.getTerminalQRSigningRequest.mockResolvedValue({
    terminalRequestId: 'req-22',
    signRequestId,
    payload: { type: 'eth-sign-request', cbor: 'a10101' },
  });
  mockWallet.submitTerminalQRSignature.mockResolvedValue(true);

  const keystoneReq: RequestView = {
    ...request(22, 'signing'),
    signerKind: 'hardware',
    executionMode: 'live',
    hardwareStage: 'confirming',
    hardwareDevice: {
      keyringType: 'QR Hardware Wallet Device',
      brandName: 'Keystone',
    },
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([keystoneReq]);

  await openPage('?requestId=req-22');
  expect(mockWallet.getTerminalQRSigningRequest).toHaveBeenCalledWith('req-22');

  const qrEl = container.querySelector('[data-testid="terminal-qr-code"]');
  expect(qrEl).toBeTruthy();
  expect(qrEl?.getAttribute('data-value')).toMatch(/^UR:ETH-SIGN-REQUEST\//);

  await click(button('Get signature'));
  expect(mockDecodeFromVideoDevice).toHaveBeenCalledTimes(1);

  await act(async () => {
    scanCallback?.({ getText: () => scannedUr });
    await Promise.resolve();
  });

  // Matches production QRHardWareWaiting: pauses in received state until user clicks Submit Transaction.
  expect(mockWallet.submitTerminalQRSignature).not.toHaveBeenCalled();
  expect(
    container.querySelector('[data-testid="terminal-qr-received"]')
  ).toBeTruthy();

  await click(button('Submit Transaction'));
  expect(mockWallet.submitTerminalQRSignature).toHaveBeenCalledWith(
    'req-22',
    signRequestId,
    signedCborHex
  );
});

test('shows block alert, disables Confirm, and keeps Reject enabled when confirmBlockedReason is set', async () => {
  const blockedReq: RequestView = {
    ...request(23, 'awaitingApproval'),
    confirmBlockedReason: 'extraFeeProtection',
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([blockedReq]);
  mockWallet.decideTerminalSigningRequest.mockResolvedValue(true);

  await openPage('?requestId=req-23');
  const alert = container.querySelector(
    '[data-testid="terminal-confirm-blocked"]'
  );
  expect(alert?.textContent).toContain('Extra Fee Protection');
  expect(button('Confirm').disabled).toBe(true);
  expect(button('Reject').disabled).toBe(false);

  await click(button('Reject'));
  expect(mockWallet.decideTerminalSigningRequest).toHaveBeenCalledWith(
    blockedReq.activeApproval,
    'reject'
  );
});

test('shows only the selected transaction even when it belongs to a batch', async () => {
  const step = (index: number): RequestView => ({
    ...request(index + 1, 'signed'),
    origin: 'rabby://terminal/trade',
    scope: 'internal',
    operation: 'eth_sendTransaction',
    signingKind: 'eth_sendTransaction',
    batchStep: {
      batchId: 'test-plan',
      index,
      total: 2,
      hash: '0x' + String(index).repeat(64),
    },
    actionLabel: index === 0 ? 'Approve' : 'Swap',
  });
  mockWallet.getTerminalSigningRequests.mockResolvedValue([step(1), step(0)]);
  await openPage('?requestId=req-2');
  expect(container.querySelector('article')).toBeTruthy();
  expect(container.querySelector('[aria-current="step"]')).toBeNull();
  expect(container.textContent).not.toContain(step(0).batchStep!.hash!);
  expect(container.textContent).not.toContain('1. Approve');
  expect(mockWallet.decideTerminalSigningRequest).not.toHaveBeenCalled();
});

test('falls back to preExecTx gas when eth_estimateGas fails and shows simulation warning', async () => {
  const txReq: RequestView = {
    ...request(24),
    operation: 'eth_sendTransaction',
    signingKind: 'eth_sendTransaction',
    action: 'eth_sendTransaction',
    summary: { title: 'Contract Call', description: '0x0 wei' },
    executionMode: 'live',
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([txReq]);
  mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
    kind: 'eth_sendTransaction',
    tx: {
      from: txReq.accountRef,
      to: '0x' + '8'.repeat(40),
      value: '0x0',
      data: '0x69328dec',
    },
  });
  (mockWallet as any).gasMarketV2 = jest
    .fn()
    .mockResolvedValue([
      { level: 'normal', price: 2_000_000_000, priority_price: 1_000_000_000 },
    ]);
  (mockWallet as any).requestETHRpc = jest
    .fn()
    .mockImplementation(async ({ method }: { method: string }) => {
      if (method === 'eth_estimateGas') {
        throw new Error('execution reverted');
      }
      if (method === 'eth_getBalance') return '0xde0b6b3a7640000'; // 1 ETH
      return '0x0';
    });
  (mockWallet as any).openapi = {
    ...(mockWallet as any).openapi,
    getToken: jest.fn().mockResolvedValue({ price: 2000 }),
    preExecTx: jest.fn().mockResolvedValue({
      pre_exec: { success: false },
      gas: { success: false, gas_used: 200_000, gas_ratio: 1.5 },
      balance_change: {
        success: false,
        send_token_list: [],
        receive_token_list: [],
      },
    }),
    parseTx: jest.fn().mockResolvedValue(null),
  };
  mockWallet.decideTerminalSigningRequest.mockResolvedValue(true);

  try {
    await openPage('?requestId=req-24');
    expect(
      container.querySelector('[data-testid="terminal-gas-selector"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="terminal-gas-simulation-failed"]')
    ).not.toBeNull();
    expect(button('Confirm').disabled).toBe(false);

    await click(button('Confirm'));
    expect(mockWallet.decideTerminalSigningRequest).toHaveBeenCalledWith(
      txReq.activeApproval,
      'confirm',
      expect.objectContaining({
        gasOverride: expect.objectContaining({
          gasLimit: '0x493e0', // 200,000 * 1.5 = 300,000
        }),
      })
    );
  } finally {
    delete (mockWallet as any).gasMarketV2;
  }
});

test('Security Engine gates Confirm fail-closed on error, WARNING acknowledgement, approvalId reset, and FORBIDDEN hard block', async () => {
  const textReq: RequestView = {
    ...request(25),
    operation: 'personal_sign',
    signingKind: 'personal_sign',
    action: 'personal_sign',
    summary: { title: 'Sign Message', description: 'Hello Rabby' },
    executionMode: 'live',
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([textReq]);
  mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
    kind: 'personal_sign',
    message: 'Hello Rabby',
  });
  (mockWallet as any).openapi = {
    ...(mockWallet as any).openapi,
    parseText: jest.fn().mockResolvedValue(null),
  };
  (mockWallet as any).hasAddress = jest.fn().mockResolvedValue(false);
  (mockWallet as any).getSecurityEngineRules = jest.fn().mockResolvedValue([]);
  mockWallet.decideTerminalSigningRequest.mockResolvedValue(true);

  const executeSecurityEngine = jest.fn();
  (mockWallet as any).executeSecurityEngine = executeSecurityEngine;

  try {
    // 1. Engine failure fails closed and offers Retry; Reject stays enabled.
    executeSecurityEngine.mockRejectedValueOnce(new Error('engine down'));
    await openPage('?requestId=req-25');
    expect(
      container.querySelector('[data-testid="terminal-security-engine-error"]')
    ).not.toBeNull();
    expect(button('Confirm').disabled).toBe(true);
    expect(button('Reject').disabled).toBe(false);

    // 2. Retry succeeds with a WARNING rule: Confirm stays disabled until user clicks Ignore.
    executeSecurityEngine.mockResolvedValueOnce([
      {
        id: '1004',
        level: 'warning',
        value: true,
        valueDescription: 'Unverified DApp origin',
        valueDefine: { type: 'boolean' },
        enable: true,
        threshold: {},
      },
    ]);
    await click(button('Retry'));
    expect(
      container.querySelector('[data-testid="terminal-security-engine-notice"]')
        ?.textContent
    ).toContain('The website has not been listed on any community platforms');
    expect(button('Confirm').disabled).toBe(true);

    await click(
      container.querySelector<HTMLButtonElement>(
        '[data-testid="terminal-security-rule-action-1004"]'
      )!
    );
    expect(button('Confirm').disabled).toBe(false);

    // 3. New approvalId (e.g. after session boundary / re-approval) resets acknowledgement.
    const reissuedReq: RequestView = {
      ...textReq,
      activeApproval: {
        ...textReq.activeApproval!,
        approvalId: 'approval-25-reissued',
      },
    };
    mockWallet.getTerminalSigningRequests.mockResolvedValue([reissuedReq]);
    executeSecurityEngine.mockResolvedValueOnce([
      {
        id: '1004',
        level: 'warning',
        value: true,
        valueDescription: 'Unverified DApp origin',
        valueDefine: { type: 'boolean' },
        enable: true,
        threshold: {},
      },
    ]);
    await act(async () => {
      eventBus.emit('terminalSigningUpdated');
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(button('Confirm').disabled).toBe(true);
  } finally {
    delete (mockWallet as any).executeSecurityEngine;
    delete (mockWallet as any).getSecurityEngineRules;
    delete (mockWallet as any).hasAddress;
  }
});

test('Security Engine FORBIDDEN hard-blocks Confirm with no Ignore button and keeps Reject enabled', async () => {
  const forbiddenReq: RequestView = {
    ...request(26),
    operation: 'personal_sign',
    signingKind: 'personal_sign',
    action: 'personal_sign',
    summary: { title: 'Sign Message', description: 'Hello Rabby' },
    executionMode: 'live',
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([forbiddenReq]);
  mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
    kind: 'personal_sign',
    message: 'Hello Rabby',
  });
  (mockWallet as any).openapi = {
    ...(mockWallet as any).openapi,
    parseText: jest.fn().mockResolvedValue(null),
  };
  (mockWallet as any).hasAddress = jest.fn().mockResolvedValue(false);
  (mockWallet as any).getSecurityEngineRules = jest.fn().mockResolvedValue([]);
  (mockWallet as any).executeSecurityEngine = jest.fn().mockResolvedValue([
    {
      id: '1001',
      level: 'forbidden',
      value: true,
      valueDescription: 'Origin is blacklisted',
      valueDefine: { type: 'boolean' },
      enable: true,
      threshold: {},
    },
  ]);

  try {
    await openPage('?requestId=req-26');
    expect(
      container.querySelector('[data-testid="terminal-security-rule-1001"]')
        ?.textContent
    ).toContain('Blocked');
    expect(
      container.querySelector(
        '[data-testid="terminal-security-rule-action-1001"]'
      )
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="terminal-security-ignore-all"]')
    ).toBeNull();
    expect(button('Confirm').disabled).toBe(true);
    expect(button('Reject').disabled).toBe(false);
  } finally {
    delete (mockWallet as any).executeSecurityEngine;
    delete (mockWallet as any).getSecurityEngineRules;
    delete (mockWallet as any).hasAddress;
  }
});

test('internal scope requests skip Security Engine evaluation', async () => {
  const internalReq: RequestView = {
    ...request(27),
    scope: 'internal',
    origin: 'rabby://terminal/perps',
    operation: 'personal_sign',
    signingKind: 'personal_sign',
    action: 'personal_sign',
    executionMode: 'live',
  };
  mockWallet.getTerminalSigningRequests.mockResolvedValue([internalReq]);
  mockWallet.getTerminalSigningDisplayPayload.mockResolvedValue({
    kind: 'personal_sign',
    message: 'Internal auth',
  });
  const executeSecurityEngine = jest.fn().mockResolvedValue([]);
  (mockWallet as any).executeSecurityEngine = executeSecurityEngine;
  try {
    await openPage('?requestId=req-27');
    expect(executeSecurityEngine).not.toHaveBeenCalled();
    expect(button('Confirm').disabled).toBe(false);
  } finally {
    delete (mockWallet as any).executeSecurityEngine;
  }
});
