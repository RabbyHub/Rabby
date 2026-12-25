import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createQueryClient } from '@/ui/query/queryClient';
import { useSwapQuotes } from '@/ui/terminal/pages/Trade/Swap/useSwapQuotes';
import type { SwapForm } from '@/ui/terminal/pages/Trade/Swap/useSwapForm';
import type { TDexQuoteData } from '@/ui/views/Swap/hooks/quote';
import type { DEX_ENUM } from '@rabby-wallet/rabby-swap';

const mockQuotes = jest.fn();
jest.mock('@/ui/wallet', () => ({
  wallet: {
    openapi: {
      suggestSlippage: async () => ({ suggest_slippage: 0.005 }),
      checkSlippage: async () => ({ is_valid: true }),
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

it('drops late quotes across addresses and does not request disabled sources', async () => {
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const client = createQueryClient();
  const root = createRoot(document.createElement('div'));
  let latest: ReturnType<typeof useSwapQuotes>;
  const Probe = ({ address, ids }: { address: string; ids: DEX_ENUM[] }) => {
    latest = useSwapQuotes(
      {
        address,
        chain: { enum: 'ETH', serverId: 'eth', id: 1 },
        amount: '1',
        pay: { id: 'eth', price: 1, decimals: 18 },
        receive: { id: 'usdt', price: 1, decimals: 6 },
      } as SwapForm,
      ids
    );
    return null;
  };
  const show = async (address: string, ids = ['1inch'] as DEX_ENUM[]) => {
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Probe, { address, ids })
        )
      )
    );
    await act(async () => {
      jest.advanceTimersByTime(1100);
    });
    await act(async () => {
      jest.advanceTimersByTime(5);
    });
  };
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
  try {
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
    expect(latest!.selected?.name).toBe('new');
    await show('bob', []);
    expect(latest!.selected).toBeUndefined();
    expect(mockQuotes).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    client.clear();
    jest.useRealTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
