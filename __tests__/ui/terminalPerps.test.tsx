import {
  resolveProjectedLiquidationPrice,
  resolveCrossMarginAvailableAfterMaintenance,
  calculateScaleOrdersWithSkew,
  resolveTriggerComparator,
  resolveTpSlTrigger,
  calPxDecimals,
  formatTpOrSlPrice,
  getErrorMessage,
  isBuilderFeeNotApprovedError,
  validatePriceInput,
} from '@/ui/terminal/pages/Perps/utils';
import {
  calcAmountFromPercentage,
  exceedsDirectionMax,
  calculateMaxScaleTotalSize,
  limitMaximum,
  triggerError,
} from '@/ui/terminal/pages/Perps/components/TradingPanel/utils';
import { resolveBboPrice } from '@/ui/terminal/pages/Perps/components/TradingPanel/containers/LimitTradingContainer';
import {
  calcTriggerPricesFromPnl,
  calcTriggerPricesFromRoi,
  calcEstimatedPnlFromPrice,
} from '@/ui/terminal/pages/Perps/components/TradingPanel/components/TPSLSettings';
import {
  createDefaultTpSlConfig,
  OrderType,
} from '@/ui/terminal/pages/Perps/types';
import {
  readOrderType,
  normalizeLedgerUpdates,
} from '@/ui/terminal/pages/Perps/store';
import { clearTerminalSpotMidsCache } from '@/ui/terminal/pages/Perps/components/modals/SpotSwapModal';
import React, { act } from 'react';
import BigNumber from 'bignumber.js';
import {
  ARB_USDC_TOKEN_ID,
  PERPS_ORDER_CONFIRM_SETTING_ORDER,
} from '@/constant/perps';
import { formatSpotState } from '@/ui/terminal/pages/Perps/utils';
import type { UserAbstractionResp } from '@rabby-wallet/hyperliquid-sdk';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import fs from 'fs';
import path from 'path';
import TerminalPerpsPage from '@/ui/terminal/pages/Perps';
import { useTerminalPerpsStore as store } from '@/ui/terminal/pages/Perps/store';
import { useTerminalPerpsInit } from '@/ui/terminal/pages/Perps/hooks/useTerminalPerpsInit';
import {
  weeklyBars,
  isCandleForChannel,
} from '@/ui/terminal/pages/Perps/components/ChartArea/candles';
import {
  computeUnifiedAccountRatio,
  computeCrossMarginRatio,
  computeSpotPortfolioValue,
  computeTotalCollateralBalance,
  computeLtvAdjustedPortfolioValue,
  computeBorrowCapUsed,
} from '@/ui/terminal/pages/Perps/accountSummary';
import { buildChartLineTagInfo } from '@/ui/terminal/pages/Perps/components/ChartArea/TerminalTradingViewChart';
import type { MarketData } from '@/ui/terminal/pages/Perps/types';

const mockWalletStatus = {
  isInitialized: true,
  isBooted: true,
  isUnlocked: true,
};
const mockHeader = { currentAccount: null as typeof account | null };
const mockWallet = {
  setPerpsMarginModePreference: jest.fn(async () => undefined),
  setPerpsQuoteUnit: jest.fn(async () => undefined),
  setMarketSlippage: jest.fn(async () => undefined),
  setPerpsOrderConfirmation: jest.fn(async () => undefined),
  setSoundEnabled: jest.fn(async () => undefined),
  setPerpsShowPopularTradings: jest.fn(async () => undefined),
  getPerpsWidgetEnabled: jest.fn(async () => false),
  setPerpsCandleInterval: jest.fn(async () => undefined),
  setPerpsTpslIntroShown: jest.fn(async () => undefined),
  setPerpsTpslModePreference: jest.fn(async () => undefined),
};
const mockInfo = {
  getUserAbstraction: async () => 'unifiedAccount',
  getUsersFees: async () => ({}),
  getMaxBuilderFee: async () => 0,
  getSpotClearingHouseState: async () => ({ balances: [] }),
  getFrontendOpenOrders: async () => [],
  getUserFills: async () => [],
  getUserHistoricalOrders: async () => [],
  getUserFunding: async () => [],
  getUserTwapSliceFills: async () => [],
  getClearingHouseState: jest.fn(
    async () => store.getState().clearinghouseState
  ),
  getPreTransferCheck: jest.fn(async () => ({ fee: '0.25' })),
  getAllMids: jest.fn(async () => ({ '@166': '1.01', '@230': '0.99' })),
};
const mockOrders = {
  openMarket: jest.fn(),
  openTwap: jest.fn(),
  openScale: jest.fn(),
  openTpSlLimit: jest.fn(),
  spotStableCoinSwap: jest.fn(),
  updateMargin: jest.fn(),
  setPositionTpSl: jest.fn(),
  openTpSlMarket: jest.fn(),
  cancelOrder: jest.fn(),
  cancelOrders: jest.fn(),
  cancelAllOrders: jest.fn(),
  cancelTwap: jest.fn(),
  updateMarginModeLeverage: jest.fn(),
  openLimit: jest.fn(),
  closeMarket: jest.fn(),
  closeAllPositions: jest.fn(),
  reversePosition: jest.fn(),
  placePartialTpSlOrders: jest.fn(),
  modifyOrder: jest.fn(),
  modifyPositionTpSl: jest.fn(),
};
const mockFunding = {
  deposit: jest.fn(),
  submitPreparedDeposit: jest.fn(),
  withdraw: jest.fn(),
  transferToPerps: jest.fn(),
  getHypeGasReserve: jest.fn(async () => new BigNumber('0.5')),
};
const mockEnsure = jest.fn(async () => undefined);
const mockExchange = {
  marketOrderOpen: jest.fn(),
  marketOrderClose: jest.fn(),
  closeAllPositions: jest.fn(),
  limitOrderOpen: jest.fn(),
  placeTPSlMarketOrder: jest.fn(),
  placeTPSlLimitOrder: jest.fn(),
  multiOrder: jest.fn(),
  placeTwapOrder: jest.fn(),
  cancelOrder: jest.fn(),
  cancelTwapOrder: jest.fn(),
  updateLeverage: jest.fn(),
  bindTpslByOrderId: jest.fn(),
  updateTpslByOrderId: jest.fn(),
  modifyOrder: jest.fn(),
  getSlippagePx: jest.fn((px: string) => px),
};
const mockSetMode = jest.fn();
const mockTokens = jest.fn();
const mockQuote = jest.fn();
jest.mock(
  '@/ui/terminal/pages/Perps/hooks/useTerminalPerpsDepositWithdraw',
  () => ({
    useTerminalPerpsDepositWithdraw: () => mockFunding,
    buildPerpsDepositTxs: (...args: unknown[]) => mockQuote(...args),
  })
);
jest.mock('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading', () => ({
  ...jest.requireActual(
    '@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading'
  ),
  useTerminalPerpsOrders: () => mockOrders,
}));
jest.mock('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsState', () => ({
  ...jest.requireActual(
    '@/ui/terminal/pages/Perps/hooks/useTerminalPerpsState'
  ),
  getTradingSession: () => ({ sdk: mockWs, exchange: mockExchange, account }),
  useTerminalPerpsState: () => ({
    ensureLoginApproveSign: mockEnsure,
    isLogin: store((s) => s.isLogin),
    handleSetUserAbstraction: mockSetMode,
  }),
}));
jest.mock('@/ui/utils/portfolio/tokenUtils', () => ({
  queryTokensCache: jest.fn(async () => []),
  batchQueryTokens: (...args: unknown[]) => mockTokens(...args),
}));
jest.mock('@/ui/state/bridge', () => ({
  useBridgeStore: Object.assign(
    (select) => select({ supportedChains: ['ETH'] }),
    {
      getState: () => ({ fetchSupportedChains: async () => undefined }),
    }
  ),
}));
jest.mock('@/utils/chain', () => {
  const resolve = (serverId: string) => ({
    id: serverId === 'arb' ? 42161 : serverId === 'hyper' ? 999 : 1,
    name:
      serverId === 'arb'
        ? 'Arbitrum'
        : serverId === 'hyper'
        ? 'HyperEVM'
        : 'Ethereum',
    enum:
      serverId === 'arb'
        ? 'ARBITRUM'
        : serverId === 'hyper'
        ? 'HYPER'
        : serverId.toUpperCase(),
    nativeTokenAddress: serverId === 'eth' ? 'eth' : serverId,
    nativeTokenDecimals: 18,
  });
  return {
    findChain: ({ serverId }: { serverId: string }) => resolve(serverId),
    findChainByServerID: (serverId: string) => resolve(serverId),
  };
});
const mockWs = {
  get ws() {
    return mockWs;
  },
  info: mockInfo,
  isConnected: true,
  on: jest.fn(),
  off: jest.fn(),
  subscribeToL2Book: jest.fn(() => ({ unsubscribe: jest.fn() })),
  subscribeToTrades: jest.fn(() => ({ unsubscribe: jest.fn() })),
};
jest.mock('@/ui/terminal/pages/Perps/sdk', () => ({
  getTerminalPerpsSDK: () => mockWs,
  assertCurrentSDK: jest.fn(),
  destroyTerminalPerpsSDK: jest.fn(),
  destroyTerminalBboSDK: jest.fn(),
  applyTerminalPerpsSigner: () => true,
}));
jest.mock('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsInit', () => ({
  useTerminalPerpsInit: jest.fn(),
}));
jest.mock('@/ui/utils', () => ({
  useWallet: () => mockWallet,
  isSameAddress: (a?: string, b?: string) =>
    Boolean(a && b && a.toLowerCase() === b.toLowerCase()),
  sinceTime: () => '1m ago',
  splitNumberByStep: (v: unknown) => String(v),
  formatNumber: (v: unknown) => String(v),
  formatUsdValue: (v: unknown) => `$${Number(v || 0).toFixed(2)}`,
}));
jest.mock('@/ui/component', () => ({
  TokenWithChain: ({ token }: { token?: { symbol?: string } }) => (
    <span>{token?.symbol || ''}</span>
  ),
}));
jest.mock('@/constant', () => ({
  CHAINS_ENUM: {
    ETH: 'ETH',
    ARBITRUM: 'ARBITRUM',
    HYPER: 'HYPER',
  },
  KEYRING_CLASS: {
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
    GNOSIS: 'Gnosis',
    WATCH: 'Watch Address',
    HARDWARE: {
      ONEKEY: 'Onekey Hardware',
      LEDGER: 'Ledger Hardware',
      KEYSTONE: 'QR Hardware Wallet Device',
      TREZOR: 'Trezor Hardware',
      GRIDPLUS: 'GridPlus Hardware',
      BITBOX02: 'BitBox02 Hardware',
      IMKEY: 'imKey Hardware',
    },
  },
  KEYRING_TYPE: {
    SimpleKeyring: 'Simple Key Pair',
    HdKeyring: 'HD Key Tree',
    GnosisKeyring: 'Gnosis',
    WatchAddressKeyring: 'Watch Address',
  },
}));
jest.mock('@/ui/terminal/components/AddressPicker/AddressMenu', () => ({
  AddressMenu: ({
    account,
    menu,
  }: {
    account?: { alianName?: string; address?: string };
    menu?: { triggerFallback?: string };
  }) => (
    <button type="button">
      {account?.alianName ||
        account?.address ||
        menu?.triggerFallback ||
        'Account'}
    </button>
  ),
}));
jest.mock('@/ui/terminal/components/AddressPicker/AddressRow', () => ({
  walletBalance: () => '$0',
}));
jest.mock('@/ui/state/walletStatus', () => ({
  useWalletStatusStore: Object.assign((select) => select(mockWalletStatus), {
    getState: () => mockWalletStatus,
  }),
}));
jest.mock('@/ui/state/accountToDisplay', () => ({
  useAccountToDisplayStore: (select) => select({ accountsList: [] }),
}));
jest.mock('@/ui/state/account', () => ({
  useAccountStore: Object.assign((select) => select(mockHeader), {
    getState: () => mockHeader,
  }),
}));
jest.mock('@/ui/state/preference', () => ({
  usePreferenceStore: (select) => select({ locale: 'en' }),
}));
jest.mock('react-i18next', () => {
  const messages = jest.requireActual('../../_raw/locales/en/messages.json');
  const lookup = (key: string, values?: Record<string, unknown>) => {
    const raw =
      key.split('.').reduce((obj, part) => obj?.[part], messages) ?? key;
    if (typeof raw !== 'string' || !values) return raw;
    return raw.replace(/\{\{(\w+)\}\}/g, (_, k) =>
      values[k] !== undefined ? String(values[k]) : `{{${k}}}`
    );
  };
  return {
    useTranslation: () => ({ t: lookup }),
    Trans: ({
      i18nKey,
      values,
    }: {
      i18nKey: string;
      values?: Record<string, unknown>;
    }) => lookup(i18nKey, values),
  };
});
jest.mock('@rabby-wallet/hyperliquid-sdk', () => ({
  UserAbstraction: {
    UNIFIED_ACCOUNT: 'unifiedAccount',
    DISABLED: 'disabled',
    PORTFOLIO_MARGIN: 'portfolioMargin',
  },
  UserAbstractionResp: {
    unifiedAccount: 'unifiedAccount',
    disabled: 'disabled',
    portfolioMargin: 'portfolioMargin',
    default: 'default',
  },
}));
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
const originalResize = window.ResizeObserver;
const originalMatch = window.matchMedia;
const originalDialog = {
  showModal: HTMLDialogElement.prototype.showModal,
  close: HTMLDialogElement.prototype.close,
  getAnimations: HTMLDialogElement.prototype.getAnimations,
};
beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
    getAnimations: () => [],
  });
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = jest.fn().mockReturnValue({
    matches: true,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  });
  document.body.append(container);
});
afterAll(() => {
  Object.assign(HTMLDialogElement.prototype, originalDialog);
  window.ResizeObserver = originalResize;
  window.matchMedia = originalMatch;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  container.remove();
});
beforeEach(() => {
  jest.clearAllMocks();
  clearTerminalSpotMidsCache();
  localStorage.clear();
  mockHeader.currentAccount = null;
  mockTokens.mockResolvedValue([]);
  mockQuote.mockResolvedValue({
    usdc: '20',
    txs: [
      {
        from: account.address,
        to: '0x1',
        chainId: 1,
        value: '0x0',
        data: '0x',
      },
    ],
    isHyper: false,
    tokenChain: 'eth',
    tokenId: 'eth',
    accountAddress: account.address,
  });
  mockWalletStatus.isUnlocked = true;
  root = createRoot(container);
  store.setState({ ...store.getInitialState(), isInitialized: true });
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
});
async function render(url = '/perps') {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[url]}>
        <TerminalPerpsPage />
      </MemoryRouter>
    );
  });
}
function click(text: string) {
  const btn = Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent === text
  );
  expect(btn).toBeDefined();
  act(() => btn!.click());
}
it('keeps the engine and market connections unmounted while locked', async () => {
  mockWalletStatus.isUnlocked = false;
  await render();
  expect(container.textContent).toContain('Wallet is locked');
  expect(container.textContent).toContain('Unlock Rabby');
  expect(useTerminalPerpsInit).not.toHaveBeenCalled();
  expect(mockWs.subscribeToL2Book).not.toHaveBeenCalled();
});
it('mounts all seven modules and switches between independent book and trade streams', async () => {
  await render();
  expect(useTerminalPerpsInit).toHaveBeenCalledWith(true);
  expect(
    Array.from(container.querySelectorAll('section'), (s) =>
      s.getAttribute('aria-label')
    )
  ).toEqual([
    'Perps toolbar',
    'Market chart',
    'Order book and trades',
    'Account history',
    'Trading panel',
    'Account summary',
    'Market status',
  ]);
  expect(container.querySelector('iframe')?.title).toBe(
    'tradingview-advanced-chart'
  );
  expect(mockWs.subscribeToL2Book).toHaveBeenCalledTimes(1);
  click('Trades');
  expect(
    mockWs.subscribeToL2Book.mock.results[0].value.unsubscribe
  ).toHaveBeenCalled();
  expect(mockWs.subscribeToTrades).toHaveBeenCalledWith(
    'BTC',
    expect.any(Function)
  );
  expect(container.textContent).toContain('software account');
});
it('keeps both directions clickable and checks their limits separately', async () => {
  const account = {
    type: 'Simple Key Pair',
    address: '0x' + 'ab'.repeat(20),
    brandName: 'Private Key',
  };
  const market: MarketData = {
    name: 'BTC',
    displayName: 'BTC',
    quoteAsset: 'USDC',
    markPx: '100',
    midPx: '100',
    szDecimals: 3,
    pxDecimals: 3,
    marginTableId: 1,
    maxLeverage: 10,
    maxUsdValueSize: '10000',
    index: 0,
    dexId: '',
  };
  store.setState({
    isLogin: true,
    orderType: 'market',
    needApproveBuilderFee: false,
    currentAccount: account,
    marketData: [market],
    marketDataMap: { BTC: market },
    positionSize: { amount: '1', notionalValue: '100', inputSource: 'amount' },
    wsActiveAssetData: {
      coin: 'BTC',
      user: account.address,
      markPx: '100',
      availableToTrade: ['10', '0'],
      maxTradeSzs: ['2', '0.5'],
      leverage: { type: 'isolated', value: 10 },
    },
  });
  await render();
  click('Sell / Short');
  expect(container.querySelector('[role=alert]')?.textContent).toContain(
    'Insufficient balance'
  );
  click('Buy / Long');
  expect(container.querySelector('dialog')?.textContent).toContain('Buy/Long');
  await act(async () => {
    store.setState({ currentAccount: undefined, isLogin: false });
  });
  expect(container.querySelector('dialog')).toBeNull();
});
it('pops the top funding dialog without dropping the underlying action', async () => {
  await render('/perps?actions=deposit,swap&perpsSource=USDC&perpsTarget=USDH');
  const dialogs = container.querySelectorAll('dialog');
  expect(dialogs.length).toBe(2);
  expect(dialogs[1].textContent).toContain('USDH');
  expect(dialogs[1].textContent).toContain('USDC');
  await press('Close', dialogs[1]);
  expect(container.querySelectorAll('dialog').length).toBe(1);
  expect(container.querySelector('dialog')?.getAttribute('aria-label')).toBe(
    'Deposit'
  );
});
it('rejects foreign chart messages and saves only supported intervals', async () => {
  await render();
  const frame = container.querySelector('iframe')!;
  const origin = new URL(frame.src).origin;
  const send = (from: string, resolution: string) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: from,
          source: frame.contentWindow,
          data: {
            channel: 'rabby-tradingview-bridge-v1',
            kind: 'event',
            event: 'intervalChanged',
            payload: { resolution },
          },
        })
      );
    });
  send('https://example.com', '60');
  send(origin, 'unknown');
  expect(mockWallet.setPerpsCandleInterval).not.toHaveBeenCalled();
  send(origin, '60');
  expect(mockWallet.setPerpsCandleInterval).toHaveBeenCalledWith('1H');
  expect(store.getState().candleInterval).toBe('1H');
});
it('coalesces book frames and fills the limit price from the latest bid', async () => {
  await render();
  const frames: FrameRequestCallback[] = [];
  jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb) => frames.push(cb));
  const receive = ((mockWs.subscribeToL2Book.mock.calls[0] as unknown) as [
    unknown,
    (book: unknown) => void
  ])[1];
  const bid = (px: string) =>
    receive({ coin: 'BTC', levels: [[{ px, sz: '1', n: 1 }], []] });
  bid('201');
  bid('202');
  expect(frames).toHaveLength(1);
  act(() => frames[0](10));
  const row = Array.from(container.querySelectorAll('button')).find(
    (b) => b.firstElementChild?.textContent === '202'
  );
  expect(row).toBeDefined();
  act(() => row!.click());
  expect(store.getState()).toMatchObject({
    orderType: 'limit',
    clickedOrderBookPrice: { price: '202', seq: 1 },
  });
  expect(fields()[0].value).toBe('202');
});
it('remounts an unresponsive chart only once on network recovery', async () => {
  await render();
  const original = container.querySelector('iframe');
  act(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  const replaced = container.querySelector('iframe');
  expect(replaced).not.toBe(original);
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  expect(container.querySelector('iframe')).toBe(replaced);
});
const account = {
  type: 'Simple Key Pair',
  address: '0x' + 'ab'.repeat(20),
  brandName: 'Private Key',
};
const market: MarketData = {
  name: 'BTC',
  displayName: 'BTC',
  quoteAsset: 'USDC',
  markPx: '100',
  szDecimals: 3,
  pxDecimals: 3,
  marginTableId: 1,
  maxLeverage: 10,
  maxUsdValueSize: '10000',
  index: 0,
  dexId: '',
};
const usdc = {
  chain: 'arb',
  id: ARB_USDC_TOKEN_ID,
  amount: 80,
  price: 1,
  decimals: 6,
  symbol: 'USDC',
  name: 'USD Coin',
};
const eth = {
  chain: 'eth',
  id: 'eth',
  amount: 1,
  price: 2000,
  decimals: 18,
  symbol: 'ETH',
  name: 'Ether',
};
const summary = {
  accountValue: '100',
  totalMarginUsed: '30',
  totalNtlPos: '200',
  totalRawUsd: '100',
};
function seed() {
  store.setState({
    currentAccount: account,
    isLogin: true,
    marketData: [market],
    marketDataMap: { BTC: market },
    userAbstraction: 'unifiedAccount' as UserAbstractionResp,
    userAbstractionStatus: 'ready',
    spotState: formatSpotState({
      balances: [
        { coin: 'USDC', token: 0, total: '80.129', hold: '0', entryNtl: '0' },
        { coin: 'USDT0', token: 268, total: '40', hold: '0', entryNtl: '0' },
      ],
    }),
    clearinghouseState: {
      time: 1,
      withdrawable: '80',
      crossMaintenanceMarginUsed: '0',
      marginSummary: summary,
      crossMarginSummary: summary,
      assetPositions: [
        {
          type: 'oneWay',
          position: {
            coin: 'BTC',
            szi: '2',
            entryPx: '90',
            leverage: { type: 'isolated', value: 10 },
            marginUsed: '30',
            maxLeverage: 10,
            positionValue: '200',
            returnOnEquity: '0.1',
            unrealizedPnl: '20',
            cumFunding: { sinceOpen: '0', sinceChange: '0', allTime: '0' },
          },
        },
      ],
    },
  });
}
const dialog = () => Array.from(container.querySelectorAll('dialog')).pop()!;
function button(label: string, scope: ParentNode = dialog()) {
  const found = Array.from(scope.querySelectorAll('button')).find(
    (b) =>
      !b.closest('[hidden]') &&
      (b.textContent === label ||
        b.title === label ||
        b.getAttribute('aria-label') === label)
  );
  if (!found) throw new Error('Missing button ' + label);
  return found;
}
async function press(label: string, scope: ParentNode = dialog()) {
  await act(async () => button(label, scope).click());
}
const input = (label: string, scope: ParentNode = dialog()) =>
  Array.from(
    scope.querySelectorAll<HTMLInputElement>(
      'input[aria-label="' + label + '"]'
    )
  ).find((el) => !el.closest('[hidden]'))!;
function enter(label: string, value: string, scope: ParentNode = dialog()) {
  const el = input(label, scope);
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function tick(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}
describe('Terminal Perps dialogs', () => {
  beforeEach(seed);
  it('preserves the chart and subscriptions when only the header address changes', async () => {
    await render();
    const frame = container.querySelector('iframe');
    mockHeader.currentAccount = { ...account, address: '0x' + 'de'.repeat(20) };
    await render();
    expect(container.querySelector('iframe')).toBe(frame);
    expect(mockWs.subscribeToL2Book).toHaveBeenCalledTimes(1);
    expect(
      mockWs.subscribeToL2Book.mock.results[0].value.unsubscribe
    ).not.toHaveBeenCalled();
  });
  it('ignores a late quote after the amount changes and prevents duplicate deposits', async () => {
    jest.useFakeTimers();
    mockTokens.mockResolvedValue([eth]);
    let resolveQuote!: (data: {
      usdc: string;
      txs: unknown[];
      isHyper: boolean;
      accountAddress: string;
    }) => void;
    mockQuote
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveQuote = resolve;
          })
      )
      .mockResolvedValueOnce({
        usdc: '399',
        txs: [
          {
            from: account.address,
            to: '0x1',
            chainId: 1,
            value: '0x0',
            data: '0x',
          },
        ],
        isHyper: false,
        bridgeId: 'relay',
        duration: 120,
        accountAddress: account.address,
      });
    await render('/perps?actions=deposit');
    enter('Amount', '200');
    await tick(300);
    enter('Amount', '400');
    await tick(300);
    await act(async () =>
      resolveQuote({
        usdc: '199',
        txs: [],
        isHyper: false,
        accountAddress: account.address,
      })
    );
    expect(dialog().textContent).toContain('$399.00');
    expect(dialog().textContent).toContain('~2 min');
    let resolveDeposit!: () => void;
    mockFunding.submitPreparedDeposit.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDeposit = resolve;
        })
    );
    const submit = button('Deposit');
    act(() => {
      submit.click();
      submit.click();
    });
    expect(mockFunding.submitPreparedDeposit).toHaveBeenCalledTimes(1);
    expect(submit.disabled).toBe(true);
    await act(async () => resolveDeposit());
    expect(dialog()).toBeUndefined();
  });
  it('selects the largest supported holding, searches, enters USD and submits the bound quote', async () => {
    jest.useFakeTimers();
    mockTokens.mockResolvedValue([usdc, eth]);
    await render('/perps?actions=deposit');
    expect(mockTokens).toHaveBeenCalledWith(
      account.address,
      mockWallet,
      undefined,
      false,
      false
    );
    expect(button('Select deposit token').textContent).toContain('ETH');
    await press('Select deposit token');
    enter('Search tokens', 'USD Coin');
    const sheetButtons = Array.from(
      dialog().querySelectorAll<HTMLButtonElement>('button[aria-pressed]')
    );
    expect(sheetButtons.every((b) => !b.textContent?.includes('ETH'))).toBe(
      true
    );
    const arb = sheetButtons.find((b) => b.textContent?.includes('USDC'))!;
    act(() => arb.click());
    enter('Amount', '4');
    expect(dialog().textContent).toMatch(/minimum deposit/i);
    expect(button('Deposit').disabled).toBe(true);
    await press('25%');
    expect(input('Amount').value).toBe('$20');
    await tick(299);
    expect(mockQuote).not.toHaveBeenCalled();
    await tick(1);
    expect(dialog().textContent).toContain('$20.00');
    expect(dialog().textContent).toContain('~1 min');
    await press('Deposit');
    expect(mockFunding.submitPreparedDeposit).toHaveBeenCalledWith(
      expect.objectContaining({ usdc: '20' }),
      expect.objectContaining({ id: usdc.id })
    );
    expect(dialog()).toBeUndefined();
  });
  it('drops late balances on Perps account changes and blocks failed quotes', async () => {
    jest.useFakeTimers();
    let finish!: (data: unknown) => void;
    mockTokens
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
      .mockResolvedValue([eth]);
    await render('/perps?actions=deposit');
    await act(async () => {
      store.setState({
        currentAccount: { ...account, address: '0x' + 'cd'.repeat(20) },
      });
    });
    await act(async () => finish([usdc]));
    expect(button('Select deposit token').textContent).toContain('ETH');
    mockQuote.mockRejectedValueOnce(new Error('Route unavailable'));
    enter('Amount', '200');
    await tick(300);
    expect(dialog().textContent).toContain('Route unavailable');
    expect(button('Deposit').disabled).toBe(true);
  });
  it('shows pending history sheet and guards hardware accounts', async () => {
    store.setState({
      isLogin: false,
      localLoadingHistory: [
        {
          type: 'withdraw',
          status: 'pending',
          time: 1,
          usdValue: '5',
          hash: '0xabc',
        },
      ],
    });
    await render('/perps?actions=withdraw');
    await press('Max');
    expect(dialog().textContent).toContain('Read-only');
    expect(button('Withdraw').disabled).toBe(true);
    await press('History');
    expect(dialog().textContent).toContain('Pending');
    expect(dialog().textContent).toContain('$5.00');
  });
  it('switches withdrawal chains/tokens, deducts activation fee from max and binds gas reserve', async () => {
    await render('/perps?actions=withdraw');
    enter('Amount', '10');
    expect(dialog().textContent).toContain('$1');
    expect(dialog().textContent).toContain('~5 min');
    expect(dialog().textContent).toContain('$9.00');
    await press('Select withdraw chain');
    await press('HyperEVM');
    await press('Select withdraw token');
    const usdtBtn = Array.from(dialog().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('USDT')
    )!;
    await act(async () => usdtBtn.click());
    expect(mockInfo.getPreTransferCheck).toHaveBeenCalledTimes(2);
    // Available USDT = 40, activation fee = 0.25 -> max withdrawable = 39.75 -> 50% = 19.875
    await press('50%');
    expect(input('Amount').value).toBe('19.875');
    // Est. Receive = 19.875 - 0.5 (gas reserve only) = 19.375 -> $19.38 or $19.37
    expect(dialog().textContent).toContain('~2s');
    await press('Withdraw');
    expect(mockFunding.withdraw).toHaveBeenCalledWith(
      '19.875',
      'hyper',
      'USDT',
      0.5
    );
  });
  it('keeps the swap draft under a nested deposit, uses sheet pickers and preserves amount across coin switch', async () => {
    await render('/perps?actions=swap&perpsTarget=USDH');
    enter('Amount', '20');
    await press('Deposit USDC');
    expect(container.querySelectorAll('dialog')).toHaveLength(2);
    await press('Close');
    expect(input('Amount').value).toBe('20');
    await press('Swap from USDC');
    const usdtOption = Array.from(
      dialog().querySelectorAll('button')
    ).find((b) => b.textContent?.includes('USDT'))!;
    await act(async () => usdtOption.click());
    expect(input('Amount').value).toBe('20');
    enter('Amount', '14');
    expect(button('Swap').disabled).toBe(true);
    await press('50%');
    await press('Swap');
    expect(mockOrders.spotStableCoinSwap).toHaveBeenCalledWith(
      'USDT',
      false,
      '20',
      '1.01'
    );
  });
  it('uses raw Spot balances and falls back to 1:1 rate when mids fail', async () => {
    store.setState({
      userAbstraction: 'portfolioMargin' as UserAbstractionResp,
    });
    mockInfo.getAllMids.mockRejectedValueOnce(new Error('No price'));
    await render('/perps?actions=swap&perpsSource=USDT&perpsTarget=USDC');
    await act(async () => {
      await Promise.resolve();
    });
    expect(dialog().textContent).toContain('1:1 rate');
    await press('Max');
    expect(input('Amount').value).toBe('40');
    await press('Swap');
    expect(mockOrders.spotStableCoinSwap).toHaveBeenCalledWith(
      'USDT',
      false,
      '40',
      '1'
    );
  });
  it('transfers full-precision Spot USDC without premature 2-decimal truncation', async () => {
    await render('/perps?actions=transfer-to-perps');
    await press('Max');
    expect(input('Amount').value).toBe('80.12');
    enter('Amount', '80.129');
    await press('Confirm');
    expect(mockFunding.transferToPerps).toHaveBeenCalledWith('80.129');
  });
  it('advances to the locked swap pair only after enabling Unified Account', async () => {
    await render(
      '/perps?actions=enable-unified&perpsNext=swap&perpsTarget=USDH&perpsDisableSwitch=true'
    );
    mockSetMode.mockRejectedValueOnce(new Error('Mode rejected'));
    await press('Enable');
    expect(dialog().textContent).toContain('Mode rejected');
    await press('Enable');
    expect(mockSetMode).toHaveBeenCalledWith('unifiedAccount');
    expect(button('Swap to USDH').disabled).toBe(true);
    expect(button('Swap from USDC').disabled).toBe(true);
  });
  it('limits removable margin with the 10% + $0.10 floor and submits the signed delta', async () => {
    await render();
    await press('Manage Margin', container);
    expect(dialog().textContent).toContain('Liq. Price');
    expect(dialog().textContent).toContain('Liq. Distance');
    expect(dialog().textContent).toContain('Current Price');
    enter('Amount', '10');
    expect(button('Confirm').disabled).toBe(true);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain(
      '$20.10'
    );
    enter('Amount', '25');
    expect(dialog().textContent).toContain('→');
    await press('Confirm');
    expect(mockOrders.updateMargin).toHaveBeenCalledWith({
      coin: 'BTC',
      value: -5,
    });
  });
  it('validates full-position triggers and places a partial reduce-only stop through confirmation', async () => {
    await render();
    await press('Position TP/SL', container);
    enter('TP Trigger Price', '99');
    expect(button('Confirm').disabled).toBe(true);
    enter('TP Trigger Price', '120');
    expect(dialog().textContent).toContain('+60.00 USDC');
    await press('Confirm');
    await press('Confirm');
    expect(mockOrders.setPositionTpSl).toHaveBeenCalledWith(
      expect.objectContaining({ coin: 'BTC' }),
      {
        enabled: true,
        tpTriggerPx: '120',
        slTriggerPx: undefined,
      }
    );
    await press('Partial TP/SL', container);
    enter('SL Trigger Price', '85');
    await press('Confirm');
    await press('Confirm');
    expect(mockOrders.placePartialTpSlOrders).toHaveBeenCalledWith(
      expect.objectContaining({ coin: 'BTC' }),
      [
        expect.objectContaining({
          tpsl: 'sl',
          triggerPx: '85',
          size: '2',
        }),
      ]
    );
  });
  it('inverts short triggers and invalidates the draft when the position changes', async () => {
    const clearing = store.getState().clearinghouseState!;
    const item = clearing.assetPositions[0];
    const short = { ...item, position: { ...item.position, szi: '-2' } };
    store.setState({
      clearinghouseState: { ...clearing, assetPositions: [short] },
    });
    await render();
    await press('Position TP/SL', container);
    enter('TP Trigger Price', '105');
    expect(button('Confirm').disabled).toBe(true);
    enter('TP Trigger Price', '80');
    enter('SL Trigger Price', '110');
    expect(button('Confirm').disabled).toBe(false);
    act(() => {
      store.setState({ clearinghouseState: clearing });
    });
    expect(dialog().textContent).toContain('Position or market data changed');
    expect(mockOrders.setPositionTpSl).not.toHaveBeenCalled();
  });
  it('shows existing triggers in order list and cancels by coin and order ID', async () => {
    const order = {
      coin: 'BTC',
      side: 'A' as const,
      oid: 123,
      sz: '0',
      origSz: '0',
      isTrigger: true,
      isPositionTpsl: true,
      reduceOnly: true,
      triggerPx: '115',
      orderType: 'Take Profit Market',
      limitPx: '0',
      timestamp: 1,
      tif: null,
      triggerCondition: 'Above',
    };
    store.setState({
      openOrders: [
        order,
        { ...order, isPositionTpsl: false, sz: '1', origSz: '1', oid: 124 },
      ],
    });
    await render();
    await press('Position TP/SL', container);
    expect(dialog().textContent).toContain('115');
    await press('Cancel order 123');
    await press('TP/SL');
    await press('Cancel order 124');
    expect(mockOrders.cancelOrder.mock.calls).toEqual([
      [{ coin: 'BTC', oid: 123 }],
      [{ coin: 'BTC', oid: 124 }],
    ]);
  });
  it('navigates 3-page settings drawer, supports Portfolio Margin and persists optimistic toggles without duplicate slippage', async () => {
    await render();
    await press('Settings', container);
    expect(dialog().textContent).toContain('Account Type');
    expect(dialog().textContent).toContain('Order Confirmations');
    expect(dialog().textContent).not.toContain('Market Slippage');
    const accountTypeBtn = Array.from(
      dialog().querySelectorAll('button')
    ).find((b) => b.textContent?.includes('Account Type'))!;
    await act(async () => accountTypeBtn.click());
    const pmBtn = Array.from(dialog().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Portfolio Margin')
    )!;
    await act(async () => pmBtn.click());
    expect(mockSetMode).toHaveBeenCalledWith('portfolioMargin');
    await press('Back');
    const confirmBtn = Array.from(
      dialog().querySelectorAll('button')
    ).find((b) => b.textContent?.includes('Order Confirmations'))!;
    await act(async () => confirmBtn.click());
    const toggles = dialog().querySelectorAll<HTMLInputElement>(
      '[role=switch]'
    );
    expect(toggles).toHaveLength(PERPS_ORDER_CONFIRM_SETTING_ORDER.length);
    await act(async () => toggles[0].click());
    expect(mockWallet.setPerpsOrderConfirmation).toHaveBeenCalledWith(
      'limit',
      false
    );
  });
  it('submits inline limit close via confirmation, edits leverage and protects active margin mode', async () => {
    await render();
    const positions = container.querySelector(
      'section[aria-label="Account history"]'
    )!;
    enter('BTC limit price', '110', positions);
    enter('BTC close size', '1.5', positions);
    await press('Limit', positions);
    expect(dialog().textContent).toContain('110');
    expect(dialog().textContent).toContain('+30.00 USDC');
    await press('Confirm');
    expect(mockOrders.openLimit).toHaveBeenCalledWith({
      coin: 'BTC',
      isBuy: false,
      reduceOnly: true,
      size: '1.5',
      limitPx: '110',
      tif: 'Gtc',
    });
    await press('10x', container);
    expect(dialog().textContent).toContain('Up to');
    expect(dialog().textContent).toContain('10x');
    enter('Leverage', '6');
    expect(input('Leverage').value).toBe('6');
    await press('Confirm');
    expect(mockOrders.updateMarginModeLeverage).toHaveBeenCalledWith({
      coin: 'BTC',
      leverage: 6,
      isCross: false,
    });
    expect(button('Isolated', container).disabled).toBe(true);
  });
});
it('aggregates Sunday and Monday UTC into separate weeks', () => {
  const day = (n: number) => ({
    time: Date.UTC(2026, 11, n),
    open: n,
    high: n + 1,
    low: n - 1,
    close: n,
    volume: 10,
  });
  expect(weeklyBars([day(21), day(19), day(20)])).toEqual([
    {
      time: Date.UTC(2026, 11, 14),
      open: 19,
      high: 21,
      low: 18,
      close: 20,
      volume: 20,
    },
    day(21),
  ]);
});
it('keeps every Terminal Perps module independent of the legacy pages and store', () => {
  function scan(folder: string) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) scan(file);
      else if (/\.tsx?$/.test(file))
        expect(fs.readFileSync(file, 'utf8')).not.toMatch(
          /(?:views\/(?:DesktopPerps|Perps)|state\/perps)\b|not available yet|--r(?:b)?-|font-semibold|!important/i
        );
    }
  }
  scan(path.join(__dirname, '../../src/ui/terminal/pages/Perps'));
});
const panel = () =>
  container.querySelector('section[aria-label="Trading panel"]')!;
const fields = () =>
  Array.from(
    panel().querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')
  );
function setField(index: number, value: string) {
  const el = fields()[index];
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const book = { asks1: '101', asks5: '105', bids1: '99', bids5: '95' };
function trading(orderType: OrderType = 'limit') {
  seed();
  store.setState({
    orderType,
    needApproveBuilderFee: false,
    bboPrices: book,
    marketDataMap: { BTC: { ...market, midPx: '100' } },
    wsActiveAssetData: {
      coin: 'BTC',
      user: account.address,
      markPx: '100',
      availableToTrade: ['200', '100'],
      maxTradeSzs: ['4', '2'],
      leverage: { type: 'isolated', value: 10 },
    },
  });
}
function stream(markPx: string, midPx = markPx) {
  act(() =>
    store.setState({
      wsActiveAssetCtx: {
        coin: 'BTC',
        ctx: {
          markPx,
          midPx,
          impactPxs: [String(+midPx - 1), String(+midPx + 1)],
        },
      } as NonNullable<ReturnType<typeof store.getState>['wsActiveAssetCtx']>,
    })
  );
}
describe('Terminal trading rules', () => {
  it('keeps the side limit click gate independent of slider, zero and unknown limits', () => {
    const size = { amount: '1', notionalValue: '100' };
    expect(exceedsDirectionMax(size, 0.9)).toBe(true);
    for (const max of [1, 2, 0, undefined, -1])
      expect(exceedsDirectionMax(size, max)).toBe(false);
    expect(exceedsDirectionMax({ ...size, inputSource: 'slider' }, 0.1)).toBe(
      false
    );
    expect(calcAmountFromPercentage(100, '1.2345', 2)).toBe('1.2345');
    expect(limitMaximum(100, 10, 100, 3, 2, false)).toBe('11.900');
    expect(limitMaximum(100, 10, 100, 3, 2, true)).toBe('12.000');
  });
  it('projects cross from fill price and isolated from weighted entry, including portfolio margin', () => {
    const params = {
      baseSize: '1',
      entryPrice: '100',
      leverage: 10,
      maxLeverage: 20,
      pxDecimals: 2,
      currentPosition: { szi: '1', entryPx: '80', marginUsed: '8' },
      side: 'buy' as const,
      assumeSufficientMargin: true,
      crossMarginAvailableAfterMaintenance: 20,
    };
    expect(
      resolveProjectedLiquidationPrice({ ...params, marginMode: 'cross' })
        ?.liquidationPrice
    ).toBe('91.03');
    expect(
      resolveProjectedLiquidationPrice({ ...params, marginMode: 'isolated' })
        ?.liquidationPrice
    ).toBe('83.08');
    const crossMarginAvailableAfterMaintenance = resolveCrossMarginAvailableAfterMaintenance(
      { userAbstraction: 'portfolioMargin' }
    );
    expect(crossMarginAvailableAfterMaintenance).toBeNull();
    expect(
      resolveProjectedLiquidationPrice({
        ...params,
        marginMode: 'cross',
        crossMarginAvailableAfterMaintenance,
      })
    ).toBeNull();
    expect(
      resolveProjectedLiquidationPrice({
        ...params,
        marginMode: 'isolated',
        crossMarginAvailableAfterMaintenance,
      })?.liquidationPrice
    ).toBe('83.08');
  });
  it('rounds scale increments before allocating the final skewed leg', () => {
    const p = {
      coin: 'BTC',
      isBuy: true,
      totalSize: '1',
      szDecimals: 2,
      startPrice: '100',
      endPrice: '200',
      numGrids: 3,
    };
    expect(
      calculateScaleOrdersWithSkew(p).map((o) => [o.sz, o.limitPx])
    ).toEqual([
      ['0.33', '100'],
      ['0.33', '150'],
      ['0.33', '200'],
    ]);
    expect(
      calculateScaleOrdersWithSkew({ ...p, sizeSkew: 2 }).map((o) => o.sz)
    ).toEqual(['0.22', '0.33', '0.45']);
    expect(calculateMaxScaleTotalSize(30, 10, '100', '200', 3, 1, 2)).toBe(
      '2.00'
    );
    expect(calculateMaxScaleTotalSize(30, 10, '100', '200', 3, 2, 2)).toBe(
      '1.86'
    );
  });
  it('resolves both sides of all BBO levels and applies tick precision', () => {
    expect(
      (['cp1', 'cp5', 'q1', 'q5'] as const).map((k) => [
        resolveBboPrice(book, k, true),
        resolveBboPrice(book, k, false),
      ])
    ).toEqual([
      ['101', '99'],
      ['105', '95'],
      ['99', '101'],
      ['95', '105'],
    ]);
    expect(calPxDecimals(2, '60000')).toBe(0);
    expect(calPxDecimals(2, '1.23')).toBe(4);
    expect(formatTpOrSlPrice(0.0946168, 0)).toBe('0.094616');
    expect(validatePriceInput('123.456', 2)).toBe(false);
  });
  it('computes PNL, ROI and price triggers with both comparators', () => {
    expect(calcTriggerPricesFromPnl('-10', 100, '2', 3)).toEqual({
      buyTriggerPrice: '95',
      sellTriggerPrice: '105',
    });
    expect(calcTriggerPricesFromRoi('50', 100, 10, 3)).toEqual({
      buyTriggerPrice: '105',
      sellTriggerPrice: '95',
    });
    expect(calcEstimatedPnlFromPrice('95', 100, '2', 10, 'stopLoss')).toEqual({
      estimatedPnl: '-10.00',
      estimatedPnlPercent: '-50.00',
    });
    expect(
      resolveTpSlTrigger(
        { ...createDefaultTpSlConfig().takeProfit, value: '111' },
        false
      )
    ).toBe('111');
    expect(
      [true, false].flatMap((long) =>
        [true, false].map((tp) => resolveTriggerComparator(long, tp))
      )
    ).toEqual(['>=', '<=', '<=', '>=']);
    expect(
      [true, false].flatMap((sl) =>
        [true, false].map((buy) =>
          triggerError(sl, buy, 100, 100).split('.').pop()
        )
      )
    ).toEqual([
      'slBuyMustBeHigherThanMidPrice',
      'slSellMustBeLowerThanMidPrice',
      'tpBuyMustBeLowerThanMidPrice',
      'tpSellMustBeHigherThanMidPrice',
    ]);
  });
  it('shares stored order types and resets only the requested fields', () => {
    localStorage.setItem('perps_tpsl_mode_stopLoss', 'roi');
    const config = createDefaultTpSlConfig();
    store.setState({
      positionSize: { amount: '1', notionalValue: '100' },
      reduceOnly: true,
      tpslConfig: config,
      percentage: 25,
      sizeDisplayUnit: 'usd',
    });
    store.getState().switchOrderType('takeMarket');
    expect(localStorage.getItem('rabby_perps_last_order_type')).toBe(
      'take_market'
    );
    expect(readOrderType()).toBe('takeMarket');
    expect(store.getState()).toMatchObject({
      positionSize: { amount: '', notionalValue: '' },
      reduceOnly: true,
      percentage: 0,
      tpslConfig: config,
    });
    store.getState().switchOrderType('market');
    expect(readOrderType(true)).toBe('takeMarket');
    store.getState().resetTradingState();
    expect(store.getState()).toMatchObject({
      orderType: 'market',
      sizeDisplayUnit: 'usd',
      reduceOnly: false,
      tpslConfig: { stopLoss: { settingMode: 'roi' } },
    });
  });
});
describe('Terminal order forms', () => {
  it('gates region, deposit, enable, stablecoin swap and form errors in order', async () => {
    trading('market');
    const data = store.getState().wsActiveAssetData!;
    store.setState({
      hasPermission: false,
      needApproveBuilderFee: true,
      spotState: formatSpotState(),
      marketDataMap: { BTC: { ...market, midPx: '100', quoteAsset: 'USDH' } },
      wsActiveAssetData: { ...data, availableToTrade: ['0', '0'] },
    });
    await render();
    expect(panel().textContent).toContain('Not available in your region');
    expect(panel().textContent).not.toContain('Enable Trading');
    act(() => store.setState({ hasPermission: true }));
    expect(panel().textContent).toContain('Add funds to get started');
    act(() =>
      store.setState({
        wsActiveAssetData: { ...data, availableToTrade: ['1', '0'] },
      })
    );
    expect(panel().textContent).toContain('Enable Trading');
    act(() => store.setState({ needApproveBuilderFee: false }));
    expect(panel().textContent).toContain('Swap Stablecoins');
    setField(0, '0.01');
    expect(panel().textContent).not.toContain('Minimum order size');
    act(() =>
      store.setState({ marketDataMap: { BTC: { ...market, midPx: '100' } } })
    );
    expect(panel().textContent).toContain('Minimum order size');
  });
  it('targets only active price fields and never replays stale trades', async () => {
    trading();
    await render();
    const frames: FrameRequestCallback[] = [];
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => frames.push(cb));
    click('Trades');
    const receive = ((mockWs.subscribeToTrades.mock.calls[0] as unknown) as [
      string,
      (trades: unknown[]) => void
    ])[1];
    receive([{ coin: 'BTC', tid: 1, time: 1, px: '119', sz: '2', side: 'B' }]);
    act(() => frames.splice(0).forEach((f) => f(1)));
    const row = Array.from(container.querySelectorAll('button')).find(
      (el) => el.firstElementChild?.textContent === '119'
    )!;
    for (const type of [
      'limit',
      'market',
      'stopMarket',
      'stopLimit',
      'takeMarket',
      'takeLimit',
      'twap',
      'scale',
    ] as const) {
      act(() => store.getState().switchOrderType(type));
      const original = fields().map((el) => el.value);
      act(() => row.click());
      expect(store.getState().orderType).toBe(type);
      if (type === 'limit' || type === 'takeMarket' || type === 'stopMarket')
        expect(fields()[0].value).toBe('119');
      else if (type === 'takeLimit' || type === 'stopLimit')
        expect(fields()[1].value).toBe('119');
      else expect(fields().map((el) => el.value)).toEqual(original);
    }
  });
  it('uses the latest BBO once, locks cancel, persists the opt-out and preserves a failed draft', async () => {
    trading();
    await render();
    click('BBO');
    setField(0, '1');
    click('Buy / Long');
    expect(dialog().textContent).toContain('Counterparty 1');
    act(() => dialog().querySelector('input')!.click());
    act(() => store.setState({ bboPrices: { ...book, asks1: '102' } }));
    let fail!: (e: Error) => void;
    mockOrders.openLimit.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        })
    );
    const confirm = button('Confirm');
    act(() => {
      confirm.click();
      confirm.click();
    });
    expect(mockOrders.openLimit).toHaveBeenCalledTimes(1);
    expect(mockOrders.openLimit).toHaveBeenCalledWith(
      expect.objectContaining({ limitPx: '102', size: '1' })
    );
    expect(button('Confirm').disabled).toBe(true);
    act(() => {
      dialog().dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(dialog()).toBeDefined();
    await act(async () => fail(new Error('Order rejected')));
    expect(dialog()).toBeUndefined();
    expect(store.getState().positionSize.amount).toBe('1');
    expect(mockWallet.setPerpsOrderConfirmation).toHaveBeenCalledWith(
      'limit',
      false
    );
  });
  it('updates market confirmation and stop-loss values while preserving the submitted size', async () => {
    trading('market');
    const config = createDefaultTpSlConfig();
    config.enabled = true;
    config.stopLoss.settingMode = 'pnl';
    store.setState({ tpslConfig: config });
    await render();
    setField(0, '2');
    setField(2, '10');
    expect(fields()[2].value).toBe('-10');
    click('Buy / Long');
    expect(dialog().textContent).toContain('Mark Price<=95');
    stream('110', '109');
    expect(dialog().textContent).toContain('Mark Price<=104');
    expect(dialog().textContent).toContain('110.000 USDC');
    await press('Confirm');
    expect(mockOrders.openMarket).toHaveBeenCalledWith(
      expect.objectContaining({ size: '2', slTriggerPx: '104' })
    );
    expect(store.getState().positionSize.amount).toBe('');
  });
  it.each(['stopLimit', 'stopMarket'] as const)(
    'revalidates %s triggers when the mid crosses during confirmation',
    async (type) => {
      trading(type);
      await render();
      setField(0, '99');
      setField(type === 'stopLimit' ? 2 : 1, '1');
      click('Buy / Long');
      expect(dialog()).toBeUndefined();
      expect(container.textContent).toContain(
        'Stop buy order price must be higher'
      );
      setField(0, '101');
      click('Buy / Long');
      expect(dialog()).toBeDefined();
      stream('100', '102');
      await press('Confirm');
      expect(mockOrders.openTpSlLimit).not.toHaveBeenCalled();
      expect(mockOrders.openTpSlMarket).not.toHaveBeenCalled();
      expect(store.getState().positionSize.amount).toBe('1');
    }
  );
  it('keeps scale confirmation mandatory and lists each leg', async () => {
    trading('scale');
    await render();
    setField(0, '100');
    setField(1, '110');
    setField(2, '2');
    setField(3, '3');
    click('Place Order');
    expect(dialog().textContent).toContain('Order Preview');
    expect(dialog().textContent).toContain('105');
    expect(dialog().querySelector('input')).toBeNull();
    await press('Confirm');
    expect(mockOrders.openScale).toHaveBeenCalledWith(
      expect.objectContaining({ totalSize: '2', numGrids: 3 })
    );
  });
  it('clamps TWAP, enforces the suborder floor, disables long presets and hides liquidation', async () => {
    trading('twap');
    await render();
    expect(fields().map((el) => el.value)).toEqual(['', '0', '5']);
    setField(0, '1');
    expect(panel().textContent).toContain('minimum TWAP suborder');
    expect(panel().textContent).not.toContain('Liq. Price');
    expect(button('1h', panel()).getAttribute('aria-disabled')).toBe('true');
    setField(1, '25');
    expect(
      fields()
        .slice(1)
        .map((el) => el.value)
    ).toEqual(['24', '0']);
    setField(1, '0');
    setField(2, '5');
    setField(0, '2');
    click('Buy / Long');
    expect(dialog().textContent).toContain('5 mins');
    await press('Confirm');
    expect(mockOrders.openTwap).toHaveBeenCalledWith(
      expect.objectContaining({ sz: '2', durationMins: 5 })
    );
  });
});

describe('Terminal SDK submission with an in-memory exchange', () => {
  const actual = jest.requireActual<
    typeof import('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading')
  >('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading');
  let orders: ReturnType<typeof actual.useTerminalPerpsOrders>;
  function Fixture() {
    orders = actual.useTerminalPerpsOrders();
    return null;
  }
  const resting = {
    status: 'ok',
    response: { type: 'order', data: { statuses: [{ resting: { oid: 5 } }] } },
  };
  const filled = {
    status: 'ok',
    response: {
      type: 'order',
      data: { statuses: [{ filled: { totalSz: '1', avgPx: '100' } }] },
    },
  };
  const twap = {
    status: 'ok',
    response: { data: { status: { running: { twapId: 5 } } } },
  };
  const order = { coin: 'BTC', isBuy: true, size: '1', reduceOnly: false };
  beforeEach(async () => {
    trading();
    store.setState({ soundEnabled: false });
    await act(async () => root.render(<Fixture />));
  });
  it('requires the matching result for every order type', () => {
    for (const type of [
      'conditionalMarket',
      'conditionalLimit',
      'scale',
    ] as const) {
      expect(() => actual.verifyEntryResult(type, filled)).toThrow();
      expect(() => actual.verifyEntryResult(type, resting)).not.toThrow();
    }
    expect(() => actual.verifyEntryResult('market', resting)).toThrow();
    expect(() => actual.verifyEntryResult('market', filled)).not.toThrow();
    expect(() => actual.verifyEntryResult('limit', filled)).not.toThrow();
    expect(() => actual.verifyEntryResult('limit', resting)).not.toThrow();
    expect(() => actual.verifyEntryResult('twap', resting)).toThrow();
    expect(() => actual.verifyEntryResult('twap', twap)).not.toThrow();
    expect(() => actual.verifyEntryResult('limit', { status: 'ok' })).toThrow();
    expect(() =>
      actual.verifyEntryResult('market', {
        status: 'ok',
        response: { type: 'order', data: { statuses: [{ filled: {} }] } },
      })
    ).toThrow();
    expect(() =>
      actual.verifyEntryResult(
        'scale',
        {
          status: 'ok',
          response: {
            type: 'order',
            data: { statuses: [{ resting: { oid: 1 } }, {}] },
          },
        },
        2
      )
    ).toThrow();
  });
  it('reads the market mid at dispatch, rejects unsafe 0%/100% slippage, normalizes TP/SL and refreshes the correct DEX', async () => {
    mockExchange.marketOrderOpen.mockResolvedValue(filled);
    for (const marketSlippage of [0.005, 0.99]) {
      store.setState({ marketSlippage });
      await orders.openMarket({
        ...order,
        midPx: '90',
        tpTriggerPx: '.15',
        slTriggerPx: '.05',
      });
      expect(mockExchange.marketOrderOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({
          midPx: '100',
          slippage: marketSlippage,
          tpTriggerPx: '0.15',
          slTriggerPx: '0.05',
        })
      );
    }
    expect(mockInfo.getClearingHouseState).toHaveBeenCalledWith(
      account.address,
      undefined
    );
    for (const bad of [0, 1, 1.01]) {
      store.setState({ marketSlippage: bad });
      await expect(
        orders.openMarket({ ...order, midPx: '90' })
      ).rejects.toThrow('Invalid slippage');
    }
    store.setState({ marketSlippage: 0.05, hasPermission: false });
    await expect(
      orders.reversePosition(
        store.getState().clearinghouseState!.assetPositions[0].position
      )
    ).rejects.toThrow(/not available/i);
  });
  it('skips market slippage on limit and conditional orders, and uses limit and scale maxima', async () => {
    store.setState({ marketSlippage: NaN });
    mockExchange.limitOrderOpen.mockResolvedValue(resting);
    mockExchange.placeTPSlLimitOrder.mockResolvedValue(resting);
    mockExchange.placeTPSlMarketOrder.mockResolvedValue(resting);
    mockExchange.multiOrder.mockResolvedValue({
      status: 'ok',
      response: {
        type: 'order',
        data: {
          statuses: [
            { resting: { oid: 1 } },
            { resting: { oid: 2 } },
            { resting: { oid: 3 } },
          ],
        },
      },
    });
    await orders.openLimit({
      ...order,
      size: '9.9',
      limitPx: '100',
      tpTriggerPx: '110',
      tif: 'Gtc',
    });
    expect(mockExchange.limitOrderOpen.mock.calls[0][0]).not.toHaveProperty(
      'slippage'
    );
    await expect(
      orders.openLimit({ ...order, size: '10', limitPx: '100', tif: 'Gtc' })
    ).rejects.toThrow('maximum size');
    await orders.openTpSlLimit({
      ...order,
      size: '10',
      triggerPx: '105',
      limitPx: '100',
      tpsl: 'sl',
    });
    await orders.openTpSlMarket({ ...order, triggerPx: '105', tpsl: 'sl' });
    expect(
      mockExchange.placeTPSlMarketOrder.mock.calls[0][0]
    ).not.toHaveProperty('slippage');
    await orders.openScale({
      coin: 'BTC',
      isBuy: true,
      szDecimals: 3,
      totalSize: '6',
      startPrice: '100',
      endPrice: '120',
      numGrids: 3,
    });
    expect(mockExchange.multiOrder).toHaveBeenCalledTimes(1);
    await expect(
      orders.openLimit({
        ...order,
        size: '2.1',
        isBuy: false,
        reduceOnly: true,
        limitPx: '100',
        tif: 'Gtc',
      })
    ).rejects.toThrow('Reduce only');
  });
  it('checks builder approval on TWAP and leverage without adding a TWAP builder', async () => {
    store.setState({ needApproveBuilderFee: true });
    mockExchange.placeTwapOrder.mockResolvedValue(twap);
    mockExchange.updateLeverage.mockResolvedValue({ status: 'ok' });
    await orders.openTwap({
      coin: 'BTC',
      isBuy: true,
      sz: '2',
      reduceOnly: false,
      durationMins: 5,
      randomizeDelay: false,
    });
    await orders.updateMarginModeLeverage({
      coin: 'BTC',
      isCross: false,
      leverage: 6,
    });
    expect(mockEnsure).toHaveBeenCalledTimes(2);
    expect(mockExchange.placeTwapOrder.mock.calls[0][0]).not.toHaveProperty(
      'builder'
    );
  });
  it('blocks lost permissions, restores builder approval on rejection and stops after a market switch', async () => {
    const limit = { ...order, limitPx: '100', tif: 'Gtc' as const };
    store.setState({ hasPermission: false });
    await expect(orders.openLimit(limit)).rejects.toThrow('region');
    store.setState({ hasPermission: true });
    mockExchange.limitOrderOpen.mockRejectedValueOnce(
      new Error('Builder fee has not been approved')
    );
    await expect(orders.openLimit(limit)).rejects.toThrow('Builder fee');
    expect(store.getState().needApproveBuilderFee).toBe(true);
    mockEnsure.mockImplementationOnce(async () => {
      store.getState().selectCoin('ETH');
    });
    await expect(orders.openLimit(limit)).rejects.toThrow('session changed');
    expect(mockExchange.limitOrderOpen).toHaveBeenCalledTimes(1);
  });
});
it('blocks BBO with TP/SL, IOC and ALO and rechecks the ALO spread before sending', async () => {
  trading();
  await render();
  stream('100');
  const checkbox = panel().querySelector<HTMLInputElement>(
    'input[type=checkbox]'
  )!;
  act(() => checkbox.click());
  expect(button('BBO', panel()).disabled).toBe(true);
  act(() => checkbox.click());
  await press('GTC', panel());
  await press('IOC', document.body);
  expect(button('BBO', panel()).disabled).toBe(true);
  await press('IOC', panel());
  await press('ALO', document.body);
  expect(button('BBO', panel()).disabled).toBe(true);
  setField(0, '102');
  setField(1, '1');
  click('Buy / Long');
  expect(dialog()).toBeUndefined();
  expect(container.textContent).toContain('lower than best ask');
  setField(0, '100');
  click('Buy / Long');
  expect(dialog()).toBeDefined();
  stream('98');
  await press('Confirm');
  expect(mockOrders.openLimit).not.toHaveBeenCalled();
});
it('keeps the size input source across unit switches and accepts the full slippage range only in market', async () => {
  trading('market');
  await render();
  setField(0, '1234.5');
  expect(fields()[0].value).toBe('1,234.5');
  await press('BTC', panel());
  expect(store.getState()).toMatchObject({
    quoteUnit: 'usd',
    sizeDisplayUnit: 'usd',
    positionSize: { inputSource: 'amount', amount: '1234.5' },
  });
  expect(mockWallet.setPerpsQuoteUnit).toHaveBeenCalledWith('usd');
  click('Max 5.00%');
  setField(1, '100');
  expect(button('Confirm').disabled).toBe(true);
  setField(1, '0');
  expect(button('Confirm').disabled).toBe(true);
  setField(1, '99');
  await press('Confirm');
  expect(mockWallet.setMarketSlippage).toHaveBeenCalledWith(0.99);
  click('Max 99.00%');
  setField(1, '0.5');
  await press('Confirm');
  expect(mockWallet.setMarketSlippage).toHaveBeenCalledWith(0.005);
  await press('Limit', panel());
  expect(panel().textContent).not.toContain('Slippage');
});

it('fails closed on permission errors and discards late results across account switches', async () => {
  const getPerpPermission = jest.fn();
  const current = store.getState();
  const wallet = ({ openapi: { getPerpPermission } } as unknown) as Parameters<
    typeof current.switchAccount
  >[0];
  current.setQuoteUnit((mockWallet as unknown) as typeof wallet, 'usd');
  current.switchAccount(wallet, account);
  expect(store.getState()).toMatchObject({
    hasPermission: false,
    sizeDisplayUnit: 'usd',
    quoteUnit: 'usd',
  });
  getPerpPermission.mockResolvedValueOnce({ has_permission: true });
  await current.fetchUserData();
  expect(getPerpPermission).toHaveBeenCalledWith({ id: account.address });
  expect(store.getState().hasPermission).toBe(true);
  getPerpPermission.mockRejectedValueOnce(new Error('Permission unavailable'));
  await current.fetchUserData();
  expect(store.getState().hasPermission).toBe(false);
  let respond!: (value: { has_permission: boolean }) => void;
  getPerpPermission.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        respond = resolve;
      })
  );
  const pending = current.fetchUserData();
  current.switchAccount(wallet, {
    ...account,
    address: '0x' + 'ef'.repeat(20),
  });
  respond({ has_permission: true });
  await pending;
  expect(store.getState().hasPermission).toBe(false);
});
it('expires confirmation on a coin change and rejects stale header consent', async () => {
  trading();
  await render();
  setField(1, '1');
  click('Buy / Long');
  expect(dialog()).toBeDefined();
  mockHeader.currentAccount = { ...account, address: '0x' + 'ee'.repeat(20) };
  await press('Confirm');
  expect(mockOrders.openLimit).not.toHaveBeenCalled();
  expect(dialog()).toBeUndefined();
  await render();
  click('Buy / Long');
  expect(dialog()).toBeDefined();
  act(() => store.getState().selectCoin('ETH'));
  expect(dialog()).toBeUndefined();
  expect(mockOrders.openLimit).not.toHaveBeenCalled();
});
it('limits deposit gating to the selected scale direction', async () => {
  trading('scale');
  const data = store.getState().wsActiveAssetData!;
  store.setState({
    spotState: formatSpotState(),
    wsActiveAssetData: { ...data, availableToTrade: ['0', '100'] },
  });
  await render();
  expect(panel().textContent).toContain('Add funds to get started');
  act(() =>
    panel().querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click()
  );
  expect(panel().textContent).toContain('Place Order');
});
it('uses the latest slider maxima per direction without rewriting a confirmed quantity', async () => {
  trading('market');
  store.setState({
    percentage: 50,
    positionSize: { amount: '2', notionalValue: '200', inputSource: 'slider' },
  });
  await render();
  expect(fields()[0].value).toBe('50%');
  expect(panel().textContent).toContain('Buy2.000 BTC');
  expect(panel().textContent).toContain('Sell1.000 BTC');
  click('Sell / Short');
  const data = store.getState().wsActiveAssetData!;
  act(() =>
    store.setState({ wsActiveAssetData: { ...data, maxTradeSzs: ['8', '6'] } })
  );
  expect(panel().textContent).toContain('Sell3.000 BTC');
  await press('Confirm');
  expect(mockOrders.openMarket).toHaveBeenCalledWith(
    expect.objectContaining({ size: '1.000' })
  );
});

it('shows only collateral stablecoins in Assets tab and matches Desktop tab badge rules', async () => {
  trading();
  store.setState({
    userAbstraction: 'unifiedAccount' as ReturnType<
      typeof store.getState
    >['userAbstraction'],
    clearinghouseState: {
      ...store.getState().clearinghouseState!,
      assetPositions: [],
    },
    openOrders: [
      {
        coin: '@166',
        oid: 1,
        side: 'B',
        sz: '10',
        limitPx: '1',
        orderType: 'Limit',
        isTrigger: false,
        triggerPx: '0',
        reduceOnly: false,
        timestamp: 1,
      },
    ] as ReturnType<typeof store.getState>['openOrders'],
    spotState: formatSpotState({
      balances: [
        { coin: 'USDC', token: 0, total: '12.5', hold: '0', entryNtl: '0' },
        { coin: 'USDT0', token: 268, total: '30', hold: '5', entryNtl: '0' },
        { coin: 'HYPE', token: 150, total: '99', hold: '0', entryNtl: '0' },
      ],
    }),
    selectedTokenDetail: {
      name: 'BTC',
      description: 'Bitcoin perp description',
    } as ReturnType<typeof store.getState>['selectedTokenDetail'],
  });
  await render();
  const history = container.querySelector<HTMLElement>(
    'section[aria-label="Account history"]'
  )!;
  expect(history.textContent).not.toContain('(0)');
  expect(history.textContent).not.toContain('(1)');
  expect(history.textContent).toContain('About');
  await press('Assets', history);
  const rows = Array.from(history.querySelectorAll('tbody tr')).map(
    (r) => r.textContent || ''
  );
  expect(rows).toHaveLength(4);
  expect(rows[0]).toContain('USDT');
  expect(rows[0]).toContain('30.00 USDT');
  expect(rows[1]).toContain('USDC');
  expect(rows.join(' ')).toContain('USDH');
  expect(rows.join(' ')).toContain('USDE');
  expect(rows.join(' ')).not.toContain('HYPE');
  act(() =>
    store.setState({
      userAbstraction: 'default' as ReturnType<
        typeof store.getState
      >['userAbstraction'],
    })
  );
  const manualRows = Array.from(history.querySelectorAll('tbody tr')).map(
    (r) => r.textContent || ''
  );
  expect(manualRows).toHaveLength(2);
  expect(manualRows.join(' ')).toContain('USDC(Spot)');
  expect(manualRows.join(' ')).toContain('USDC(Perps)');
  expect(manualRows.join(' ')).not.toContain('USDT');
});

it('formats plain PortMessage RPC error objects cleanly instead of [object Object]', async () => {
  expect(
    getErrorMessage({
      message: 'Another signing request is already active',
      stack: 'Error: Another signing request is already active',
    })
  ).toBe('Another signing request is already active');
  expect(
    isBuilderFeeNotApprovedError({
      message: 'Builder fee has not been approved',
    })
  ).toBe(true);
  mockOrders.updateMarginModeLeverage.mockRejectedValueOnce({
    message: 'Another signing request is already active',
    stack: 'Error: Another signing request is already active',
  });
  trading();
  await render();
  click('10x');
  expect(dialog()).toBeDefined();
  await press('Confirm', dialog());
  expect(dialog()?.textContent).toContain(
    'Another signing request is already active'
  );
  expect(dialog()?.textContent).not.toContain('[object Object]');
});

describe('Batch 1 parity regressions', () => {
  const actual = jest.requireActual<
    typeof import('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading')
  >('@/ui/terminal/pages/Perps/hooks/useTerminalPerpsTrading');
  let orders: ReturnType<typeof actual.useTerminalPerpsOrders>;
  function Fixture() {
    orders = actual.useTerminalPerpsOrders();
    return null;
  }

  it('P0: rejects closeAllPositions when positions drift during approval', async () => {
    trading();
    await act(async () => root.render(<Fixture />));
    const initial = store.getState().clearinghouseState!;
    const snap = actual.snapshotPositions(
      initial.assetPositions.map((a) => a.position)
    );
    mockEnsure.mockImplementationOnce(async () => {
      store.setState({
        clearinghouseState: {
          ...initial,
          assetPositions: [
            ...initial.assetPositions,
            {
              type: 'oneWay',
              position: {
                ...initial.assetPositions[0].position,
                coin: 'ETH',
                szi: '1',
              },
            },
          ],
        },
      });
    });
    await expect(orders.closeAllPositions(snap)).rejects.toThrow(
      /Positions changed/i
    );
    expect(mockExchange.closeAllPositions).not.toHaveBeenCalled();
  });

  it('allows reduce-only limit close in restricted regions and uses 8% SDK default slippage for reverse IOC', async () => {
    trading();
    await act(async () => root.render(<Fixture />));
    mockExchange.limitOrderOpen.mockResolvedValueOnce({
      status: 'ok',
      response: {
        type: 'order',
        data: { statuses: [{ resting: { oid: 9 } }] },
      },
    });
    store.setState({ hasPermission: false });
    await orders.openLimit({
      coin: 'BTC',
      isBuy: false,
      size: '1',
      limitPx: '105',
      reduceOnly: true,
      tif: 'Gtc',
    });
    expect(mockExchange.limitOrderOpen).toHaveBeenCalledWith(
      expect.objectContaining({ coin: 'BTC', reduceOnly: true })
    );

    store.setState({
      hasPermission: true,
      wsActiveAssetCtx: {
        coin: 'BTC',
        ctx: { markPx: '102', midPx: '100' },
      } as NonNullable<ReturnType<typeof store.getState>['wsActiveAssetCtx']>,
    });
    mockExchange.marketOrderClose.mockResolvedValueOnce({
      status: 'ok',
      response: {
        type: 'order',
        data: { statuses: [{ filled: { totalSz: '4', avgPx: '102' } }] },
      },
    });
    const pos = store.getState().clearinghouseState!.assetPositions[0].position;
    await orders.reversePosition(pos);
    expect(mockExchange.marketOrderClose).toHaveBeenCalledWith(
      expect.objectContaining({
        coin: 'BTC',
        size: '4',
        midPx: '102',
        isBuy: false,
        reduceOnly: false,
      })
    );
    expect(mockExchange.marketOrderClose.mock.calls[0][0]).not.toHaveProperty(
      'slippage'
    );
  });

  it('enforces EditMargin 10% + $0.10 floor and preserves multi-status OrderHistory & net TradeHistory PnL', async () => {
    const { minimumMargin } = jest.requireActual<
      typeof import('@/ui/terminal/pages/Perps/components/modals/EditMarginModal')
    >('@/ui/terminal/pages/Perps/components/modals/EditMarginModal');
    expect(
      minimumMargin(new BigNumber('1000'), 20, new BigNumber('150')).toFixed(2)
    ).toBe('100.10');

    trading();
    store.setState({
      userFills: [
        {
          coin: '@150',
          px: '10',
          sz: '2',
          side: 'A',
          time: 1000,
          startPosition: '2',
          dir: 'Close Long',
          closedPnl: '10',
          hash: '0x1',
          oid: 1,
          crossed: true,
          fee: '0.35',
          tid: 99,
          feeToken: 'USDC',
        },
      ],
      historicalOrders: [
        {
          status: 'open',
          statusTimestamp: 1000,
          order: {
            coin: 'BTC',
            side: 'B',
            limitPx: '100',
            sz: '1',
            origSz: '1',
            oid: 77,
            timestamp: 1000,
            orderType: 'Limit',
            isTrigger: false,
            triggerPx: '0',
            triggerCondition: 'N/A',
            reduceOnly: false,
            tif: 'Gtc',
            children: [],
            isPositionTpsl: false,
            cloid: null,
          },
        },
        {
          status: 'filled',
          statusTimestamp: 2000,
          order: {
            coin: 'BTC',
            side: 'B',
            limitPx: '100',
            sz: '0',
            origSz: '1',
            oid: 77,
            timestamp: 1000,
            orderType: 'Limit',
            isTrigger: false,
            triggerPx: '0',
            triggerCondition: 'N/A',
            reduceOnly: false,
            tif: 'Gtc',
            children: [],
            isPositionTpsl: false,
            cloid: null,
          },
        },
      ],
    });
    await render();
    const history = container.querySelector<HTMLElement>(
      'section[aria-label="Account history"]'
    )!;
    await press('Trade History', history);
    expect(history.textContent).toContain('+$9.65');
    await press('Order History', history);
    const orderRows = history.querySelectorAll('tbody tr');
    expect(orderRows).toHaveLength(2);
  });

  it('normalizes ledger updates and prevents WS-before-HTTP stale pending entries', () => {
    const normalized = normalizeLedgerUpdates(
      [
        ({
          time: 2000,
          hash: '0x1',
          delta: {
            type: 'send',
            user: account.address,
            destination: account.address,
            usdcValue: '50',
            destinationDex: '',
          },
        } as unknown) as Parameters<typeof normalizeLedgerUpdates>[0][number],
        ({
          time: 3000,
          hash: '0x2',
          delta: {
            type: 'internalTransfer',
            usdc: '100',
            fee: '1',
          },
        } as unknown) as Parameters<typeof normalizeLedgerUpdates>[0][number],
      ],
      account.address
    );
    expect(normalized).toEqual([
      expect.objectContaining({
        type: 'transfer',
        usdValue: '50',
        destinationDex: '',
      }),
      expect.objectContaining({ type: 'receive', usdValue: '99' }),
    ]);
    store.setState({ userAccountHistory: normalized, localLoadingHistory: [] });
    store.getState().addLocalLoadingHistory([
      {
        type: 'receive',
        status: 'pending',
        time: 2500,
        usdValue: '99',
        hash: '0x2',
      },
    ]);
    expect(store.getState().localLoadingHistory).toHaveLength(0);
  });
});

describe('Batch 3 workspace chrome parity regressions', () => {
  it('computes Unified Account Ratio per collateral token (80% not 4%) and PM spot valuations', () => {
    const chUsdc = {
      time: 1,
      withdrawable: '10',
      crossMaintenanceMarginUsed: '40',
      marginSummary: {
        accountValue: '50',
        totalMarginUsed: '40',
        totalNtlPos: '400',
        totalRawUsd: '50',
      },
      crossMarginSummary: {
        accountValue: '50',
        totalMarginUsed: '40',
        totalNtlPos: '400',
        totalRawUsd: '50',
      },
      assetPositions: [],
    };
    const chUsdt = {
      ...chUsdc,
      crossMaintenanceMarginUsed: '0',
    };
    const ratio = computeUnifiedAccountRatio({
      clearinghouseStateByDex: { '': chUsdc, xyz: chUsdt },
      clearinghouseState: chUsdc,
      marketDataMap: {
        BTC: { ...market, name: 'BTC', dexId: '', quoteAsset: 'USDC' },
        'xyz:SOL': {
          ...market,
          name: 'xyz:SOL',
          dexId: 'xyz',
          quoteAsset: 'USDT',
        },
      },
      spotBalancesMap: {
        USDC: { total: '50', available: '50' },
        USDT0: { total: '950', available: '950' },
      },
    });
    expect(ratio).toBeCloseTo(0.8, 6);
    expect(computeCrossMarginRatio(chUsdc)).toBeCloseTo(0.8, 6);

    const spotMeta = ({
      tokens: [
        { name: 'USDC', index: 0 },
        { name: 'HYPE', index: 150 },
      ],
      universe: [{ name: '@150', index: 150, tokens: [150, 0] }],
    } as unknown) as Parameters<typeof computeSpotPortfolioValue>[2];
    const spotAssetCtxs = ({
      '@150': { markPx: '20' },
    } as unknown) as Parameters<typeof computeSpotPortfolioValue>[1];
    const balances = [
      {
        coin: 'USDC',
        token: 0,
        total: '100',
        hold: '0',
        entryNtl: '0',
        available: '100',
      },
      {
        coin: 'HYPE',
        token: 150,
        total: '10',
        hold: '0',
        entryNtl: '0',
        available: '10',
        ltv: '0.5',
      },
    ] as Parameters<typeof computeSpotPortfolioValue>[0];

    expect(computeSpotPortfolioValue(balances, spotAssetCtxs, spotMeta)).toBe(
      300
    );
    expect(
      computeTotalCollateralBalance(balances, spotAssetCtxs, spotMeta)
    ).toBe(100);
    expect(
      computeLtvAdjustedPortfolioValue(balances, spotAssetCtxs, spotMeta)
    ).toBe(200);
    expect(
      computeBorrowCapUsed({ tokenToPortfolioBorrowRatio: [[0, '0.42']] })
    ).toBe(0.42);
  });

  it('filters candles by both symbol and interval to prevent cross-interval bleed', () => {
    expect(
      isCandleForChannel(
        { s: 'BTC', i: '15m' },
        { symbol: 'BTC', subscribeInterval: '15m' }
      )
    ).toBe(true);
    expect(
      isCandleForChannel(
        { s: 'BTC', i: '15m' },
        { symbol: 'BTC', subscribeInterval: '1h' }
      )
    ).toBe(false);
    expect(
      isCandleForChannel(
        { s: 'ETH', i: '15m' },
        { symbol: 'BTC', subscribeInterval: '15m' }
      )
    ).toBe(false);
  });

  it('builds TradingView order lines with strict tpslType, trigger-only size fallback and BigNumber PnL', () => {
    const pos = {
      coin: 'BTC',
      szi: '2',
      entryPx: '100',
      liquidationPx: '80.1234',
      leverage: { type: 'cross' as const, value: 10 },
      marginUsed: '20',
      maxLeverage: 10,
      positionValue: '200',
      returnOnEquity: '0',
      unrealizedPnl: '0',
      cumFunding: { sinceOpen: '0', sinceChange: '0', allTime: '0' },
    };
    const info = buildChartLineTagInfo({
      symbol: 'BTC',
      market: { ...market, pxDecimals: 2, markPx: '105' },
      position: pos,
      unit: 'base',
      pxDecimals: 2,
      orders: [
        {
          coin: 'BTC',
          oid: 1,
          side: 'A',
          orderType: 'Take Profit Market',
          isTrigger: true,
          isPositionTpsl: true,
          triggerPx: '120',
          limitPx: '0',
          sz: '0',
          origSz: '0',
          reduceOnly: true,
          timestamp: 1,
          triggerCondition: 'Above',
          tif: null,
          children: [],
          cloid: null,
        },
        {
          coin: 'BTC',
          oid: 2,
          side: 'B',
          orderType: 'Limit',
          isTrigger: false,
          isPositionTpsl: false,
          triggerPx: '0',
          limitPx: '95',
          sz: '0',
          origSz: '0',
          reduceOnly: false,
          timestamp: 2,
          triggerCondition: 'N/A',
          tif: 'Gtc',
          children: [],
          cloid: null,
        },
      ],
    });
    expect(info.liquidationPrice).toBe(80.12);
    expect(info.currentOrders[0]).toMatchObject({
      tpslType: 'tp',
      price: 120,
      size: '2 BTC',
      expectedPnl: '40',
      expectedPnlText: '+$40.00',
    });
    expect(info.currentOrders[1]).toMatchObject({
      tpslType: undefined,
      price: 95,
      size: '',
    });
  });

  it('filters delisted TopBar favorites, shows separate Pending button and full BASE-QUOTE StatusBar pairs', async () => {
    seed();
    store.setState({
      favoritedCoins: ['DELISTED', 'BTC'],
      localLoadingHistory: [
        {
          type: 'deposit',
          status: 'pending',
          time: 10,
          usdValue: '50',
          hash: '0x1',
        },
      ],
      marketData: [
        { ...market, name: 'BTC', markPx: '100', prevDayPx: '95' },
        { ...market, name: 'DEAD', markPx: '0', prevDayPx: '0' },
      ],
      marketDataMap: {
        BTC: { ...market, name: 'BTC', markPx: '100', prevDayPx: '95' },
        DEAD: { ...market, name: 'DEAD', markPx: '0', prevDayPx: '0' },
      },
    });
    await render();
    const toolbar = container.querySelector(
      'section[aria-label="Perps toolbar"]'
    )!;
    expect(toolbar.textContent).toContain('BTC-USDC');
    expect(toolbar.textContent).not.toContain('DELISTED');
    expect(toolbar.textContent).toContain('Pending');

    const status = container.querySelector(
      'section[aria-label="Market status"]'
    )!;
    expect(status.textContent).toContain('BTC-USDC');
    expect(status.textContent).not.toContain('DEAD');

    // Empty table omits the column header row (matches Desktop CommonTable).
    const history = container.querySelector(
      'section[aria-label="Account history"]'
    )!;
    await press('Open Orders', history);
    expect(history.querySelector('thead')).toBeNull();
    expect(history.textContent).toContain('No open orders');
  });
});
