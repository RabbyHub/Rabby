import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from '@/ui/query';
import GasAccount from '@/ui/terminal/pages/More/GasAccount';
import { gasAccountActions } from '@/ui/state/gasAccount';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { Deposit } from '@/ui/terminal/pages/More/GasAccount/Deposit';
import { submitDeposit } from '@/ui/terminal/pages/More/GasAccount/transactions';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { wallet } from '@/ui/wallet';
import { tokenDbService } from '@/db/services/tokenDbService';
import { ensureGasAccountBridgeSupportTokenList } from '@/ui/views/GasAccount/utils/bridgeSupportTokens';
import { fetchGasAccountBridgeQuote } from '@/ui/views/GasAccount/components/depositUtils';

jest.mock('@/ui/hooks/useMiniApprovalDirectSign', () => ({}));
jest.mock('@/ui/hooks/backgroundState/useAccount', () => ({
  useCurrentAccount: () => main,
}));
jest.mock('@/ui/utils/withAccountChange', () => ({
  useSyncCurrentAccount: jest.fn(),
}));
jest.mock('@/ui/utils/WalletContext', () => ({ useWallet: () => wallet }));
jest.mock('@/ui/state/account', () => ({
  accountActions: { getCurrentAccountAsync: jest.fn() },
}));
jest.mock('@/ui/state/gasAccount', () => ({
  gasAccountActions: { discoverRuntimeState: jest.fn() },
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/AccountSwitcher', () => ({
  AccountSwitcher: () => 'Account menu',
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/balance', () => ({
  useGasBalance: () => ({}),
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/Withdraw', () => ({}));
jest.mock('@/ui/views/GasAccount/hooks', () => ({
  useGasAccountSign: () => ({
    account: main,
    accountId: main.address,
    sig: 'session',
  }),
  useGasAccountMethods: () => ({}),
  useGasAccountRefresh: () => ({}),
  useGasAccountHistoryRefresh: () => ({}),
  useGasAccountInfo: () => ({
    value: { account: { id: main.address, balance: 0 } },
  }),
  useGasAccountHistory: () => ({ loading: true }),
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: { usd?: string }) =>
      params?.usd != null ? key + params.usd : key,
  }),
}));
jest.mock('antd', () => ({
  message: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@/constant', () => ({ KEYRING_TYPE: {} }));
jest.mock('@/ui/hooks/useBrandIcon', () => ({
  useBrandIcon: () => 'wallet-icon',
}));
jest.mock('@/ui/component/TokenWithChain', () => () => null);
jest.mock('ui/assets/terminal', () => ({
  RcIconCloseCC: () => null,
  RcIconSearchCC: () => null,
  RcIconCheckCC: () => null,
}));
jest.mock('@/utils/chain', () => ({
  waitForLocalMainnetList: jest.fn(),
  findChainByServerID: (id: string) => ({ name: id }),
}));
jest.mock('@/ui/utils/token', () => ({
  getTokenSymbol: (token: { symbol: string }) => token.symbol,
}));
jest.mock('@/ui/wallet', () => ({
  wallet: { openapi: { getToken: jest.fn() } },
}));
jest.mock('@/ui/utils', () => ({
  useWallet: () => wallet,
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));
jest.mock('@/utils/account', () => ({
  isFullVersionAccountType: (account: { type: string }) =>
    account.type !== 'watch',
  findAccountByPriority: (accounts: unknown[]) => accounts[0],
}));
jest.mock('@/ui/hooks/useAccounts', () => ({ useAccounts: jest.fn() }));
jest.mock('@/db/constants', () => ({
  CACHE_VALID_DURATION: 10_000,
  TOKEN_SYNC_SCENE: 'token',
}));
jest.mock('@/db/services/tokenDbService', () => ({
  tokenDbService: { queryTokens: jest.fn() },
}));
jest.mock('@/db/services/syncDbService', () => ({
  syncDbService: { getUpdatedAt: async () => Date.now() },
}));
jest.mock('@/ui/utils/portfolio/tokenUtils', () => ({
  queryTokensCache: jest.fn(),
}));
jest.mock('@/ui/views/GasAccount/utils/bridgeSupportTokens', () => ({
  ...jest.requireActual('@/ui/views/GasAccount/utils/bridgeSupportTokens'),
  ensureGasAccountBridgeSupportTokenList: jest.fn(),
}));
jest.mock('@/ui/views/GasAccount/components/depositUtils', () => ({
  MAX_GAS_ACCOUNT_DEPOSIT_USD: 500,
  getGasAccountBridgeRawAmount: ({ usdValue }: { usdValue: number }) =>
    String(usdValue * 1e6),
  fetchGasAccountBridgeQuote: jest.fn(),
}));
jest.mock('@/ui/terminal/pages/More/GasAccount/transactions', () => ({
  ...jest.requireActual('@/ui/terminal/pages/More/GasAccount/transactions'),
  submitDeposit: jest.fn(),
}));

const main = { address: '0xAAA', alianName: 'Main', type: 'hd', balance: 100 };
const payer = {
  address: '0xBBB',
  alianName: 'Savings',
  type: 'hd',
  balance: 40,
};
const asset = {
  id: '0x123',
  symbol: 'USDC',
  chain: 'base',
  amount: 40,
  decimals: 6,
  price: 1,
  is_core: true,
};
const accounts = [
  main,
  payer,
  { ...main, address: '0xCCC', type: 'watch' },
  { ...main, address: '0xDDD', balance: 0.5 },
];
const props = {
  gasAccountId: main.address,
  busy: false,
  setBusy: jest.fn(),
  onSuccess: jest.fn(),
  canContinue: () => true,
};
const current = () =>
  container.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
const rows = () =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[data-option]')
  );
const button = (label: string) =>
  Array.from(container.querySelectorAll('button')).find(
    (el) => el.textContent === label
  )!;
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
let root: Root;
let client: QueryClient;
let container: HTMLDivElement;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
    getAnimations: () => [],
  });
});
afterAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  client = createQueryClient();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  (useAccounts as jest.Mock).mockReturnValue({
    allSortedAccountList: accounts,
    fetchAllAccounts: jest.fn(),
  });
  (ensureGasAccountBridgeSupportTokenList as jest.Mock).mockResolvedValue({
    wallet_tokens: [{ chain_id: 'base', token_id: asset.id }],
    hyperliquid_tokens: [],
  });
  (tokenDbService.queryTokens as jest.Mock).mockImplementation(
    async (address: string) =>
      address === main.address
        ? [
            { ...asset, amount: 100 },
            { ...asset, id: 'other', symbol: 'OTHER' },
          ]
        : [asset]
  );
  (wallet.openapi.getToken as jest.Mock).mockResolvedValue(asset);
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  container.remove();
  jest.useRealTimers();
});
const render = async () => {
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Deposit, props)
      )
    )
  );
  await act(async () => jest.advanceTimersByTime(1));
};

test('the default follows the highest eligible USD holding across wallets, including Ethereum', async () => {
  const eth = {
    ...asset,
    chain: 'eth',
    id: 'eth',
    symbol: 'ETH',
    decimals: 18,
    amount: 0.1,
    price: 2000,
  };
  (ensureGasAccountBridgeSupportTokenList as jest.Mock).mockResolvedValue({
    wallet_tokens: [{ chain_id: asset.chain, token_id: asset.id }],
    hyperliquid_tokens: [{ chain_id: eth.chain, token_id: eth.id }],
  });
  (tokenDbService.queryTokens as jest.Mock).mockImplementation(
    async (address: string) =>
      address === main.address
        ? [asset, { ...asset, id: 'unsupported', amount: 500 }]
        : [eth]
  );
  (wallet.openapi
    .getToken as jest.Mock).mockImplementation(async (address: string) =>
    address === main.address ? asset : eth
  );
  (useAccounts as jest.Mock).mockReturnValue({
    allSortedAccountList: [main],
    fetchAllAccounts: jest.fn(),
  });
  await render();
  expect(current().textContent).toContain('USDC');
  (useAccounts as jest.Mock).mockReturnValue({
    allSortedAccountList: [main, payer],
    fetchAllAccounts: jest.fn(),
  });
  await render();
  expect(current().textContent).toContain('ETH');
  expect(wallet.openapi.getToken).toHaveBeenLastCalledWith(
    payer.address,
    eth.chain,
    eth.id
  );
});

test('selecting the same token on another wallet changes the payment account, not the Gas Account', async () => {
  let finish!: (token: typeof asset) => void;
  (wallet.openapi.getToken as jest.Mock).mockReturnValueOnce(
    new Promise<typeof asset>((resolve) => {
      finish = resolve;
    })
  );
  await render();
  expect(tokenDbService.queryTokens).toHaveBeenCalledTimes(2);
  expect(current().textContent).not.toMatch(/Main|0x|base/i);
  act(() => current().click());
  const [a, b, other] = rows();
  expect(a.getAttribute('aria-current')).toBe('true');
  expect(b.getAttribute('aria-current')).toBe('false');
  expect(b.textContent).toContain('Savings');
  expect(b.textContent).not.toMatch(/0x|base/i);
  expect(b.querySelector('img[src="wallet-icon"]')).not.toBeNull();
  expect(other.disabled).toBe(true);
  expect(other.textContent).toContain('page.terminal.gas.unsupported');
  await act(async () => b.click());
  await act(async () => finish({ ...asset, amount: 100 }));
  await act(async () => jest.advanceTimersByTime(1));
  expect(current().textContent).not.toMatch(/Savings|0x|base/i);
  expect(current().textContent).toContain('40 USDC');
  expect(wallet.openapi.getToken).toHaveBeenLastCalledWith(
    payer.address,
    asset.chain,
    asset.id
  );
  act(() => button('$50').click());
  expect(button('page.terminal.gas.topUp').disabled).toBe(true);
  act(() => button('$5').click());
  await act(async () => button('page.terminal.gas.topUp').click());
  expect(submitDeposit).toHaveBeenCalledWith(
    expect.objectContaining({
      account: payer,
      gasAccountId: main.address,
      token: expect.objectContaining({ owner_addr: payer.address }),
      amount: 5,
      rawAmount: '5000000',
    })
  );
  expect(props.onSuccess).toHaveBeenCalled();
});

const estimate = () => container.querySelector<HTMLElement>('p[role="status"]');

test('direct deposits show the amount immediately without requesting a quote', async () => {
  await render();
  const line = estimate();
  expect(line?.textContent).toBe('');
  act(() => button('$5').click());
  expect(estimate()).toBe(line);
  expect(line?.textContent).toContain('$5.00');
  expect(line?.getAttribute('aria-busy')).toBe('false');
  expect(fetchGasAccountBridgeQuote).not.toHaveBeenCalled();
});

test('a bridge estimate keeps its place through debounce, loading and changes of amount', async () => {
  (ensureGasAccountBridgeSupportTokenList as jest.Mock).mockResolvedValue({
    wallet_tokens: [],
    hyperliquid_tokens: [{ chain_id: 'base', token_id: asset.id }],
  });
  let finish!: () => void;
  const fetchQuote = fetchGasAccountBridgeQuote as jest.Mock;
  fetchQuote
    .mockResolvedValueOnce({ tx: {}, to_token_amount: 4.9 })
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ tx: {}, to_token_amount: 9.8 });
      })
    );
  await render();
  const line = estimate()!;
  act(() => button('$5').click());
  expect(line.getAttribute('aria-busy')).toBe('true');
  expect(fetchQuote).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTime(310));
  await act(async () => jest.advanceTimersByTime(1));
  expect(line.textContent).toContain('$4.90');
  act(() => button('$10').click());
  expect(line.getAttribute('aria-busy')).toBe('true');
  expect(line.textContent).not.toContain('$4.90');
  await act(async () => jest.advanceTimersByTime(310));
  expect(estimate()).toBe(line);
  expect(line.getAttribute('aria-busy')).toBe('true');
  expect(button('page.terminal.gas.topUp').disabled).toBe(true);
  await act(async () => finish());
  await act(async () => jest.advanceTimersByTime(1));
  expect(line.getAttribute('aria-busy')).toBe('false');
  expect(line.textContent).toContain('$9.80');
  expect(button('page.terminal.gas.topUp').disabled).toBe(false);
});

test('a late bridge quote for the previous payer cannot enable the payment', async () => {
  (ensureGasAccountBridgeSupportTokenList as jest.Mock).mockResolvedValue({
    wallet_tokens: [],
    hyperliquid_tokens: [{ chain_id: 'base', token_id: asset.id }],
  });
  let finishMain!: () => void;
  let finishPayer!: () => void;
  const quote = { tx: { from: payer.address }, to_token_amount: 4.9 };
  const fetchQuote = fetchGasAccountBridgeQuote as jest.Mock;
  fetchQuote
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishMain = () =>
          resolve({ tx: { from: main.address }, to_token_amount: 4.8 });
      })
    )
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishPayer = () => resolve(quote);
      })
    );
  await render();
  act(() => button('$5').click());
  await act(async () => jest.advanceTimersByTime(310));
  expect(fetchQuote).toHaveBeenCalledWith(
    expect.objectContaining({ account: main })
  );
  act(() => current().click());
  await act(async () => rows()[1].click());
  expect(fetchQuote).toHaveBeenLastCalledWith(
    expect.objectContaining({ account: payer })
  );
  await act(async () => finishMain());
  await act(async () => jest.advanceTimersByTime(1));
  expect(button('page.terminal.gas.topUp').disabled).toBe(true);
  await act(async () => finishPayer());
  await act(async () => jest.advanceTimersByTime(1));
  await act(async () => button('page.terminal.gas.topUp').click());
  expect(submitDeposit).toHaveBeenCalledWith(
    expect.objectContaining({
      account: payer,
      gasAccountId: main.address,
      quote,
    })
  );
});

test('missing token details keep the selected payer and allow retry', async () => {
  (wallet.openapi.getToken as jest.Mock).mockResolvedValueOnce(null);
  await render();
  act(() => button('$5').click());
  expect(button('page.terminal.gas.topUp').disabled).toBe(true);
  await act(async () => button('global.tryAgain').click());
  await act(async () => jest.advanceTimersByTime(1));
  expect(current().textContent).not.toMatch(/Main|0x|base/i);
  expect(button('page.terminal.gas.topUp').disabled).toBe(false);
});

test('removing the selected payment wallet does not redirect an existing form to another payer', async () => {
  await render();
  act(() => button('$5').click());
  (useAccounts as jest.Mock).mockReturnValue({
    allSortedAccountList: [payer],
    fetchAllAccounts: jest.fn(),
  });
  await render();
  expect(current().textContent).toContain('unavailablePaymentWallet');
  expect(button('page.terminal.gas.topUp').disabled).toBe(true);
  expect(submitDeposit).not.toHaveBeenCalled();
});

test('same-chain holdings below the minimum remain disabled per wallet', async () => {
  (tokenDbService.queryTokens as jest.Mock).mockImplementation(
    async (address: string) => [
      { ...asset, amount: address === payer.address ? 0.5 : 100 },
    ]
  );
  await render();
  act(() => current().click());
  const [a, b] = rows();
  expect(a.disabled).toBe(false);
  expect(b.disabled).toBe(true);
  expect(b.textContent).toContain('Savings');
  expect(b.textContent).not.toMatch(/0x|base/i);
  expect(b.querySelector('img[src="wallet-icon"]')).not.toBeNull();
  expect(b.textContent).toContain('insufficientBalanceLabel');
});

test('empty support data offers retry instead of calling all assets unsupported', async () => {
  (ensureGasAccountBridgeSupportTokenList as jest.Mock).mockResolvedValueOnce({
    wallet_tokens: [],
    hyperliquid_tokens: [],
  });
  await render();
  act(() => current().click());
  expect(rows()).toHaveLength(0);
  expect(container.querySelector('dialog')?.textContent).toContain(
    'global.tryAgain'
  );
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('dialog [role="status"] button')!
      .click()
  );
  expect(rows().some((row) => !row.disabled)).toBe(true);
});

test('renders the Gas Account form before discovery and keeps it inactive until the session is known', async () => {
  let finish!: () => void;
  (gasAccountActions.discoverRuntimeState as jest.Mock).mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    })
  );
  useWalletStatusStore.setState({
    isInitialized: false,
    isBooted: true,
    isUnlocked: true,
  });
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(GasAccount))
    )
  );
  expect(gasAccountActions.discoverRuntimeState).not.toHaveBeenCalled();
  expect(container.querySelector('input')?.disabled).toBe(true);
  await act(async () => useWalletStatusStore.setState({ isInitialized: true }));
  expect(gasAccountActions.discoverRuntimeState).toHaveBeenCalledTimes(1);
  expect(container.querySelector('h1')?.textContent).toBe(
    'page.terminal.more.gasAccount'
  );
  expect(container.querySelector('h2')?.textContent).toBe(
    'page.terminal.gas.records'
  );
  expect(container.textContent).toContain('page.gasAccount.gasBalance');
  expect(container.textContent).toContain('page.terminal.gas.paying');
  expect(container.textContent).not.toMatch(
    /global.Loading|Account menu|USDC|noAvailableToken/
  );
  expect(button('$5').disabled).toBe(true);
  expect(button('page.terminal.gas.topUp').disabled).toBe(true);
  expect(tokenDbService.queryTokens).not.toHaveBeenCalled();
  await act(async () => finish());
  await act(async () => jest.advanceTimersByTime(1));
  expect(current().textContent).toContain('USDC');
  expect(button('$5').disabled).toBe(false);
  expect(button('page.terminal.gas.withdraw').disabled).toBe(false);
  act(() => useWalletStatusStore.setState({ isUnlocked: false }));
  expect(container.textContent).toBe('page.terminal.gas.locked');
});

test('the token picker keeps search and rows in place while availability is pending', async () => {
  let finish!: () => void;
  (ensureGasAccountBridgeSupportTokenList as jest.Mock).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () =>
        resolve({
          wallet_tokens: [{ chain_id: asset.chain, token_id: asset.id }],
          hyperliquid_tokens: [],
        });
    })
  );
  await render();
  expect(current().textContent).toBe('');
  act(() => current().click());
  const search = container.querySelector('dialog input');
  expect(search).not.toBeNull();
  expect(container.querySelector('dialog [aria-busy="true"]')).not.toBeNull();
  expect(container.textContent).not.toMatch(
    /global.Loading|noAvailableToken|noTokens/
  );
  await act(async () => finish());
  expect(container.querySelector('dialog input')).toBe(search);
  expect(rows()[0].textContent).toContain('USDC');
});
