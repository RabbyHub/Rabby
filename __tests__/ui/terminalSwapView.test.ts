import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { quoteRow as mockQuoteRow } from '@/ui/terminal/pages/Trade/Swap/quotes';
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
  stale: false,
  wrap: false,
};
const mockSourceQuery = jest.fn();
const mockQuoteRequest = jest.fn();
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));
jest.mock('@/constant', () => ({
  SWAP_SUPPORT_CHAINS: ['ETH'],
  DEX_WITH_WRAP: { dex: { name: 'Dex' } },
  DEX: {
    dex: { name: 'Dex', chains: ['ETH'] },
    other: { name: 'Other', chains: ['ETH'] },
    bsc: { name: 'BSC only', chains: ['BSC'] },
  },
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
  useSwapQuotes: (_form: unknown, ids: string[]) => {
    mockQuoteRequest(ids);
    return {
      ...mockQuotes,
      rows: mockQuotes.routes.map((q) => ({
        ...mockQuoteRow(
          q as Parameters<typeof mockQuoteRow>[0],
          mockForm.receive as Parameters<typeof mockQuoteRow>[1]
        ),
        stale: mockQuotes.stale,
      })),
    };
  },
}));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => mockSourceQuery(),
}));
jest.mock('@/ui/query/openapiQuery', () => ({
  openapiQueryOptions: () => ({}),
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
  mockSourceQuery.mockReturnValue({ data: { dex_list: ['dex'] } });
  Object.assign(mockQuotes, {
    quoteKey: 'initial',
    tolerance: '0.5',
    slippageError: undefined,
    routes: [route('0.25')],
    stale: false,
    loading: false,
    wrap: false,
  });
});
afterEach(() => {
  act(() => root.unmount());
  localStorage.removeItem('rabby:terminal:swap:disabledDexIds');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});

it.each(['isPending', 'isError'])(
  'uses local sources while the DEX list %s, then respects the server list',
  async (state) => {
    localStorage.setItem('rabby:terminal:swap:disabledDexIds', '["other"]');
    mockSourceQuery.mockReturnValue({ [state]: true });
    await render();
    expect(mockQuoteRequest).toHaveBeenLastCalledWith(['dex']);
    click('page.terminal.trade.choose');
    expect(el.querySelector('[title="Dex"]')).not.toBeNull();
    expect(
      el
        .querySelector('[title="Other"]')
        ?.closest('button')
        ?.getAttribute('aria-pressed')
    ).toBe('false');
    expect(el.textContent).not.toContain('BSC only');
    mockSourceQuery.mockReturnValue({ data: { dex_list: ['other'] } });
    await render();
    expect(mockQuoteRequest).toHaveBeenLastCalledWith([]);
    expect(el.querySelector('[title="Dex"]')).toBeNull();
    expect(el.querySelector('[title="Other"]')).not.toBeNull();
  }
);

it('does not override an explicitly empty server list with local sources', async () => {
  mockSourceQuery.mockReturnValue({ data: { dex_list: [] } });
  await render();
  expect(mockQuoteRequest).toHaveBeenLastCalledWith([]);
  expect(el.textContent).toContain('page.swap.not-supported');
});

it('limits the network dialog to supported swap chains', async () => {
  await render();
  click('Ethereum');
  expect(el.textContent).toContain('networks: ETH');
});

it('shows the estimated USD below each amount alongside the balance', async () => {
  await render();
  const [pay, receive] = Array.from(
    el.querySelectorAll('span[title]')
  ).filter((span) => span.textContent?.includes('global.Balance'));
  expect(pay.parentElement?.textContent).toContain('~$10');
  expect(receive.parentElement?.textContent).toContain('~$10 (0.00%)');
});

it('rounds the percentage and does not present an inferred minimum as guaranteed', async () => {
  await render();
  expect(el.textContent).toContain('33.3%');
  expect(el.textContent).not.toContain('page.swap.minimum-received');
});

it('shows the effective slippage as Auto updates without selecting a matching preset', async () => {
  await render();
  const input = el.querySelector<HTMLInputElement>('#swap-slippage')!;
  expect(input.value).toBe('0.5');
  mockQuotes.tolerance = '0.1';
  await render();
  expect(input.value).toBe('0.1');
  const pressed = Array.from(
    el.querySelectorAll('button[aria-pressed="true"]'),
    (button) => button.textContent
  );
  expect(pressed).toContain('page.swap.Auto');
  expect(pressed).not.toContain('0.1');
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
  mockSourceQuery.mockReturnValue({ data: { dex_list: [] } });
  await render();
  expect(el.textContent).toContain('10 USD');
  expect(el.textContent).not.toContain('page.swap.best');
});

it('retains only disabled display rows during refresh of the same quote', async () => {
  await render();
  expect(el.textContent).toContain('≈ $9.75 page.terminal.trade.net');
  expect(el.textContent).toContain('page.swap.best');
  mockQuotes.loading = true;
  mockQuotes.stale = true;
  await render();
  expect(
    el.querySelector('button[aria-pressed]:disabled')?.textContent
  ).toContain('10 USD');
  mockQuotes.routes = [];
  await render();
  expect(el.textContent).not.toContain('10 USD');
  mockQuotes.loading = false;
  await render();
  expect(el.textContent).not.toContain('$9.75');
});
