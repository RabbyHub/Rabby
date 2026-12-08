import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TDexQuoteData, useQuoteMethods } from '@/ui/views/Swap/hooks/quote';

const mockChain = {
  enum: 'ETH',
  id: 1,
  serverId: 'eth',
  nativeTokenAddress: 'eth',
};
const mockNativeToken = { id: 'eth', chain: 'eth', decimals: 18, price: 3000 };
const mockDeferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
let mockQuoteTask = mockDeferred<unknown>();
let mockGasMarketTask = mockDeferred<unknown[]>();
const mockWallet = {
  openapi: { getToken: jest.fn(async () => mockNativeToken) },
  getRecommendNonce: jest.fn(async () => '0x1'),
  getLastTimeGasSelection: jest.fn(async () => null),
  gasMarketV2: jest.fn(() => mockGasMarketTask.promise),
};
const mockSwapState = { supportedDEXList: ['DexA'] };

jest.mock('@/constant', () => ({
  DEX: { DexA: {} },
  ETH_USDT_CONTRACT: '0xusdt',
  SWAP_FEE_ADDRESS: '0xfee',
}));
jest.mock('@/ui/utils', () => ({
  formatUsdValue: (value: string) => `$${value}`,
  isSameAddress: (a = '', b = '') => a.toLowerCase() === b.toLowerCase(),
  useWallet: () => mockWallet,
}));
jest.mock('@rabby-wallet/rabby-swap', () => ({
  DEX_ENUM: { WRAPTOKEN: 'WrapToken' },
  getRouter: jest.fn(),
  getSpender: jest.fn(),
}));
jest.mock('@rabby-wallet/rabby-swap/dist/quote', () => ({
  getQuote: jest.fn(() => mockQuoteTask.promise),
}));
jest.mock('p-retry', () => ({
  __esModule: true,
  default: (task: () => unknown) => task(),
}));
jest.mock('@/ui/store', () => ({ useRabbySelector: jest.fn() }));
jest.mock('@/ui/state/swap', () => ({
  useSwapStore: (selector: (state: typeof mockSwapState) => unknown) =>
    selector(mockSwapState),
}));
jest.mock('@/utils/chain', () => ({ findChainByEnum: () => mockChain }));
jest.mock('@/ui/views/Swap/utils', () => ({
  getSwapChainId: () => 1,
  getSwapNativeTokenAddress: () => 'eth',
  isSwapWrapToken: () => false,
}));
jest.mock('@/ui/views/Swap/hooks/swapReport', () => ({
  verifyAndReportSwapSdk: () => ({ isSdkDataPass: true }),
}));

const NOW = 1_700_000_000_000;

describe('swap quote fetch time', () => {
  let root: Root;
  let methods: ReturnType<typeof useQuoteMethods>;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  const Probe = () => {
    methods = useQuoteMethods();
    return null;
  };

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(NOW);
    mockQuoteTask = mockDeferred();
    mockGasMarketTask = mockDeferred();
    root = createRoot(document.createElement('div'));
    act(() => root.render(createElement(Probe)));
  });
  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
  });

  const tick = async (ms: number) => {
    jest.advanceTimersByTime(ms);
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  };

  const getAllQuotes = (
    setQuote: (quote: TDexQuoteData) => void,
    inSufficient = false
  ) =>
    methods.getAllQuotes({
      userAddress: '0xuser',
      payToken: { id: 'eth', chain: 'eth', decimals: 18 } as any,
      receiveToken: { id: '0xusdc', chain: 'eth', decimals: 6 } as any,
      slippage: '0.5',
      fee: '0.25',
      payAmount: '1',
      chain: 'ETH' as any,
      inSufficient,
      setQuote,
    });

  it('stamps the quote when the dex responds, not after the gas estimate', async () => {
    const setQuote = jest.fn();
    const task = getAllQuotes(setQuote);

    await tick(1000);
    mockQuoteTask.resolve({ toTokenAmount: '3000000000', gasUsed: 100000 });
    await tick(0);
    await tick(2000);
    expect(setQuote).not.toHaveBeenCalled();

    mockGasMarketTask.resolve([{ level: 'normal', price: 1 }]);
    await task;

    expect(setQuote).toHaveBeenCalledTimes(1);
    expect(setQuote.mock.calls[0][0]).toMatchObject({
      name: 'DexA',
      fetchedAt: NOW + 1000,
      preExecResult: { isSdkPass: true, shouldApproveToken: false },
    });
  });

  it('stamps a quote fetched with an insufficient balance', async () => {
    const setQuote = jest.fn();
    const task = getAllQuotes(setQuote, true);

    await tick(500);
    mockQuoteTask.resolve({ toTokenAmount: '3000000000', gasUsed: 100000 });
    await task;

    expect(setQuote.mock.calls[0][0]).toMatchObject({
      name: 'DexA',
      fetchedAt: NOW + 500,
    });
  });
});
