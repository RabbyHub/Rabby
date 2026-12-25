import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import Swap from '@/ui/terminal/pages/Trade/Swap';

const mockChain = { id: 1, enum: 'ETH', serverId: 'eth', name: 'Ethereum' };
const mockForm = {
  pay: {
    id: 'eth',
    symbol: 'ETH',
    price: 10,
    raw_amount_hex_str: '0x3',
    decimals: 0,
  },
  receive: { id: 'usd', symbol: 'USD', decimals: 2, price: 1, amount: 0 },
  amount: '1',
  display: '1',
  balance: '3',
  percent: 100 / 3,
  setAmount: jest.fn(),
  setPercent: jest.fn(),
  setSlippage: jest.fn(),
};
const route = (gasUsdValue: string) => ({
  name: 'dex',
  data: { toTokenAmount: '1000' },
  preExecResult: { gasUsdValue, gasUsd: '$0.25', isSdkPass: true },
});
const mockQuotes = {
  quoteKey: 'initial',
  routes: [route('0.25')],
  output: '10',
  tolerance: '0.5',
  feeRate: '0.25',
  valid: true,
  loading: false,
  wrap: false,
};
const mockSources = { enabled: ['dex'], disabled: [], query: {} };
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { usd: string }) => opts?.usd || key,
  }),
}));
jest.mock('@/constant', () => ({
  SWAP_SUPPORT_CHAINS: ['ETH'],
  DEX_WITH_WRAP: { dex: { name: 'Dex' } },
  DEX: { dex: { name: 'Dex' } },
}));
jest.mock('@/ui/state/walletStatus', () => ({
  useWalletStatusStore: () => true,
}));
jest.mock('@/ui/state/account', () => ({
  accountActions: { getCurrentAccountAsync: jest.fn() },
}));
jest.mock('@/ui/hooks/backgroundState/useAccount', () => ({
  useCurrentAccount: () => ({ address: 'alice' }),
}));
jest.mock('@/ui/utils/withAccountChange', () => ({
  useSyncCurrentAccount: jest.fn(),
}));
jest.mock('@/utils/chain', () => ({
  waitForLocalMainnetList: jest.fn(),
  findChain: ({ id }: { id?: number }) =>
    !id || id === 1 ? mockChain : undefined,
}));
jest.mock('@/ui/utils/token', () => ({
  getTokenSymbol: (token: { symbol: string }) => token.symbol,
}));
jest.mock('@/ui/utils/number', () => ({
  formatUsdValue: (v: string) => `$${v}`,
}));
jest.mock('@/ui/terminal/components/NetworkDialog', () => ({
  NetworkDialog: ({ allowedChains }: { allowedChains?: string[] }) =>
    `networks: ${allowedChains?.join(',') || 'all'}`,
}));
jest.mock('@/ui/terminal/pages/Trade/Swap/useSwapForm', () => ({
  useSwapForm: () => mockForm,
}));
jest.mock('@/ui/terminal/pages/Trade/Swap/useSwapQuotes', () => ({
  useSwapQuotes: () => mockQuotes,
}));
jest.mock('@/ui/terminal/pages/Trade/Swap/useSwapSources', () => ({
  useSwapSources: () => mockSources,
}));
jest.mock('@/ui/terminal/pages/Trade/Swap/useSwapExecution', () => ({
  useSwapExecution: () => ({}),
}));
jest.mock('@/ui/terminal/pages/Trade/Swap/TokenSecurity', () => ({
  TokenSecurity: () => null,
}));
jest.mock('@/ui/terminal/pages/Trade/Swap/TokenSelector', () => ({}));
jest.mock('@/ui/terminal/pages/Trade/Swap/History', () => ({}));
jest.mock('@/ui/terminal/pages/Trade/Swap/SwapAction', () => ({
  SwapAction: () => null,
}));

const el = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const render = () => act(async () => root.render(createElement(Swap)));
const click = (label: string) =>
  act(() => {
    const button = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent === label || b.title === label
    );
    button!.click();
  });
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(el);
  mockSources.enabled = ['dex'];
  Object.assign(mockQuotes, {
    quoteKey: 'initial',
    tolerance: '0.5',
    slippageError: undefined,
    routes: [route('0.25')],
    loading: false,
    wrap: false,
  });
});
afterEach(() => {
  act(() => root.unmount());
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});

it('limits the network dialog to supported swap chains', async () => {
  await render();
  click('Ethereum');
  expect(el.textContent).toContain('networks: ETH');
});

it('rounds the percentage and does not present an inferred minimum as guaranteed', async () => {
  await render();
  expect(el.textContent).toContain('33.3%');
  expect(el.textContent).not.toContain('page.swap.minimum-received');
});

it('returns to quotes on slippage edits and does not label a fallback as recommended', async () => {
  await render();
  click('page.bridge.viewDetails');
  expect(el.textContent).not.toContain(
    'page.terminal.trade.recommendedApplied'
  );
  click('0.5');
  expect(el.textContent).toContain('page.terminal.trade.compare');
});

it('warns on high slippage but only marks invalid values when validation fails', async () => {
  mockQuotes.tolerance = '12';
  await render();
  const input = el.querySelector('#swap-slippage')!;
  expect(input.getAttribute('aria-invalid')).toBe('false');
  expect(el.textContent).toContain(
    'page.swap.transaction-might-be-frontrun-because-of-high-slippage-tolerance'
  );
  Object.assign(mockQuotes, { slippageError: 'invalid' });
  await render();
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(el.textContent).toContain('page.terminal.trade.invalidSlippage');
});

it('distinguishes simulation failures from unverified quotes and offers neither', async () => {
  const failed = route('0.25');
  failed.preExecResult.isSdkPass = false;
  Object.assign(mockQuotes, {
    routes: [failed, { ...failed, name: 'other', preExecResult: null }],
  });
  await render();
  expect(el.textContent).toContain('page.swap.fail-to-simulate-transaction');
  expect(el.textContent).toContain('page.swap.security-verification-failed');
  expect(el.textContent).not.toContain('page.swap.best');
  expect(el.querySelector('button[aria-busy]')).toBeNull();
});

it('shows wrap even with all exchanges off and omits Best without a gas estimate', async () => {
  mockQuotes.routes = [route('0')];
  mockQuotes.wrap = true;
  mockSources.enabled = [];
  await render();
  expect(el.textContent).toContain('10 USD');
  expect(el.textContent).not.toContain('page.swap.best');
});

it('retains only disabled display rows during refresh of the same quote', async () => {
  await render();
  expect(el.textContent).toContain('$9.75');
  expect(el.textContent).toContain('page.swap.best');
  mockQuotes.loading = true;
  mockQuotes.routes = [];
  await render();
  expect(
    el.querySelector('button[aria-pressed]:disabled')?.textContent
  ).toContain('10 USD');
  mockQuotes.quoteKey = 'new amount';
  await render();
  expect(el.textContent).not.toContain('10 USD');
  mockQuotes.loading = false;
  await render();
  expect(el.textContent).not.toContain('$9.75');
});
