import { act, createElement, Fragment, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { DEX_ENUM, WrapTokenAddressMap } from '@rabby-wallet/rabby-swap';
import { createQueryClient } from '@/ui/query/queryClient';
import { History } from '@/ui/terminal/pages/Trade/Swap/History';
import { SwapAction } from '@/ui/terminal/pages/Trade/Swap/SwapAction';
import { useSwapExecution } from '@/ui/terminal/pages/Trade/Swap/useSwapExecution';
import type { SwapForm } from '@/ui/terminal/pages/Trade/Swap/useSwapForm';
import type { SwapQuotes } from '@/ui/terminal/pages/Trade/Swap/useSwapQuotes';
import type { Account } from '@/background/service/preference';

const mockContext = jest.fn();
const mockSubmit = jest.fn();
const mockReceipt = jest.fn();
const mockHistory = jest.fn();
const mockPrepare = jest.fn();
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
jest.mock('@/constant', () => ({
  KEYRING_TYPE: { HdKeyring: 'HD Key Tree' },
  DEX_WITH_WRAP: {},
}));
jest.mock('@/ui/assets/terminal', () => ({ RcIconCloseCC: () => null }));
jest.mock('@/ui/utils/token', () => ({
  getTokenSymbol: ({ symbol }: { symbol: string }) => symbol,
}));
jest.mock('@/ui/utils/number', () => ({
  formatUsdValue: String,
  formatTokenAmount: String,
}));
jest.mock('@/ui/terminal/components/TerminalDialog', () => ({
  TerminalDialog: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/utils/tempo', () => ({ isTempoChain: () => false }));
jest.mock('@/utils/chain', () => ({
  findChain: () => null,
  findChainByServerID: () => null,
}));
jest.mock('@/ui/wallet', () => ({
  wallet: {
    getTerminalSwapContext: async () => ({
      available: true,
      revision: 'session',
      ...mockContext(),
    }),
    buildDexSwap: async () => [mockTx],
    submitTerminalSwapTxs: (request: unknown) => mockSubmit(request),
    getRecentTxHistory: async () => ({ status: mockReceipt() || 'pending' }),
    openapi: { getSwapTradeList: () => mockHistory() },
  },
}));
jest.mock('@/ui/component/MiniSignV2/services/SignatureService', () => ({
  signatureService: {
    fingerprint: JSON.stringify,
    prepare: (input: unknown) => mockPrepare(input),
  },
}));

const address = '0x1111111111111111111111111111111111111111';
const mockTx = {
  chainId: 1,
  from: address,
  to: WrapTokenAddressMap.ETH,
  value: '0x1',
  data: '0xd0e30db0',
};
const account = { address, type: 'HD Key Tree' } as Account;
const form = ({
  address,
  chain: { id: 1, enum: 'ETH', serverId: 'eth', nativeTokenAddress: 'eth' },
  pay: { id: 'eth', decimals: 0 },
  receive: { id: mockTx.to },
  amount: '1',
  gas: { gasLevel: 'normal' },
  gasLevel: 'normal',
  retry: jest.fn(),
  setAmount: jest.fn(),
} as unknown) as SwapForm;
const selected = {
  name: DEX_ENUM.WRAPTOKEN,
  data: { tx: mockTx, fromTokenAmount: '1', toTokenAmount: '1' },
  preExecResult: { isSdkPass: true, gasPrice: 10 },
};
const hash = '0x' + 'a'.repeat(64);
const refresh = jest.fn();
function Page({ expires }: { expires: number }) {
  const [history, setHistory] = useState(false);
  const [frozen, freeze] = useState<SwapQuotes['frozen']>();
  const quotes = ({
    selected,
    expires,
    valid: true,
    wrap: true,
    tolerance: '0',
    feeRate: '0',
    output: '1',
    frozen,
    freeze,
    cancel: () => freeze(undefined),
    refresh,
  } as unknown) as SwapQuotes;
  const execution = useSwapExecution(account, form, quotes);
  return createElement(
    Fragment,
    null,
    createElement(SwapAction, {
      form,
      quotes,
      execution,
      onSubmit: () => setHistory(true),
    }),
    history &&
      createElement(History, {
        address,
        chain: form.chain,
        progress: execution.progress,
        refreshBalance: form.retry,
      })
  );
}

it.each([
  { mev: true, label: 'page.terminal.trade.mevUsePopup' },
  { mev: false, label: 'page.terminal.trade.noRpc' },
])('disables submission and explains $label', async ({ mev, label }) => {
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement('div');
  const root = createRoot(el);
  mockContext.mockReturnValueOnce({ available: false, mev });
  try {
    await act(async () => {
      root.render(createElement(Page, { expires: Date.now() + 10000 }));
    });
    expect(el.querySelector('button:disabled')?.textContent).toBe(label);
    expect(mockPrepare).not.toHaveBeenCalled();
    expect(mockSubmit).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

it('keeps the quoted amounts marked as estimates after a successful receipt', async () => {
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const client = createQueryClient();
  const el = document.createElement('div');
  const root = createRoot(el);
  mockHistory.mockResolvedValue({ history_list: [], total_cnt: 0 });
  jest.useFakeTimers();
  mockReceipt.mockReturnValue('success');
  try {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(History, {
            address,
            chain: form.chain,
            progress: { status: 'submitted', hash, hashes: [hash] },
            refreshBalance: form.retry,
            submitted: {
              createAt: Date.now(),
              dex: 'wrap',
              pay: { symbol: 'ETH', amount: '1' },
              receive: { symbol: 'WETH', amount: '1' },
            },
          })
        )
      );
    });
    await act(async () => {
      jest.advanceTimersByTime(10);
    });
    expect(el.textContent).toContain('page.swap.Completed');
    expect(el.textContent).toContain('page.swap.estimate');
    expect(el.querySelector('h3')?.textContent).toContain(
      String(new Date().getFullYear())
    );
  } finally {
    act(() => root.unmount());
    client.clear();
    mockReceipt.mockReset();
    jest.useRealTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

it('requires a fresh second click, consumes once, and merges the final hash with remote history', async () => {
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const client = createQueryClient();
  const el = document.createElement('div');
  const root = createRoot(el);
  const click = (name: string) => {
    const button = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent === name || b.getAttribute('aria-label') === name
    );
    expect(button?.disabled).toBe(false);
    button!.click();
  };
  mockPrepare.mockResolvedValue({
    txs: [mockTx],
    isBlocked: false,
    gasMethod: 'native',
    selectedGas: { price: 10 },
    txsCalc: [
      {
        tx: { ...mockTx, nonce: '0x0', gas: '0x10000', gasPrice: '0xa' },
        gasLimit: '0x10000',
        preExecResult: { pre_exec: { success: true }, gas: { success: true } },
      },
    ],
  });
  mockHistory.mockResolvedValue({ history_list: [], total_cnt: 0 });
  let finish!: (result: unknown) => void;
  mockSubmit.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const show = async () =>
    act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Page, { expires: Date.now() + 10000 })
        )
      );
    });
  try {
    await show();
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.objectContaining({ autoSwitchGasAccount: false })
    );
    act(() => click('page.swap.title'));
    act(() => click('global.Cancel'));
    act(() => click('page.swap.title'));
    act(() => {
      jest.advanceTimersByTime(10001);
    });
    act(() => click('page.swap.confirm'));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mockSubmit).not.toHaveBeenCalled();
    await show();
    act(() => click('page.swap.title'));
    await act(async () => {
      click('page.swap.confirm');
      click('page.swap.confirm');
    });
    expect(mockSubmit).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('status.signing');
    expect(el.textContent).not.toContain('page.swap.Pending');
    await act(async () => finish({ hash, hashes: [hash] }));
    expect(el.textContent).toContain(hash);
    mockHistory.mockResolvedValue({
      history_list: [
        {
          chain: 'eth',
          tx_id: hash.toUpperCase(),
          create_at: 1,
          status: 'Pending',
          pay_token: { symbol: 'ETH' },
          receive_token: { symbol: 'WETH' },
          quote: { pay_token_amount: 1, receive_token_amount: 1 },
        },
      ],
      total_cnt: 1,
    });
    await act(async () => {
      jest.advanceTimersByTime(5100);
    });
    await act(async () => {
      jest.advanceTimersByTime(10);
    });
    expect(el.textContent).toContain('+1 WETH');
    expect(el.textContent).toContain('−1 ETH');
    expect(el.textContent).not.toContain(hash);
    act(() => el.querySelector<HTMLButtonElement>('li button')!.click());
    expect(el.textContent).toContain(hash.toUpperCase());
  } finally {
    act(() => root.unmount());
    client.clear();
    jest.useRealTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
