import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from '@/ui/query/queryClient';
import { useSwapQuotes } from '@/ui/terminal/pages/Trade/Swap/useSwapQuotes';
import type { SwapForm } from '@/ui/terminal/pages/Trade/Swap/useSwapForm';
import type { TDexQuoteData } from '@/ui/views/Swap/hooks/quote';
import type { DEX_ENUM } from '@rabby-wallet/rabby-swap';

const mockQuotes = jest.fn();
const mockCheck = jest.fn();
const mockSuggest = jest.fn();
jest.mock('@/ui/wallet', () => ({
  wallet: {
    openapi: {
      suggestSlippage: () => mockSuggest(),
      checkSlippage: () => mockCheck(),
    },
  },
}));
jest.mock('@/ui/views/Swap/hooks/quote', () => ({
  isSwapWrapToken: () => false,
  useQuoteMethods: () => ({ getAllQuotes: mockQuotes }),
}));
jest.mock('@/ui/views/Swap/hooks/token', () => ({
  getDexQuoteScore: jest.fn(),
}));
jest.mock('@/ui/views/Swap/hooks/slippage', () => ({
  getSwapAutoSlippageValue: () => '1',
}));
jest.mock('@/ui/views/Swap/hooks/fee', () => ({
  getRabbyFeeInfo: () => ({ feeRate: '0.25' }),
}));
jest.mock('@/ui/utils/quote', () => ({
  isQuoteReceiveValueTooLowForEarlyDisplay: () => false,
}));

const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
let client: ReturnType<typeof createQueryClient>;
let root: ReturnType<typeof createRoot>;
let latest: ReturnType<typeof useSwapQuotes>;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  client = createQueryClient();
  root = createRoot(document.createElement('div'));
  mockCheck.mockResolvedValue({ is_valid: true });
  mockSuggest.mockResolvedValue({ suggest_slippage: 0.005 });
  mockQuotes.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  jest.useRealTimers();
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
});
function Probe({
  address,
  ids,
  slippage,
}: {
  address: string;
  ids: DEX_ENUM[];
  slippage?: string;
}) {
  latest = useSwapQuotes(
    {
      address,
      slippage,
      chain: { enum: 'ETH', serverId: 'eth', id: 1 },
      amount: '1',
      pay: { id: 'eth', price: 1, decimals: 18 },
      receive: { id: 'usdt', price: 1, decimals: 6 },
    } as SwapForm,
    ids
  );
  return null;
}
async function show(
  address: string,
  ids = ['1inch'] as DEX_ENUM[],
  slippage?: string
) {
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Probe, { address, ids, slippage })
      )
    )
  );
  await act(async () => {
    jest.advanceTimersByTime(1100);
  });
  await act(async () => {
    jest.advanceTimersByTime(5);
  });
}

it('distinguishes fallback slippage, range errors and server validation', async () => {
  mockSuggest.mockResolvedValueOnce({ suggest_slippage: 0 });
  await show('alice');
  expect(latest.tolerance).toBe('1');
  expect(latest.recommended).toBeUndefined();
  await show('alice', undefined, '100');
  expect(latest.slippageError).toBe('range');
  expect(latest.valid).toBe(false);
  await show('alice', undefined, '12');
  expect(latest.slippageError).toBeUndefined();
  expect(latest.valid).toBe(true);
  mockCheck.mockResolvedValueOnce({ is_valid: false });
  await show('alice', undefined, '0.01');
  expect(latest.slippageError).toBe('invalid');
  expect(latest.valid).toBe(false);
});

it('drops late quotes across addresses and does not request disabled sources', async () => {
  let finish!: (quotes: TDexQuoteData[]) => void;
  const quote = (name: string) =>
    ({
      name,
      data: { toTokenAmount: '1000000' },
      preExecResult: { isSdkPass: true },
    } as TDexQuoteData);
  mockQuotes
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    )
    .mockResolvedValue([quote('new')]);
  await show('alice');
  await show('bob');
  expect(mockQuotes).toHaveBeenCalledTimes(2);
  expect(mockQuotes.mock.calls[1][0]).toMatchObject({
    userAddress: 'bob',
    slippage: '0.5',
    dexIds: ['1inch'],
  });
  await act(async () => {
    finish([quote('old')]);
    await Promise.resolve();
    jest.advanceTimersByTime(10);
  });
  expect(latest.selected?.name).toBe('new');
  await show('bob', []);
  expect(latest.selected).toBeUndefined();
  expect(mockQuotes).toHaveBeenCalledTimes(2);
});
