import { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { isSwapQuoteExpired } from '@/ui/utils/quote';
import { RefreshIdProvider } from '@/ui/views/Swap/hooks/context';
import type { TDexQuoteData } from '@/ui/views/Swap/hooks/quote';
import { useTokenPair } from '@/ui/views/Swap/hooks/token';

const mockChain = {
  enum: 'ETH',
  id: 1,
  serverId: 'eth',
  nativeTokenAddress: 'eth',
  nativeTokenDecimals: 18,
};
const mockPayToken = {
  id: '0xusdt',
  chain: 'eth',
  symbol: 'USDT',
  decimals: 6,
  price: 1,
  amount: 100,
  raw_amount_hex_str: '0x5f5e100',
};
const mockReceiveToken = {
  id: '0xwbtc',
  chain: 'eth',
  symbol: 'WBTC',
  decimals: 8,
  price: 100000,
  amount: 0,
  raw_amount_hex_str: '0x0',
};
const mockTokens = {
  [mockPayToken.id]: mockPayToken,
  [mockReceiveToken.id]: mockReceiveToken,
};
const mockSwapState = {
  $$initialSelectedChain: 'ETH',
  selectedChain: 'ETH',
  selectedFromToken: mockPayToken,
  selectedToToken: mockReceiveToken,
  slippage: '1',
  autoSlippage: false,
  isCustomSlippage: false,
  setSelectedChain: jest.fn(),
  setSelectedFromToken: jest.fn(),
  setSelectedToToken: jest.fn(),
  setSlippage: jest.fn(),
  setAutoSlippage: jest.fn(),
  setIsCustomSlippage: jest.fn(),
};
const mockWallet = {
  openapi: {
    getToken: jest.fn(async (_: string, __: string, id: string) => {
      return mockTokens[id];
    }),
  },
  gasMarketV2: jest.fn(async () => []),
};
const mockQuoteRequests: {
  setQuote: (quote: TDexQuoteData) => void;
  finish: () => void;
}[] = [];
const mockQuoteMethods = {
  validSlippage: jest.fn(async () => ({ is_valid: true })),
  getAllQuotes: jest.fn(
    ({ setQuote }: { setQuote: (quote: TDexQuoteData) => void }) =>
      new Promise<void>((finish) => {
        mockQuoteRequests.push({ setQuote, finish });
      })
  ),
};

jest.mock('@/ui/state/swap', () => ({
  useSwapStore: (selector: (state: typeof mockSwapState) => unknown) =>
    selector(mockSwapState),
}));
jest.mock('@/ui/utils', () => ({
  getUiType: () => ({ isTab: false, isDesktop: false }),
  isSameAddress: (a = '', b = '') => a.toLowerCase() === b.toLowerCase(),
  useWallet: () => mockWallet,
}));
jest.mock('@rabby-wallet/rabby-swap', () => ({ WrapTokenAddressMap: {} }));
jest.mock('@/ui/views/Swap/hooks/quote', () => ({
  isSwapWrapToken: () => false,
  useQuoteMethods: () => mockQuoteMethods,
}));
jest.mock('@/ui/views/Swap/hooks/fee', () => ({
  getRabbyFeeInfo: () => ({ feeRate: '0.25', feeTier: 'default' }),
}));
jest.mock('@/ui/views/Swap/Component/ReserveGasPopup', () => ({}));
jest.mock('@/ui/views/Swap/Component/LowCreditModal', () => ({
  useLowCreditState: () => ({
    lowCreditToken: undefined,
    lowCreditVisible: false,
    setLowCreditToken: jest.fn(),
    setLowCreditVisible: jest.fn(),
  }),
}));
jest.mock('@/ui/hooks/useSearchParams', () => ({
  useSearchParams: () => ({}),
}));
jest.mock('@/ui/hooks/useChain', () => ({
  useAsyncInitializeChainList: jest.fn(),
}));
jest.mock('@/constant', () => ({
  EVENTS: { RELOAD_TX: 'RELOAD_TX' },
  SWAP_SUPPORT_CHAINS: [],
}));
jest.mock('@/constant/dex-swap', () => ({
  getDefaultSwapToTokenItem: () => undefined,
}));
jest.mock('@/utils/chain', () => ({
  findChain: () => mockChain,
  findChainByEnum: () => mockChain,
}));
jest.mock('@/utils/transaction', () => ({
  getGasTokenBalance: jest.fn(),
  convert18RawToTokenRaw: jest.fn(),
}));
jest.mock('@/utils/tempo', () => ({ isTempoChain: () => false }));
jest.mock('@/ui/utils/token', () => ({
  getChainDefaultToken: () => mockPayToken,
}));
jest.mock('@/ui/views/GasAccount/hooks/runtime', () => ({
  useGasAccountDepositFlowActive: () => false,
}));
jest.mock('@/eventBus', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
}));

const QUOTE_DEBOUNCE_MS = 1000;

const dexQuote = (toTokenAmount: string): TDexQuoteData =>
  (({
    name: 'DexA',
    isDex: true,
    fetchedAt: Date.now(),
    data: {
      fromToken: mockPayToken.id,
      toToken: mockReceiveToken.id,
      toTokenAmount,
      toTokenDecimals: mockReceiveToken.decimals,
    },
    preExecResult: {
      isSdkPass: true,
      shouldApproveToken: false,
      shouldTwoStepApprove: false,
      gasPrice: 1,
      gasUsed: 1,
      gasUsd: '$0.01',
      gasUsdValue: '0.01',
    },
  } as unknown) as TDexQuoteData);

const failedDexQuote = (): TDexQuoteData => ({
  name: 'DexA',
  isDex: true,
  data: null,
  preExecResult: null,
});

describe('swap expired quote refresh', () => {
  let root: Root;
  let tokenPair: ReturnType<typeof useTokenPair>;
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  const Probe = () => {
    tokenPair = useTokenPair('0xuser');
    return null;
  };
  const tick = (ms = 0) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const resolveQuoteRequest = (quote: TDexQuoteData) =>
    act(async () => {
      const request = mockQuoteRequests[mockQuoteRequests.length - 1];
      request.setQuote(quote);
      request.finish();
    });

  // 首次报价完成后进入确认态（暂停自动刷新），并停留到报价过期。
  const quoteThenWaitInConfirmState = async () => {
    await act(async () => {
      root.render(createElement(RefreshIdProvider, null, createElement(Probe)));
    });
    await tick();
    await act(async () => tokenPair.handleAmountChange('1'));
    await tick(QUOTE_DEBOUNCE_MS);
    await resolveQuoteRequest(dexQuote('100000'));
    await act(async () => tokenPair.setQuoteRefreshLocked(true));
    await tick(60 * 1000);
  };

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  });
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(1_700_000_000_000);
    jest.clearAllMocks();
    mockQuoteRequests.length = 0;
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
  });

  it('tracks when the selected quote was fetched', async () => {
    await act(async () => {
      root.render(createElement(RefreshIdProvider, null, createElement(Probe)));
    });
    await tick();
    await act(async () => tokenPair.handleAmountChange('1'));
    await tick(QUOTE_DEBOUNCE_MS);
    expect(mockQuoteRequests).toHaveLength(1);
    expect(tokenPair.activeQuoteFetchedAt).toBeUndefined();

    const quote = dexQuote('100000');
    await resolveQuoteRequest(quote);

    expect(tokenPair.currentProvider?.quote).toBe(quote.data);
    expect(tokenPair.activeQuoteFetchedAt).toBe(quote.fetchedAt);
    expect(tokenPair.quoteLoading).toBe(false);
    expect(isSwapQuoteExpired(tokenPair.activeQuoteFetchedAt)).toBe(false);
  });

  it('keeps an expired quote selected while the refresh is paused', async () => {
    await quoteThenWaitInConfirmState();

    expect(mockQuoteRequests).toHaveLength(1);
    expect(tokenPair.quoteLoading).toBe(false);
    expect(tokenPair.currentProvider?.actualReceiveAmount).toBe('0.001');
    expect(isSwapQuoteExpired(tokenPair.activeQuoteFetchedAt)).toBe(true);
  });

  it('requotes an expired quote and selects the new price', async () => {
    await quoteThenWaitInConfirmState();

    await act(async () => tokenPair.refreshExpiredQuote());
    expect(tokenPair.quoteLoading).toBe(true);
    expect(tokenPair.quoteRefreshCountdown?.expired).toBe(true);

    await tick(QUOTE_DEBOUNCE_MS);
    expect(mockQuoteRequests).toHaveLength(2);
    expect(tokenPair.quoteLoading).toBe(true);

    const worseQuote = dexQuote('90000');
    await resolveQuoteRequest(worseQuote);

    expect(tokenPair.quoteLoading).toBe(false);
    expect(tokenPair.currentProvider?.quote).toBe(worseQuote.data);
    expect(tokenPair.currentProvider?.actualReceiveAmount).toBe('0.0009');
    expect(tokenPair.activeQuoteFetchedAt).toBe(worseQuote.fetchedAt);
    expect(isSwapQuoteExpired(tokenPair.activeQuoteFetchedAt)).toBe(false);
  });

  it('drops the expired quote when the requote fails', async () => {
    await quoteThenWaitInConfirmState();

    await act(async () => tokenPair.refreshExpiredQuote());
    await tick(QUOTE_DEBOUNCE_MS);
    await resolveQuoteRequest(failedDexQuote());

    expect(tokenPair.quoteLoading).toBe(false);
    expect(tokenPair.currentProvider).toBeUndefined();
    expect(tokenPair.activeQuoteFetchedAt).toBeUndefined();
  });
});
