import fs from 'fs';
import path from 'path';
import { encodeFunctionData, erc20Abi } from 'viem';
import type { Hex } from 'viem';

import { createChain } from './chain';

// Shared state behind every mocked boundary. Test files point their
// jest.mock factories at `mockModules` below and reset this state in
// beforeEach; the page under test reads it through the mocked wallet.

export const USER = '0x000000000000000000000000000000000000dead';
export const ACCOUNT = {
  address: USER,
  type: 'HD Key Tree',
  brandName: 'HD Key Tree',
  alianName: 'Staking Test',
};

const FIXTURES = path.join(__dirname, '..', 'fixtures');
export const fixture = <T = any>(name: string): T =>
  JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8'));

export interface TokenBalance {
  id: string;
  chain: string;
  symbol: string;
  decimals: number;
  price: number;
  amount: string;
  rawAmount: string;
  logo_url?: string;
}

const lower = (value: string) => value.toLowerCase();

const createState = () => ({
  chain: createChain(),
  pools: {} as Record<string, any>,
  curves: {} as Record<string, any>,
  filters: fixture('filter_list') as any,
  poolList: fixture('pool_list') as any,
  tokens: {} as Record<string, TokenBalance>,
  allowances: {} as Record<string, string>,
  hashCounter: 0,
});

export const env = createState();

export const nextHash = () => {
  env.hashCounter += 1;
  return `0x${env.hashCounter.toString(16).padStart(64, '0')}` as Hex;
};

export const setPool = (payload: { pool: any }) => {
  env.pools[payload.pool.id] = payload;
};

export const setCurve = (poolId: string, metric: string, payload: any) => {
  env.curves[`${poolId}:${metric}`] = payload;
};

export const setToken = (token: TokenBalance) => {
  env.tokens[`${token.chain}:${lower(token.id)}`] = token;
};

export const setAllowance = (token: string, spender: string, raw: string) => {
  env.allowances[`${lower(token)}:${lower(spender)}`] = raw;
};

const clone = <T>(value: T): T =>
  value === undefined ? value : JSON.parse(JSON.stringify(value));

const filterPoolList = (params: any = {}) => {
  const source = env.poolList;
  const q = params.q ? String(params.q).toLowerCase() : '';
  const pools = (source.pools as any[]).filter(
    (pool) =>
      (!params.chain_id || pool.chain_id === params.chain_id) &&
      (!params.protocol_id || pool.protocol.id === params.protocol_id) &&
      (!params.holding_only || pool.is_holding) &&
      (!q || `${pool.name} ${pool.display_name}`.toLowerCase().includes(q))
  );
  const start = params.start || 0;
  const limit = params.limit || 20;
  return {
    pools: clone(pools.slice(start, start + limit)),
    page: { start, limit, total: pools.length },
  };
};

const tokenItem = (token: TokenBalance) => ({
  id: token.id,
  chain: token.chain,
  name: token.symbol,
  symbol: token.symbol,
  display_symbol: null,
  optimized_symbol: token.symbol,
  decimals: token.decimals,
  logo_url: token.logo_url || '',
  price: token.price,
  amount: Number(token.amount),
  raw_amount: token.rawAmount,
  raw_amount_hex_str: `0x${BigInt(token.rawAmount).toString(16)}`,
  is_core: true,
  is_verified: true,
  is_wallet: true,
  time_at: 0,
});

export const signer = {
  openUI: jest.fn(),
  resetGasStore: jest.fn(),
  close: jest.fn(),
};

const walletMethods: any = {
  openapi: {
    getStakingPool: jest.fn(),
    getStakingPoolCurve: jest.fn(),
    getStakingFilterList: jest.fn(),
    getStakingPoolList: jest.fn(),
    getToken: jest.fn(),
  },
  requestETHRpc: jest.fn(),
  getERC20Allowance: jest.fn(),
  approveToken: jest.fn(),
  sendRequest: jest.fn(),
  // Background-synced stores hydrate from this when the page modules load.
  getStorageSnapshot: jest.fn(async () => ({
    origin: 'test',
    revision: 0,
    state: {},
  })),
  setStorageItem: jest.fn(async () => undefined),
  // The list page header mounts the account switcher, which loads these.
  getHighlightedAddresses: jest.fn(async () => []),
  getAllVisibleAccounts: jest.fn(async () => []),
  getAllAlianNameByMap: jest.fn(async () => ({})),
};

// Shell components around the pages (header, account switcher, background
// synced stores) call more wallet methods than the staking page does. Any
// method not listed above resolves to undefined.
const fallbackMethods = new Map<string, jest.Mock>();

export const wallet: any = new Proxy(walletMethods, {
  get(target, prop) {
    if (prop in target || typeof prop === 'symbol' || prop === 'then') {
      return target[prop as any];
    }
    if (!fallbackMethods.has(prop)) {
      fallbackMethods.set(
        prop,
        jest.fn(async () => undefined)
      );
    }
    return fallbackMethods.get(prop);
  },
});

export const resetEnv = () => {
  Object.assign(env, createState());
  fallbackMethods.clear();
  window.localStorage.clear();

  wallet.openapi.getStakingPool
    .mockReset()
    .mockImplementation(async ({ pool_id }: { pool_id: string }) => {
      const payload = env.pools[pool_id];
      if (!payload) {
        throw new Error(`pool ${pool_id} not mocked`);
      }
      return clone(payload);
    });
  wallet.openapi.getStakingPoolCurve
    .mockReset()
    .mockImplementation(
      async ({ pool_id, metric }: { pool_id: string; metric: string }) =>
        clone(env.curves[`${pool_id}:${metric}`] || [])
    );
  wallet.openapi.getStakingFilterList
    .mockReset()
    .mockImplementation(async () => clone(env.filters));
  wallet.openapi.getStakingPoolList
    .mockReset()
    .mockImplementation(async (params: any) => filterPoolList(params));
  wallet.openapi.getToken
    .mockReset()
    .mockImplementation(async (_user: string, chain: string, id: string) => {
      const token = env.tokens[`${chain}:${lower(id)}`];
      if (!token) {
        throw new Error(`token ${chain}:${id} not mocked`);
      }
      return tokenItem(token);
    });
  wallet.requestETHRpc
    .mockReset()
    .mockImplementation((request: any) => env.chain.request(request));
  wallet.getERC20Allowance
    .mockReset()
    .mockImplementation(
      async (_chain: string, token: string, spender: string) =>
        env.allowances[`${lower(token)}:${lower(spender)}`] || '0'
    );
  wallet.approveToken
    .mockReset()
    .mockImplementation(
      async (
        _chain: string,
        token: string,
        spender: string,
        rawAmount: string | number
      ) => ({
        params: [
          {
            from: USER,
            to: token,
            data: encodeFunctionData({
              abi: erc20Abi,
              functionName: 'approve',
              args: [spender as Hex, BigInt(rawAmount)],
            }),
            value: '0x0',
            chainId: 1,
          },
        ],
      })
    );
  wallet.sendRequest.mockReset().mockImplementation(async () => nextHash());
  wallet.getHighlightedAddresses.mockReset().mockResolvedValue([]);
  wallet.getAllVisibleAccounts.mockReset().mockResolvedValue([]);
  wallet.getAllAlianNameByMap.mockReset().mockResolvedValue({});
  wallet.getStorageSnapshot
    .mockReset()
    .mockResolvedValue({ origin: 'test', revision: 0, state: {} });
  wallet.setStorageItem.mockReset().mockResolvedValue(undefined);

  signer.openUI
    .mockReset()
    .mockImplementation(async ({ txs }: { txs: unknown[] }) =>
      txs.map(() => nextHash())
    );
  signer.resetGasStore.mockReset();
  signer.close.mockReset();
};

/**
 * Pending actions the Detail page persisted for this account and pool, keyed
 * the way the page restores them after a reload.
 */
export const storedPendingActions = (poolId: string, chainId = 'eth') => {
  const raw = window.localStorage.getItem(
    ['rabby-staking-pending-actions', USER, chainId, poolId].join(':')
  );
  return raw ? (JSON.parse(raw) as any[]) : [];
};

/** The fields a submitted action records, as stored. */
export const pendingRecord = (stored: any) => ({
  hash: stored.hash,
  action: stored.action,
  status: stored.status,
  poolId: stored.poolId,
  poolType: stored.poolType,
  positionId: stored.positionId,
  claimPositionIds: stored.claimPositionIds,
  expectedBurnTokenId: stored.expectedBurnTokenId,
  univ3Range: stored.univ3Range,
});

/** The txs of each MiniSign request, in request order. */
export const signedTxBatches = () =>
  signer.openUI.mock.calls.map(([config]) => config.txs as any[]);

const translate = (key: string, options?: Record<string, unknown>) =>
  options && Object.keys(options).length
    ? `${key}${JSON.stringify(options)}`
    : key;

// Module factories for jest.mock. Each test file declares, before importing
// the page:
//   jest.mock('react-i18next', () => require('./harness/env').mockModules.i18next());
export const mockModules = {
  i18next: () => ({
    useTranslation: () => ({
      t: translate,
      i18n: { language: 'en', changeLanguage: jest.fn() },
    }),
    Trans: ({ i18nKey, children }: any) => i18nKey || children || null,
    initReactI18next: { type: '3rdParty', init: () => undefined },
    withTranslation: () => (component: unknown) => component,
    I18nextProvider: ({ children }: any) => children,
  }),
  rabbyI18n: () => ({
    __esModule: true,
    default: {
      t: translate,
      on: jest.fn(),
      changeLanguage: jest.fn(),
      language: 'en',
    },
    t: translate,
    I18N_NS: 'translations',
    fetchLocale: jest.fn(async () => ({})),
    addResourceBundle: jest.fn(async () => undefined),
    changeLanguage: jest.fn(),
  }),
  wallet: () => ({
    wallet,
    walletReady: Promise.resolve(),
    walletRequest: jest.fn(),
    onWalletReconnect: () => () => undefined,
    disposeWallet: jest.fn(),
  }),
  signer: () => ({
    ...jest.requireActual('@/ui/hooks/useSigner'),
    useMiniSigner: () => signer,
  }),
  // jsdom has no layout, so a real Virtuoso renders an arbitrary slice. Render
  // every row so list tests see the whole list, as a tall viewport would.
  virtuoso: () => {
    const React = jest.requireActual('react');
    return {
      ...jest.requireActual('react-virtuoso'),
      Virtuoso: ({ data = [], itemContent, computeItemKey, className }: any) =>
        React.createElement(
          'div',
          { className },
          data.map((item: unknown, index: number) =>
            React.createElement(
              React.Fragment,
              { key: computeItemKey ? computeItemKey(index, item) : index },
              itemContent(index, item)
            )
          )
        ),
    };
  },
};
