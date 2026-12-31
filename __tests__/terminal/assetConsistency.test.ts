const mockHistoryDb = {
  syncWithDelta: jest.fn(),
  queryRecent: jest.fn(),
  getRowsByIds: jest.fn(),
  getLatestItemTime: jest.fn(),
};
const mockTokenDb = {
  queryTokens: jest.fn(),
  replaceAddressTokens: jest.fn(),
  replaceChainTokens: jest.fn(),
};
const mockDefiDb = {
  queryProtocols: jest.fn(),
  replaceAddressProtocols: jest.fn(),
  upsertProtocol: jest.fn(),
  removeProtocol: jest.fn(),
};
const mockBalanceDb = {
  queryBalance: jest.fn(),
  putBalance: jest.fn(),
};
const mockSyncDb = {
  getUpdatedAt: jest.fn(),
  setUpdatedAt: jest.fn(),
  getSyncState: jest.fn(),
};

jest.mock('@/db/services/historyDbService', () => ({
  HISTORY_DELTA_CHANNEL_NAME: 'rabby-history-delta',
  HISTORY_DELTA_SENDER_ID: 'sender-self',
  MAX_INCREMENTAL_HISTORY_DELTA: 30,
  compareHistoryNewestFirst: (
    a: { time_at: number; idx?: number },
    b: { time_at: number; idx?: number }
  ) => b.time_at - a.time_at || (b.idx ?? 0) - (a.idx ?? 0),
  getHasNewTxStartTime: (latestTime: number) => Math.floor(latestTime),
  getHistoryRetentionStart: () => Math.floor(Date.now() / 1000) - 90 * 86400,
  historyDbService: mockHistoryDb,
}));

jest.mock('@/db/services/tokenDbService', () => ({
  tokenDbService: mockTokenDb,
}));

jest.mock('@/db/services/defiDbService', () => ({
  defiDbService: mockDefiDb,
}));

jest.mock('@/db/services/balanceDbService', () => ({
  balanceDbService: mockBalanceDb,
}));

jest.mock('@/db/services/syncDbService', () => ({
  syncDbService: mockSyncDb,
}));

jest.mock('@/utils/chain', () => ({
  ...jest.requireActual('@/utils/chain'),
  findChain: ({ serverId }: { serverId?: string }) => {
    if (serverId && ['eth', 'base', 'arb'].includes(serverId)) {
      return {
        serverId,
        id: 1,
        enum: serverId.toUpperCase(),
        isTestnet: false,
      };
    }
    if (serverId === 'sepolia') {
      return { serverId, id: 11155111, enum: 'SEPOLIA', isTestnet: true };
    }
    return undefined;
  },
  findChainByEnum: (e?: string) => (e ? { enum: e } : undefined),
}));

import { KEYRING_TYPE } from '@/constant';
import { EVENTS } from '@/constant/events';
import eventBus from '@/eventBus';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { AssetsConsistencyCoordinator } from '@/ui/terminal/assets-engine/coordinator';
import type { AssetsCoordinatorWallet } from '@/ui/terminal/assets-engine/coordinator';
import { runBalanceExecutor } from '@/ui/terminal/assets-engine/executors/balanceExecutor';
import { runProtocolIdsExecutor } from '@/ui/terminal/assets-engine/executors/protocolExecutor';
import {
  runTokenChainsExecutor,
  runTokenFullExecutor,
} from '@/ui/terminal/assets-engine/executors/tokenExecutor';
import { HistoryDeltaSource } from '@/ui/terminal/assets-engine/ingestion/historyDeltaSource';
import { extractAssetChanges } from '@/ui/terminal/assets-engine/router/extractAssetChanges';
import { AssetInvalidationQueue } from '@/ui/terminal/assets-engine/router/invalidationQueue';
import { clearUnsupportedProtocolCache } from '@/ui/terminal/assets-engine/router/protocolFilter';
import {
  assetStorageAdapter,
  buildStorageContext,
  resolveStorageCapabilities,
} from '@/ui/terminal/assets-engine/state/assetStorageAdapter';
import {
  AdaptivePollScheduler,
  MAX_POLL_INTERVAL_MS,
  MIN_POLL_INTERVAL_MS,
} from '@/ui/terminal/assets-engine/ingestion/adaptivePollScheduler';
import {
  getApproveSummary,
  getTxActionTitle,
  getTxDetailRoleLabelKey,
  getTxSubtitle,
  resolveTxActionKind,
} from '@/ui/terminal/pages/Assets/components/History/historyFormatters';
import {
  getSafeProtocolSiteUrl,
  matchGuardModeDapp,
  resolveCommonSupplyTitleKey,
  resolveProtocolPositionKind,
} from '@/ui/terminal/pages/Assets/components/Holdings/protocolFormatters';
import { HistoryWatcher } from '@/ui/terminal/assets-engine/ingestion/historyWatcher';
import { getExpandListSwitch } from '@/ui/utils/portfolio/expandList';
import { getExpandListSwitch as getDefiExpandListSwitch } from '@/ui/views/DesktopProfile/components/TokensTabPane/useExpandList';
import {
  buildProtocolHistoryMatchTarget,
  computeCoreDisplayTokensUsdTotal,
  computeCoreTokenUsdTotal,
  computeDisplayProtocolsNetWorth,
  computePositionClampedProtocolUsdTotal,
  matchesHistoryProtocol,
  matchesHistoryToken,
  sortDisplayTokensByCoreTier,
} from '@/ui/terminal/assets-engine/state/balanceDiagnostics';
import { useConsistencyStore } from '@/ui/terminal/assets-engine/state/consistencyStore';

const OWNER = '0xAbCd000000000000000000000000000000000001';
const OWNER_LOWER = OWNER.toLowerCase();
const OTHER = '0x9999000000000000000000000000000000000009';

const makeTxRow = (
  overrides: Partial<TxHistoryItemRow> & { id: string; chain?: string }
): TxHistoryItemRow => {
  const chain = overrides.chain || 'base';
  return ({
    _id: `${OWNER_LOWER}-${chain}-${overrides.id}`,
    _updated_at: Date.now(),
    owner_addr: OWNER_LOWER,
    id: overrides.id,
    chain,
    time_at: overrides.time_at ?? Math.floor(Date.now() / 1000),
    cate_id: overrides.cate_id !== undefined ? overrides.cate_id : 'receive',
    project_id: overrides.project_id ?? null,
    is_scam: overrides.is_scam ?? false,
    is_small_tx: overrides.is_small_tx ?? false,
    other_addr: overrides.other_addr ?? OTHER,
    sends: overrides.sends ?? [],
    receives: overrides.receives ?? [
      {
        amount: 10,
        token_id: 'usdc',
        price: 1,
        token: {
          id: 'usdc',
          chain,
          symbol: 'USDC',
          is_verified: true,
          is_core: true,
          is_suspicious: false,
        } as any,
      } as any,
    ],
    tx:
      overrides.tx === undefined
        ? ({
            from_addr: OTHER,
            to_addr: OWNER_LOWER,
            status: 1,
            name: 'transfer',
          } as any)
        : overrides.tx,
    token_approve: overrides.token_approve ?? null,
    approve_token: overrides.approve_token,
    cate_item: overrides.cate_item,
    project_item: overrides.project_item,
    cex_id: '',
  } as unknown) as TxHistoryItemRow;
};

const createMockWallet = (): AssetsCoordinatorWallet & {
  forceExpireInMemoryAddressBalance: jest.Mock;
  getInMemoryAddressBalance: jest.Mock;
  getAddressCacheBalance: jest.Mock;
  getInMemoryNetCurve: jest.Mock;
  hasAddress: jest.Mock;
  openapi: any;
} =>
  ({
    forceExpireInMemoryAddressBalance: jest.fn().mockResolvedValue(undefined),
    getInMemoryAddressBalance: jest.fn().mockResolvedValue({
      total_usd_value: 1000,
      evmUsdValue: 1000,
      appChainIds: [],
      appChainUsdValue: 0,
      chain_list: [],
    }),
    getAddressCacheBalance: jest.fn().mockResolvedValue(null),
    getInMemoryNetCurve: jest.fn().mockResolvedValue([]),
    hasAddress: jest.fn().mockResolvedValue(true),
    openapi: {
      getTotalBalance: jest.fn().mockResolvedValue({
        total_usd_value: 500,
        chain_list: [],
      }),
      getAppChainList: jest.fn().mockResolvedValue({
        apps: [],
        error_apps: [],
      }),
      getNetCurve: jest.fn().mockResolvedValue([]),
      usedChainList: jest.fn().mockResolvedValue([{ id: 'base' }]),
      listToken: jest.fn().mockResolvedValue([]),
      getComplexProtocolList: jest.fn().mockResolvedValue([]),
      getProtocol: jest.fn().mockResolvedValue({
        id: 'aave3',
        chain: 'eth',
        portfolio_item_list: [],
      }),
      hasNewTxFrom: jest.fn().mockResolvedValue({ has_new_tx: false }),
      listTxHistory: jest.fn().mockResolvedValue({
        history_list: [],
        token_dict: {},
        project_dict: {},
        cate_dict: {},
      }),
      getAllTxHistory: jest.fn().mockResolvedValue({
        history_list: [],
        token_uuid_dict: {},
        project_dict: {},
        cate_dict: {},
      }),
      getTxCount: jest.fn().mockResolvedValue({ tx_count: 0, has_more: false }),
    },
  } as any);

beforeEach(() => {
  jest.clearAllMocks();
  clearUnsupportedProtocolCache();
  useConsistencyStore.getState().clearSession();
  mockBalanceDb.queryBalance.mockResolvedValue(null);
  mockTokenDb.queryTokens.mockResolvedValue([]);
  mockDefiDb.queryProtocols.mockResolvedValue([]);
  mockSyncDb.getUpdatedAt.mockResolvedValue(0);
  mockHistoryDb.queryRecent.mockResolvedValue([]);
  mockHistoryDb.getLatestItemTime.mockResolvedValue(undefined);
  mockHistoryDb.syncWithDelta.mockResolvedValue({
    address: OWNER_LOWER,
    isInitialSync: true,
    requiresFullRefresh: false,
    newRows: [],
    syncedAt: Date.now(),
  });
});

describe('Layer 2: extractAssetChanges', () => {
  test('keeps self-sent txs (even $0 approve) and non-scam external receives including <$0.1 & unpriced tokens', () => {
    const selfApprove = makeTxRow({
      id: '0x1',
      chain: 'eth',
      cate_id: 'approve',
      receives: [],
      sends: [],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'approve',
      } as any,
    });
    const smallReceive = makeTxRow({
      id: '0x2',
      chain: 'base',
      is_small_tx: true,
      receives: [
        {
          amount: 0.05,
          token_id: 'usdc',
          price: 1,
          token: { id: 'usdc', chain: 'base', is_verified: true } as any,
        } as any,
      ],
    });
    const unpricedNewToken = makeTxRow({
      id: '0x3',
      chain: 'arb',
      is_small_tx: true,
      receives: [
        {
          amount: 500,
          token_id: '0xnew',
          price: 0,
          token: {
            id: '0xnew',
            chain: 'arb',
            is_verified: null,
            is_suspicious: false,
          } as any,
        } as any,
      ],
    });

    const scope = extractAssetChanges(
      [selfApprove, smallReceive, unpricedNewToken],
      OWNER
    );

    expect(scope.chains).toEqual(['eth', 'base', 'arb']);
    expect(scope.shouldRefreshBalance).toBe(true);
    expect(scope.ignoredCount).toBe(0);
  });

  test('filters external scam, failed, zero-amount, and suspicious token drops; handles tx=null safely', () => {
    const scamTx = makeTxRow({ id: '0xs1', is_scam: true });
    const extFailed = makeTxRow({
      id: '0xs2',
      tx: { from_addr: OTHER, to_addr: OWNER_LOWER, status: 0 } as any,
    });
    const zeroAmount = makeTxRow({
      id: '0xs3',
      receives: [
        {
          amount: 0,
          token_id: 'usdc',
          token: { is_verified: true } as any,
        } as any,
      ],
    });
    const suspiciousDrop = makeTxRow({
      id: '0xs4',
      receives: [
        {
          amount: 999999,
          token_id: '0xspam',
          token: { is_verified: false, is_suspicious: true } as any,
        } as any,
      ],
    });
    const nullTxReceive = makeTxRow({
      id: '0xok',
      chain: 'eth',
      cate_id: null,
      tx: null,
      project_id: 'lido',
    });

    const scope = extractAssetChanges(
      [scamTx, extFailed, zeroAmount, suspiciousDrop, nullTxReceive],
      OWNER
    );

    expect(scope.ignoredCount).toBe(4);
    expect(scope.chains).toEqual(['eth']);
    expect(scope.projectIds).toEqual(['lido']);
    expect(scope.shouldRefreshBalance).toBe(true);
  });

  test('owner-sent reverted tx still refreshes chain & balance (gas burned) but skips project_id', () => {
    const revertedSelf = makeTxRow({
      id: '0xrev',
      chain: 'base',
      project_id: 'aave3',
      receives: [],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 0,
        name: 'supply',
      } as any,
    });

    const scope = extractAssetChanges([revertedSelf], OWNER);
    expect(scope.chains).toEqual(['base']);
    expect(scope.projectIds).toEqual([]);
    expect(scope.shouldRefreshBalance).toBe(true);
  });

  test('deduplicates multiple same-chain & same-protocol transactions into single targets', () => {
    const scope = extractAssetChanges(
      [
        makeTxRow({
          id: '0x1',
          chain: 'base',
          cate_id: null,
          project_id: 'aave3',
        }),
        makeTxRow({
          id: '0x2',
          chain: 'base',
          cate_id: null,
          project_id: 'aave3',
        }),
        makeTxRow({
          id: '0x3',
          chain: 'base',
          cate_id: null,
          project_id: 'uniswap3',
        }),
      ],
      OWNER
    );
    expect(scope.chains).toEqual(['base']);
    expect(scope.projectIds).toEqual(['aave3', 'uniswap3']);
  });

  test('skips Protocol refresh for approve/send/receive/cancel/deploy, pure token swaps, and known non-portfolio routers while preserving real DeFi positions', () => {
    const tokenA = { amount: 10, token_id: 'usdc', price: 1 } as any;
    const tokenB = { amount: 0.005, token_id: 'eth', price: 2000 } as any;

    const approveUniswap = makeTxRow({
      id: '0xapprove',
      chain: 'eth',
      cate_id: 'approve',
      project_id: 'uniswap3',
      receives: [],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'approve',
      } as any,
    });
    const pureUniSwap = makeTxRow({
      id: '0xswap1',
      chain: 'arb',
      cate_id: null,
      project_id: 'arb_uniswap3',
      sends: [tokenA],
      receives: [tokenB],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'exactInputSingle',
      } as any,
    });
    const pureRouterSwap = makeTxRow({
      id: '0xswap2',
      chain: 'base',
      cate_id: null,
      project_id: 'base_odos',
      sends: [tokenA],
      receives: [tokenB],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'swapCompact',
      } as any,
    });
    const nftTrade = makeTxRow({
      id: '0xnft',
      chain: 'eth',
      cate_id: null,
      project_id: 'eth_opensea',
      sends: [tokenB],
      receives: [],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'fulfillBasicOrder',
      } as any,
    });
    const addLiquidity = makeTxRow({
      id: '0xlp',
      chain: 'arb',
      cate_id: null,
      project_id: 'arb_uniswap3',
      sends: [tokenA],
      receives: [tokenB],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'addLiquidity',
      } as any,
    });
    const swapAndDeposit = makeTxRow({
      id: '0xzap',
      chain: 'base',
      cate_id: null,
      project_id: 'base_aerodrome',
      sends: [tokenA],
      receives: [tokenB],
      tx: {
        from_addr: OWNER,
        to_addr: OTHER,
        status: 1,
        name: 'swapAndDeposit',
      } as any,
    });
    const liquidated = makeTxRow({
      id: '0xliq',
      chain: 'eth',
      cate_id: 'debt_liquidated',
      project_id: 'aave3',
      sends: [tokenA],
      receives: [],
      tx: {
        from_addr: OTHER,
        to_addr: OWNER_LOWER,
        status: 1,
        name: 'liquidationCall',
      } as any,
    });

    const skippedScope = extractAssetChanges(
      [approveUniswap, pureUniSwap, pureRouterSwap, nftTrade],
      OWNER
    );
    // Balance and affected chains STILL refresh, only Protocol is skipped.
    expect(skippedScope.shouldRefreshBalance).toBe(true);
    expect(skippedScope.chains).toEqual(['eth', 'arb', 'base']);
    expect(skippedScope.projectIds).toEqual([]);

    const defiScope = extractAssetChanges(
      [addLiquidity, swapAndDeposit, liquidated],
      OWNER
    );
    expect(defiScope.projectIds).toEqual([
      'arb_uniswap3',
      'base_aerodrome',
      'aave3',
    ]);
  });
});

describe('Layer 2: AssetInvalidationQueue (3-level dedup + per-domain independence)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test('flushes idle first tx immediately and coalesces follow-up bursts within 600ms cooldown', async () => {
    let releaseFirstToken!: () => void;
    const tokenCalls: string[][] = [];
    const onTokens = jest.fn(async (chains: string[]) => {
      tokenCalls.push(chains);
      if (tokenCalls.length === 1) {
        await new Promise<void>((r) => {
          releaseFirstToken = r;
        });
      }
    });
    const onBalance = jest.fn().mockResolvedValue(undefined);
    const onProtocols = jest.fn().mockResolvedValue(undefined);

    const queue = new AssetInvalidationQueue({
      coalesceMs: 600,
      onBalance,
      onTokens,
      onProtocols,
    });

    // Idle first enqueue flushes immediately (0ms delay).
    queue.enqueue({
      shouldRefreshBalance: true,
      chains: ['base'],
      projectIds: [],
      context: 1,
    });
    await Promise.resolve();
    expect(onTokens).toHaveBeenCalledTimes(1);
    expect(tokenCalls[0]).toEqual(['base']);
    expect(onBalance).toHaveBeenCalledTimes(1);

    // Follow-up bursts arriving while in-flight merge without firing concurrently.
    queue.enqueue({
      shouldRefreshBalance: true,
      chains: ['eth'],
      projectIds: [],
      context: 2,
    });
    queue.enqueue({
      shouldRefreshBalance: true,
      chains: ['arb', 'eth'],
      projectIds: [],
      context: 3,
    });
    expect(onTokens).toHaveBeenCalledTimes(1);

    // Finish first in-flight -> merged ['eth', 'arb'] waits for 600ms cooldown.
    releaseFirstToken();
    await Promise.resolve();
    await Promise.resolve();

    // Another burst arriving mid-cooldown merges into the same trailing batch.
    jest.advanceTimersByTime(300);
    queue.enqueue({
      shouldRefreshBalance: false,
      chains: ['op'],
      projectIds: [],
      context: 4,
    });
    expect(onTokens).toHaveBeenCalledTimes(1);

    // At 600ms cooldown expiry, all merged chains replay in a single call.
    jest.advanceTimersByTime(300);
    await Promise.resolve();

    expect(onTokens).toHaveBeenCalledTimes(2);
    expect(tokenCalls[1]).toEqual(['eth', 'arb', 'op']);
    expect(onBalance).toHaveBeenCalledTimes(2);
  });

  test('slow Protocol queue does NOT block independent Token queue', async () => {
    let releaseProtocol!: () => void;
    const onProtocols = jest.fn(
      () =>
        new Promise<void>((r) => {
          releaseProtocol = r;
        })
    );
    const onTokens = jest.fn().mockResolvedValue(undefined);
    const onBalance = jest.fn().mockResolvedValue(undefined);

    const queue = new AssetInvalidationQueue({
      coalesceMs: 0,
      onBalance,
      onTokens,
      onProtocols,
    });

    queue.enqueue({
      shouldRefreshBalance: false,
      chains: [],
      projectIds: ['aave3'],
      context: 1,
    });
    await Promise.resolve();
    expect(onProtocols).toHaveBeenCalledTimes(1);

    // Token refresh still executes immediately while Protocol is stuck in-flight.
    queue.enqueue({
      shouldRefreshBalance: false,
      chains: ['base'],
      projectIds: [],
      context: 2,
    });
    await Promise.resolve();
    expect(onTokens).toHaveBeenCalledTimes(1);

    releaseProtocol();
  });

  test('reset() synchronously cancels scheduled trailing cooldown flushes', async () => {
    const onTokens = jest.fn().mockResolvedValue(undefined);
    const queue = new AssetInvalidationQueue({
      coalesceMs: 600,
      onBalance: jest.fn().mockResolvedValue(undefined),
      onTokens,
      onProtocols: jest.fn().mockResolvedValue(undefined),
    });

    // Leading call flushes immediately and enters 600ms cooldown.
    queue.enqueue({
      shouldRefreshBalance: false,
      chains: ['base'],
      projectIds: [],
      context: 1,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(onTokens).toHaveBeenCalledTimes(1);

    // Enqueue during cooldown schedules a trailing flush, then reset() cancels it.
    queue.enqueue({
      shouldRefreshBalance: false,
      chains: ['eth'],
      projectIds: [],
      context: 2,
    });
    queue.reset();
    jest.advanceTimersByTime(1000);
    await Promise.resolve();

    expect(onTokens).toHaveBeenCalledTimes(1);
  });
});

describe('Layer 4: Per-domain storage capabilities & cross-tab idempotency', () => {
  test('Gnosis Safe puts history/balance in DB and token/defi in Memory; Watch puts all in Memory', () => {
    const hd = resolveStorageCapabilities({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });
    const gnosis = resolveStorageCapabilities({
      address: OWNER,
      type: KEYRING_TYPE.GnosisKeyring,
      brandName: 'Safe',
    });
    const watch = resolveStorageCapabilities({
      address: OWNER,
      type: KEYRING_TYPE.WatchAddressKeyring,
      brandName: 'Watch',
    });

    expect(hd).toEqual({
      historyInDb: true,
      balanceInDb: true,
      tokenInDb: true,
      defiInDb: true,
    });
    expect(gnosis).toEqual({
      historyInDb: true,
      balanceInDb: true,
      tokenInDb: false,
      defiInDb: false,
    });
    expect(watch).toEqual({
      historyInDb: false,
      balanceInDb: false,
      tokenInDb: false,
      defiInDb: false,
    });
  });

  test('HistoryDeltaSource ignores self BroadcastChannel echo, other addresses, and deduplicates consumed _ids', async () => {
    const source = new HistoryDeltaSource(assetStorageAdapter);
    const sessionKey = `${OWNER_LOWER}:${KEYRING_TYPE.HdKeyring}` as const;
    const tx = makeTxRow({ id: '0xcross', chain: 'base' });
    mockHistoryDb.getRowsByIds.mockResolvedValue([tx]);

    // Self echo ignored.
    const selfRes = await source.resolveCrossTabMessage({
      sessionKey,
      activeAddress: OWNER,
      message: {
        senderId: 'sender-self',
        address: OWNER_LOWER,
        mode: 'delta',
        ids: [tx._id],
        syncedAt: Date.now(),
      },
    });
    expect(selfRes).toBeNull();

    // Other address ignored.
    const otherRes = await source.resolveCrossTabMessage({
      sessionKey,
      activeAddress: OWNER,
      message: {
        senderId: 'popup-other',
        address: OTHER,
        mode: 'delta',
        ids: [tx._id],
        syncedAt: Date.now(),
      },
    });
    expect(otherRes).toBeNull();

    // Valid cross-tab message delivered once; second identical delivery deduplicated.
    const first = await source.resolveCrossTabMessage({
      sessionKey,
      activeAddress: OWNER,
      message: {
        senderId: 'popup-other',
        address: OWNER_LOWER,
        mode: 'delta',
        ids: [tx._id],
        syncedAt: Date.now(),
      },
    });
    expect(first?.unconsumedRows).toHaveLength(1);

    const duplicate = await source.resolveCrossTabMessage({
      sessionKey,
      activeAddress: OWNER,
      message: {
        senderId: 'popup-other',
        address: OWNER_LOWER,
        mode: 'delta',
        ids: [tx._id],
        syncedAt: Date.now(),
      },
    });
    expect(duplicate).toBeNull();
  });
});

describe('Layer 3 Executors safety invariants', () => {
  test('balanceExecutor lowercases address for forceExpire, avoids duplicate db.balance write, and keeps Watch zero-DB', async () => {
    const wallet = createMockWallet();
    const hdCtx = buildStorageContext({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });

    await runBalanceExecutor(wallet, hdCtx, {
      force: true,
      shouldCommit: () => true,
    });
    expect(wallet.forceExpireInMemoryAddressBalance).toHaveBeenCalledWith(
      OWNER_LOWER
    );
    expect(wallet.getInMemoryAddressBalance).toHaveBeenCalledWith(
      OWNER_LOWER,
      true
    );
    expect(mockBalanceDb.putBalance).not.toHaveBeenCalled();

    // Watch address calls openapi directly into memory, never getInMemoryAddressBalance.
    const watchCtx = buildStorageContext({
      address: OWNER,
      type: KEYRING_TYPE.WatchAddressKeyring,
      brandName: 'Watch',
    });
    await runBalanceExecutor(wallet, watchCtx, {
      force: true,
      shouldCommit: () => true,
    });
    expect(wallet.openapi.getTotalBalance).toHaveBeenCalledWith(
      OWNER_LOWER,
      false
    );
    expect(
      useConsistencyStore.getState().memorySessions[watchCtx.sessionKey]
        ?.balance?.total_usd_value
    ).toBe(500);
  });

  test('protocolExecutor removes ONLY on HTTP 200 empty list, skips 404, never deletes on 500, never bumps DEFI_SYNC_SCENE', async () => {
    const wallet = createMockWallet();
    const hdCtx = buildStorageContext({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });

    wallet.openapi.getProtocol.mockImplementation(
      async ({ id }: { id: string }) => {
        if (id === 'aave3') {
          return {
            id: 'aave3',
            chain: 'eth',
            portfolio_item_list: [{ stats: { net_usd_value: 200 } }],
          };
        }
        if (id === 'exited_pool') {
          return { id: 'exited_pool', chain: 'base', portfolio_item_list: [] };
        }
        if (id === '1inch') {
          const err = new Error('404 not found') as Error & { status?: number };
          err.status = 404;
          throw err;
        }
        const err = new Error('503 service unavailable') as Error & {
          status?: number;
        };
        err.status = 503;
        throw err;
      }
    );

    const { trace } = await runProtocolIdsExecutor(
      wallet,
      hdCtx,
      ['aave3', 'exited_pool', '1inch', 'flaky_defi'],
      { shouldCommit: () => true }
    );

    expect(mockDefiDb.upsertProtocol).toHaveBeenCalledTimes(1);
    expect(mockDefiDb.removeProtocol).toHaveBeenCalledTimes(1);
    expect(mockDefiDb.removeProtocol).toHaveBeenCalledWith(
      OWNER_LOWER,
      'exited_pool'
    );
    expect(mockSyncDb.setUpdatedAt).not.toHaveBeenCalled();
    expect(trace.status).toBe('success');
  });

  test('protocolExecutor treats "protocol not supported" as benign skipped, negative-caches it, and never caches 5xx', async () => {
    const wallet = createMockWallet();
    const hdCtx = buildStorageContext({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });

    wallet.openapi.getProtocol.mockImplementation(async ({ id }: any) => {
      if (id === 'custom_router') {
        throw new Error('protocol not supported');
      }
      if (id === 'flaky_defi') {
        throw Object.assign(new Error('503 Service Unavailable'), {
          status: 503,
        });
      }
      return { id, chain: 'eth', portfolio_item_list: [{ id: 'p1' }] };
    });

    // First call: static router `arb_odos` skipped with 0 requests;
    // `custom_router` hits API once, gets "protocol not supported" -> skipped + cached.
    const first = await runProtocolIdsExecutor(
      wallet,
      hdCtx,
      ['arb_odos', 'custom_router'],
      { shouldCommit: () => true }
    );
    expect(first.trace.status).toBe('skipped');
    expect(wallet.openapi.getProtocol).toHaveBeenCalledTimes(1);
    expect(wallet.openapi.getProtocol).toHaveBeenCalledWith({
      addr: OWNER_LOWER,
      id: 'custom_router',
    });

    // Second call with `custom_router`: served from negative cache with 0 API calls.
    const second = await runProtocolIdsExecutor(
      wallet,
      hdCtx,
      ['custom_router'],
      { shouldCommit: () => true }
    );
    expect(second.trace.status).toBe('skipped');
    expect(wallet.openapi.getProtocol).toHaveBeenCalledTimes(1);

    // 503 transient failure is reported as error and NOT negative-cached.
    const third = await runProtocolIdsExecutor(wallet, hdCtx, ['flaky_defi'], {
      shouldCommit: () => true,
    });
    expect(third.trace.status).toBe('error');
    const fourth = await runProtocolIdsExecutor(wallet, hdCtx, ['flaky_defi'], {
      shouldCommit: () => true,
    });
    expect(fourth.trace.status).toBe('error');
    expect(wallet.openapi.getProtocol).toHaveBeenCalledTimes(3);
  });

  test('tokenExecutor incremental refresh preserves dynamically-synced mainnets, skips explicit testnets, and never bumps TOKEN_SYNC_SCENE', async () => {
    const wallet = createMockWallet();
    const hdCtx = buildStorageContext({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });
    wallet.openapi.listToken.mockImplementation(
      async (_addr: string, chain: string) => [
        { id: 'native', chain, is_verified: true, is_core: true },
        { id: 'scam', chain, is_verified: false, is_core: false },
      ]
    );

    const { updatedChains } = await runTokenChainsExecutor(
      wallet,
      hdCtx,
      ['base', 'new_dynamic_mainnet', 'sepolia'],
      { shouldCommit: () => true }
    );

    expect(updatedChains).toEqual(['base', 'new_dynamic_mainnet']);
    expect(wallet.openapi.listToken).toHaveBeenCalledTimes(2);
    expect(wallet.openapi.listToken).toHaveBeenCalledWith(
      OWNER_LOWER,
      'base',
      true
    );
    expect(wallet.openapi.listToken).toHaveBeenCalledWith(
      OWNER_LOWER,
      'new_dynamic_mainnet',
      true
    );
    expect(mockTokenDb.replaceChainTokens).toHaveBeenCalledWith(
      OWNER_LOWER,
      'new_dynamic_mainnet',
      [expect.objectContaining({ id: 'native', chain: 'new_dynamic_mainnet' })]
    );
    expect(mockSyncDb.setUpdatedAt).not.toHaveBeenCalled();
  });

  test('tokenExecutor full refresh stores dynamically-synced mainnets in shared db.token without dropping them', async () => {
    const wallet = createMockWallet();
    const hdCtx = buildStorageContext({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });
    wallet.openapi.usedChainList.mockResolvedValue([
      { id: 'eth' },
      { id: 'new_dynamic_mainnet' },
      { id: 'sepolia' },
    ]);
    wallet.openapi.listToken.mockImplementation(
      async (_addr: string, chain: string) => [
        { id: `${chain}_tok`, chain, is_verified: true, is_core: true },
      ]
    );

    const trace = await runTokenFullExecutor(wallet, hdCtx, {
      shouldCommit: () => true,
    });

    expect(trace.status).toBe('success');
    expect(trace.targets).toEqual(['eth', 'new_dynamic_mainnet']);
    expect(mockTokenDb.replaceAddressTokens).toHaveBeenCalledWith(
      OWNER_LOWER,
      expect.arrayContaining([
        expect.objectContaining({ id: 'eth_tok', chain: 'eth' }),
        expect.objectContaining({
          id: 'new_dynamic_mainnet_tok',
          chain: 'new_dynamic_mainnet',
        }),
      ])
    );
  });
});

describe('AssetsConsistencyCoordinator end-to-end orchestration & session boundaries', () => {
  test('EVENTS.TX_COMPLETED burst stops immediately once new tx arrives and triggers targeted updates', async () => {
    jest.useFakeTimers();
    const wallet = createMockWallet();
    let unlocked = true;

    const coordinator = new AssetsConsistencyCoordinator({
      wallet,
      isUnlocked: () => unlocked,
      coalesceMs: 0,
    });

    const account = {
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    };

    await coordinator.start(account);
    jest.clearAllMocks();

    const newTx = makeTxRow({
      id: '0xnew1',
      chain: 'base',
      cate_id: null,
      project_id: 'aave3',
    });
    mockHistoryDb.syncWithDelta.mockResolvedValueOnce({
      address: OWNER_LOWER,
      isInitialSync: false,
      requiresFullRefresh: false,
      newRows: [newTx],
      syncedAt: Date.now(),
    });

    eventBus.emit(EVENTS.TX_COMPLETED, { address: OWNER });
    // First burst at 2.5s finds the tx and cancels 6s & 12s retries.
    jest.advanceTimersByTime(2_600);
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }

    expect(mockHistoryDb.syncWithDelta).toHaveBeenCalledTimes(1);
    expect(wallet.openapi.listToken).toHaveBeenCalledWith(
      OWNER_LOWER,
      'base',
      true
    );
    expect(wallet.openapi.getProtocol).toHaveBeenCalledWith({
      addr: OWNER_LOWER,
      id: 'aave3',
    });
    expect(wallet.forceExpireInMemoryAddressBalance).toHaveBeenCalledWith(
      OWNER_LOWER
    );

    // Advance past 6s and 12s: burst was cancelled so no extra tx_completed probes run.
    jest.advanceTimersByTime(10_000);
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }
    expect(mockHistoryDb.syncWithDelta).toHaveBeenCalledTimes(1);

    // Lock clears store synchronously.
    unlocked = false;
    coordinator.stop({ clearStore: true });
    expect(useConsistencyStore.getState().activeSessionKey).toBeNull();
    expect(useConsistencyStore.getState().events).toHaveLength(0);

    jest.useRealTimers();
  });

  test('AdaptivePollScheduler seeds by address recency, backs off 25s->180s on idle, applies jitter, and resets on activity', () => {
    // random = 0.5 -> 0 jitter offset for deterministic step assertions.
    const scheduler = new AdaptivePollScheduler({ random: () => 0.5 });
    expect(scheduler.minIntervalMs).toBe(25_000);
    expect(scheduler.maxIntervalMs).toBe(180_000);
    expect(MIN_POLL_INTERVAL_MS).toBe(25_000);
    expect(MAX_POLL_INTERVAL_MS).toBe(180_000);

    const nowMs = 1_700_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);

    // Hot address (tx 5m ago) -> 25s start
    expect(scheduler.seedFromLastTxTime(nowSec - 300, nowMs)).toBe(25_000);
    // Idle exponential backoff: 25s -> 37.5s -> 56.25s -> ... -> capped at 180s
    expect(scheduler.recordNoNewTx()).toBe(37_500);
    expect(scheduler.recordNoNewTx()).toBe(56_250);
    for (let i = 0; i < 10; i += 1) {
      scheduler.recordNoNewTx();
    }
    expect(scheduler.getCurrentBaseIntervalMs()).toBe(180_000);

    // Any activity snaps immediately back to 25s
    expect(scheduler.recordActivity()).toBe(25_000);
    expect(scheduler.getSnapshot().consecutiveIdleCount).toBe(0);

    // Warm address (tx 2 days ago) -> 45s start
    expect(scheduler.seedFromLastTxTime(nowSec - 2 * 86_400, nowMs)).toBe(
      45_000
    );
    // Cold address (tx 30 days ago) -> 90s start
    expect(scheduler.seedFromLastTxTime(nowSec - 30 * 86_400, nowMs)).toBe(
      90_000
    );
    // 0-tx address -> 90s start
    expect(scheduler.seedFromLastTxTime(null, nowMs)).toBe(90_000);

    // Jitter stays strictly within [min, max]
    const lowJitter = new AdaptivePollScheduler({ random: () => 0 });
    expect(lowJitter.getNextDelayMs()).toBe(25_000);
    const highJitter = new AdaptivePollScheduler({ random: () => 0.9999 });
    expect(highJitter.getNextDelayMs()).toBeLessThanOrEqual(27_500);
    expect(highJitter.getNextDelayMs()).toBeGreaterThanOrEqual(25_000);
  });

  test('HistoryWatcher uses 25s-180s adaptive backoff, prevents orphan timer chains across restart, and cleans up on stop()', async () => {
    jest.useFakeTimers();

    let releaseFirstPoll!: () => void;
    const onPollCheck = jest
      .fn<Promise<boolean>, []>()
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            releaseFirstPoll = () => resolve(false);
          })
      )
      .mockResolvedValueOnce(false) // idle -> backs off to 37.5s
      .mockResolvedValueOnce(true); // activity -> resets back to 25s
    const unsubCrossTab = jest.fn();
    const intervals: number[] = [];

    const watcher = new HistoryWatcher(
      {
        getActiveAddress: () => OWNER_LOWER,
        isUnlocked: () => true,
        isPollingEnabled: () => true,
        onPollCheck,
        onFocusCheck: jest.fn().mockResolvedValue(false),
        onTxCompletedCheck: jest.fn().mockResolvedValue(false),
        onPollIntervalChange: (ms) => intervals.push(ms),
        onCrossTabMessage: jest.fn(),
        subscribeCrossTab: () => unsubCrossTab,
      },
      new AdaptivePollScheduler({ jitterRatio: 0 })
    );

    watcher.start();
    // At 20s, no poll yet (starts at 25s).
    jest.advanceTimersByTime(20_000);
    expect(onPollCheck).toHaveBeenCalledTimes(0);

    // At 25s, first poll starts and stays in-flight.
    jest.advanceTimersByTime(5_000);
    expect(onPollCheck).toHaveBeenCalledTimes(1);

    // Simulate account switch (stop + start) while first poll is still in-flight.
    watcher.stop();
    expect(unsubCrossTab).toHaveBeenCalledTimes(1);
    watcher.start();

    // Resolve stale first poll; pollGeneration guard must prevent scheduling a duplicate chain.
    releaseFirstPoll();
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }

    // Advance one full 25s interval: must fire ONLY ONCE (not twice from duplicate chains).
    jest.advanceTimersByTime(25_000);
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    expect(onPollCheck).toHaveBeenCalledTimes(2);
    // Second poll returned false -> backed off to 37_500ms.
    expect(watcher.getCurrentPollIntervalMs()).toBe(37_500);

    // At +25s, should NOT fire yet because interval is now 37.5s.
    jest.advanceTimersByTime(25_000);
    expect(onPollCheck).toHaveBeenCalledTimes(2);

    // At +12.5s (total 37.5s), third poll fires and returns true -> resets back to 25s.
    jest.advanceTimersByTime(12_500);
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    expect(onPollCheck).toHaveBeenCalledTimes(3);
    expect(watcher.getCurrentPollIntervalMs()).toBe(25_000);

    // Stop permanently and verify no further timers fire over 60s.
    watcher.stop();
    expect(unsubCrossTab).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(60_000);
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    expect(onPollCheck).toHaveBeenCalledTimes(3);
    expect(intervals[intervals.length - 1]).toBe(25_000);

    jest.useRealTimers();
  });

  test('consistencyStore bounds cached memorySessions and curvesBySession with LRU eviction', () => {
    const store = useConsistencyStore.getState();
    store.clearSession();

    for (let i = 1; i <= 7; i += 1) {
      const key = `0x000000000000000000000000000000000000000${i}:HD` as const;
      store.setSessionCurve(key, []);
      store.putMemoryBalance(key, {
        total_usd_value: i,
        evmUsdValue: i,
        appChainUsdValue: 0,
        appChainIds: [],
        chain_list: [],
      });
    }

    const next = useConsistencyStore.getState();
    expect(Object.keys(next.curvesBySession)).toHaveLength(5);
    expect(Object.keys(next.memorySessions)).toHaveLength(5);
    expect(
      next.memorySessions['0x0000000000000000000000000000000000000001:HD']
    ).toBeUndefined();
    expect(
      next.memorySessions['0x0000000000000000000000000000000000000007:HD']
        ?.balance?.total_usd_value
    ).toBe(7);
  });

  test('Sync Lab local balance sums align with DeBankCore is_core token filter and per-position negative clamp', () => {
    const tokenTotal = computeCoreTokenUsdTotal([
      // Counted: core + verified
      {
        id: 'eth',
        chain: 'eth',
        is_core: true,
        is_verified: true,
        price: 2000,
        amount: 0.5,
      } as any,
      // Counted: core + unverified-null (matches DeBankCore `is_verified or is_verified is None`)
      {
        id: 'usdc',
        chain: 'base',
        is_core: true,
        is_verified: null,
        price: 1,
        amount: 100,
      } as any,
      // Excluded: unknown token with is_core=null
      {
        id: 'unk',
        chain: 'eth',
        is_core: null,
        is_verified: true,
        price: 50,
        amount: 10,
      } as any,
      // Excluded: non-core token
      {
        id: 'lp',
        chain: 'eth',
        is_core: false,
        is_verified: true,
        price: 100,
        amount: 2,
      } as any,
      // Excluded: explicitly scam / unverified
      {
        id: 'scam',
        chain: 'eth',
        is_core: true,
        is_verified: false,
        price: 999,
        amount: 1,
      } as any,
    ]);
    expect(tokenTotal).toBe(1100);

    // Same protocol with one healthy position (+500) and one underwater position (-100):
    // DeBankCore clamps per position -> 500 + 0 = 500 (not project-level 500 - 100 = 400).
    const protocolTotal = computePositionClampedProtocolUsdTotal([
      {
        id: 'aave3',
        chain: 'eth',
        portfolio_item_list: [
          { stats: { net_usd_value: 500 } },
          { stats: { net_usd_value: -100 } },
        ],
      } as any,
      {
        id: 'uni3',
        chain: 'arb',
        portfolio_item_list: [{ stats: { net_usd_value: 250 } }],
      } as any,
    ]);
    expect(protocolTotal).toBe(750);
  });

  test('matchesHistoryToken filters sends, receives, and token_approve case-insensitively', () => {
    const usdcAddr = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
    const sendTx = {
      sends: [{ token_id: usdcAddr.toLowerCase(), amount: 10 }],
      receives: [],
      token_approve: null,
    } as any;
    const recvTx = {
      sends: [],
      receives: [{ token_id: 'eth', amount: 1 }],
      token_approve: null,
    } as any;
    const approveTx = {
      sends: [],
      receives: [],
      token_approve: { token_id: usdcAddr.toLowerCase(), value: 100 },
    } as any;

    expect(matchesHistoryToken(sendTx, usdcAddr)).toBe(true);
    expect(matchesHistoryToken(sendTx, 'eth')).toBe(false);
    expect(matchesHistoryToken(recvTx, 'ETH')).toBe(true);
    expect(matchesHistoryToken(approveTx, usdcAddr)).toBe(true);
    expect(matchesHistoryToken(recvTx, undefined)).toBe(true);
  });

  test('historyFormatters maps approve to Approve/Revoke (never Authorize), detects Swap/Bridge/Gas, and resolves aliases', () => {
    const approveTx = makeTxRow({
      id: '0xapp1',
      cate_id: 'approve',
      cate_item: { id: 'approve', name: 'Authorize' },
      project_item: { id: 'uniswap', name: 'Uniswap', logo_url: '' } as any,
      token_approve: {
        token_id: '0xusdc',
        spender: '0xspender000000000000000000000000000000001',
        value: 1e18,
      },
      approve_token: {
        id: '0xusdc',
        symbol: 'USDC',
        logo_url: 'usdc.png',
      } as any,
    });
    const approveKind = resolveTxActionKind(approveTx, 'ETH');
    expect(approveKind).toBe('approve');
    expect(getTxActionTitle(approveTx, approveKind)).toBe('Approve');
    expect(getTxSubtitle(approveTx, approveKind, 'Ethereum')).toBe('Uniswap');
    expect(getApproveSummary(approveTx)).toEqual(
      expect.objectContaining({
        isRevoke: false,
        isUnlimited: true,
        symbol: 'USDC',
      })
    );

    // Null token_approve (e.g. NFT approval or failed tx) must remain Approve, never Revoke.
    const nftApproveTx = makeTxRow({
      id: '0xapp_nft',
      cate_id: 'approve',
      cate_item: { id: 'approve', name: 'Authorize' },
      token_approve: null,
    });
    expect(resolveTxActionKind(nftApproveTx, 'ETH')).toBe('approve');
    expect(getTxActionTitle(nftApproveTx, 'approve')).toBe('Approve');

    const revokeTx = makeTxRow({
      id: '0xrev1',
      cate_id: 'approve',
      cate_item: { id: 'approve', name: 'Authorize' },
      token_approve: {
        token_id: '0xusdc',
        spender: '0xspender000000000000000000000000000000001',
        value: 0,
      },
      approve_token: { id: '0xusdc', symbol: 'USDC' } as any,
    });
    const revokeKind = resolveTxActionKind(revokeTx, 'ETH');
    expect(revokeKind).toBe('revoke');
    expect(getTxActionTitle(revokeTx, revokeKind)).toBe('Revoke');

    const swapTx = makeTxRow({
      id: '0xswap1',
      cate_id: null,
      tx: {
        name: 'exactInputSingle',
        from_addr: OWNER_LOWER,
        to_addr: '0xrouter',
        status: 1,
        value: 0,
        eth_gas_fee: 0.001,
        usd_gas_fee: 3,
      } as any,
      sends: [
        {
          token_id: '0xusdc',
          amount: 10,
          to_addr: '0xrouter',
          token: { symbol: 'USDC' } as any,
        },
      ],
      receives: [
        {
          token_id: 'eth',
          amount: 0.003,
          from_addr: '0xrouter',
          token: { symbol: 'ETH' } as any,
        },
      ],
    });
    expect(resolveTxActionKind(swapTx, 'ETH')).toBe('swap');
    expect(getTxActionTitle(swapTx, 'swap')).toBe('Swap');

    const bridgeTx = makeTxRow({
      id: '0xbridge1',
      cate_id: null,
      tx: { name: 'depositForBurn', status: 1 } as any,
    });
    expect(resolveTxActionKind(bridgeTx, 'ETH')).toBe('bridge');
    expect(getTxActionTitle(bridgeTx, 'bridge')).toBe('Bridge');

    const recvTx = makeTxRow({
      id: '0xrecv1',
      cate_id: 'receive',
      other_addr: '0x8b2d03f05c1b9e3550557179ebcaf6a4245d46a1',
    });
    expect(
      getTxSubtitle(recvTx, 'receive', 'Base', (addr) =>
        addr?.toLowerCase() === '0x8b2d03f05c1b9e3550557179ebcaf6a4245d46a1'
          ? 'Savings Wallet'
          : ''
      )
    ).toBe('From Savings Wallet');

    const sendTx = makeTxRow({
      id: '0xsend1',
      cate_id: 'send',
      other_addr: '0x71c46b0107eaf2c7910f97c12173702322ff93e2',
    });
    expect(
      getTxSubtitle(sendTx, 'send', 'Base', (addr) =>
        addr?.toLowerCase() === '0x71c46b0107eaf2c7910f97c12173702322ff93e2'
          ? 'Main Wallet'
          : ''
      )
    ).toBe('Main Wallet');

    expect(getTxDetailRoleLabelKey('receive')).toBe(
      'page.terminal.assets.txSender'
    );
    expect(getTxDetailRoleLabelKey('send')).toBe(
      'page.terminal.assets.txRecipient'
    );
    expect(getTxDetailRoleLabelKey('approve')).toBe(
      'page.terminal.assets.txSpender'
    );
    expect(getTxDetailRoleLabelKey('revoke')).toBe(
      'page.terminal.assets.txSpender'
    );
    expect(getTxDetailRoleLabelKey('contract')).toBe(
      'page.signTx.interactContract'
    );
    expect(getTxDetailRoleLabelKey('swap')).toBe(
      'page.signTx.interactContract'
    );
    expect(getTxDetailRoleLabelKey('withdraw')).toBe(
      'page.signTx.interactContract'
    );
    expect(getTxDetailRoleLabelKey('deploy')).toBe(
      'page.signTx.interactContract'
    );

    // Aave Borrow / Repay (single-sided debt token burn/mint) must NOT fall back to Send/Receive.
    const aaveRepayTx = makeTxRow({
      id: '0xrepay1',
      chain: 'eth',
      cate_id: null,
      project_id: 'aave3',
      project_item: { id: 'aave3', name: 'Aave V3', logo_url: '' } as any,
      other_addr: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
      tx: {
        name: 'repay',
        from_addr: OWNER_LOWER,
        to_addr: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
        status: 1,
      } as any,
      sends: [{ token_id: '0xdebt', amount: 0.4064 } as any],
      receives: [],
    });
    const repayKind = resolveTxActionKind(aaveRepayTx, 'ETH');
    expect(repayKind).toBe('contract');
    expect(getTxActionTitle(aaveRepayTx, repayKind)).toBe('Repay');
    expect(getTxSubtitle(aaveRepayTx, repayKind, 'Ethereum')).toBe('Aave V3');

    const aaveBorrowTx = makeTxRow({
      id: '0xborrow1',
      chain: 'eth',
      cate_id: null,
      project_id: 'aave3',
      project_item: { id: 'aave3', name: 'Aave V3', logo_url: '' } as any,
      tx: { name: 'borrow', status: 1 } as any,
      sends: [],
      receives: [{ token_id: '0xusdc', amount: 100 } as any],
    });
    const borrowKind = resolveTxActionKind(aaveBorrowTx, 'ETH');
    expect(borrowKind).toBe('contract');
    expect(getTxActionTitle(aaveBorrowTx, borrowKind)).toBe('Borrow');
    expect(getTxSubtitle(aaveBorrowTx, borrowKind, 'Ethereum')).toBe('Aave V3');

    // Unknown-method protocol interaction with single-sided send also keeps protocol context.
    const aaveOpaqueTx = makeTxRow({
      id: '0xopaque1',
      chain: 'eth',
      cate_id: null,
      project_id: 'aave3',
      project_item: { id: 'aave3', name: 'Aave V3', logo_url: '' } as any,
      tx: { name: '', status: 1 } as any,
      sends: [{ token_id: '0xdebt', amount: 0.0936 } as any],
      receives: [],
    });
    expect(resolveTxActionKind(aaveOpaqueTx, 'ETH')).toBe('contract');
    expect(getTxSubtitle(aaveOpaqueTx, 'contract', 'Ethereum')).toBe('Aave V3');

    // Plain non-protocol transfer with cate_id: null still resolves to Send.
    const plainFallbackSend = makeTxRow({
      id: '0xplain_send',
      chain: 'eth',
      cate_id: null,
      project_id: null,
      tx: { name: 'transfer', status: 1 } as any,
      sends: [{ token_id: '0xusdc', amount: 5 } as any],
      receives: [],
    });
    expect(resolveTxActionKind(plainFallbackSend, 'ETH')).toBe('send');
  });

  test('matchesHistoryProtocol matches protocol/contract history, filters pure swaps, and disambiguates multi-position protocols', () => {
    const aavePoolAddr = '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2';
    const aaveRewardsAddr = '0x8164cc65827dcfe994ab23944cbc90e0aa80bfcb';
    const usdcAddr = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const aaveAddr = '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9';
    const wethAddr = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';

    const aaveLendingPortfolio = {
      name: 'Lending',
      detail_types: ['lending'],
      pool: {
        id: aavePoolAddr,
        controller: aavePoolAddr,
        project_id: 'aave3',
        chain: 'eth',
      },
      asset_token_list: [{ id: usdcAddr }],
      detail: {
        supply_token_list: [{ id: usdcAddr }],
        borrow_token_list: [],
      },
    } as any;

    const aaveRewardsPortfolio = {
      name: 'Rewards',
      detail_types: ['reward'],
      pool: {
        id: aaveRewardsAddr,
        controller: aaveRewardsAddr,
        project_id: 'aave3',
        chain: 'eth',
      },
      asset_token_list: [{ id: aaveAddr }],
      detail: {
        token_list: [{ id: aaveAddr }],
      },
    } as any;

    const lendingTarget = buildProtocolHistoryMatchTarget({
      projectId: 'aave3',
      chain: 'eth',
      selectedPortfolio: aaveLendingPortfolio,
      allPortfolios: [aaveLendingPortfolio, aaveRewardsPortfolio],
      selectedIndex: 0,
    });
    const rewardsTarget = buildProtocolHistoryMatchTarget({
      projectId: 'aave3',
      chain: 'eth',
      selectedPortfolio: aaveRewardsPortfolio,
      allPortfolios: [aaveLendingPortfolio, aaveRewardsPortfolio],
      selectedIndex: 1,
    });

    // Lending withdraw hits Aave Pool contract -> matches Lending, excluded from Rewards.
    const withdrawUsdc = makeTxRow({
      id: '0xwithdraw_aave',
      chain: 'eth',
      project_id: 'aave3',
      cate_id: null,
      other_addr: aavePoolAddr,
      tx: {
        name: 'withdraw',
        from_addr: OWNER_LOWER,
        to_addr: aavePoolAddr,
        status: 1,
      } as any,
      receives: [{ token_id: usdcAddr, amount: 75 } as any],
    });
    expect(matchesHistoryProtocol(withdrawUsdc, lendingTarget)).toBe(true);
    expect(matchesHistoryProtocol(withdrawUsdc, rewardsTarget)).toBe(false);

    // Rewards claim hits Rewards contract -> matches Rewards, excluded from Lending.
    const claimAave = makeTxRow({
      id: '0xclaim_aave',
      chain: 'eth',
      project_id: 'aave3',
      cate_id: null,
      other_addr: aaveRewardsAddr,
      tx: {
        name: 'claimRewards',
        from_addr: OWNER_LOWER,
        to_addr: aaveRewardsAddr,
        status: 1,
      } as any,
      receives: [{ token_id: aaveAddr, amount: 1.2 } as any],
    });
    expect(matchesHistoryProtocol(claimAave, rewardsTarget)).toBe(true);
    expect(matchesHistoryProtocol(claimAave, lendingTarget)).toBe(false);

    // Approve for USDC on Aave Pool -> kept on Lending, excluded from Rewards.
    const approveUsdc = makeTxRow({
      id: '0xapprove_usdc',
      chain: 'eth',
      project_id: 'aave3',
      cate_id: 'approve',
      other_addr: aavePoolAddr,
      token_approve: {
        token_id: usdcAddr,
        spender: aavePoolAddr,
        value: 1000,
      },
    });
    expect(matchesHistoryProtocol(approveUsdc, lendingTarget)).toBe(true);
    expect(matchesHistoryProtocol(approveUsdc, rewardsTarget)).toBe(false);

    // Approve for unrelated WETH -> excluded from both positions.
    const approveWeth = makeTxRow({
      id: '0xapprove_weth',
      chain: 'eth',
      project_id: 'aave3',
      cate_id: 'approve',
      other_addr: aavePoolAddr,
      token_approve: {
        token_id: wethAddr,
        spender: aavePoolAddr,
        value: 10,
      },
    });
    expect(matchesHistoryProtocol(approveWeth, lendingTarget)).toBe(false);

    // Same-chain Uniswap V3 pure swap must NOT pollute LP position history,
    // while LP collect fees / addLiquidity MUST match (including contract fallback when project_id is empty).
    const uniPosMgr = '0xc36442b4a4522e871399cd717abdd847ab11fe88';
    const uniPoolA = {
      name: 'Liquidity Pool',
      detail_types: ['common'],
      pool: { id: 'uni-pool-a', controller: uniPosMgr, project_id: 'uniswap3' },
      asset_token_list: [{ id: wethAddr }, { id: usdcAddr }],
    } as any;
    const uniPoolB = {
      name: 'Liquidity Pool',
      detail_types: ['common'],
      pool: { id: 'uni-pool-b', controller: uniPosMgr, project_id: 'uniswap3' },
      asset_token_list: [{ id: usdcAddr }, { id: aaveAddr }],
    } as any;

    const uniTargetA = buildProtocolHistoryMatchTarget({
      projectId: 'uniswap3',
      chain: 'eth',
      selectedPortfolio: uniPoolA,
      allPortfolios: [uniPoolA, uniPoolB],
      selectedIndex: 0,
    });
    const uniTargetB = buildProtocolHistoryMatchTarget({
      projectId: 'uniswap3',
      chain: 'eth',
      selectedPortfolio: uniPoolB,
      allPortfolios: [uniPoolA, uniPoolB],
      selectedIndex: 1,
    });

    const uniPureSwap = makeTxRow({
      id: '0xuni_swap',
      chain: 'eth',
      project_id: 'uniswap3',
      cate_id: null,
      tx: { name: 'exactInputSingle', status: 1 } as any,
      sends: [{ token_id: usdcAddr, amount: 100 } as any],
      receives: [{ token_id: wethAddr, amount: 0.03 } as any],
    });
    expect(matchesHistoryProtocol(uniPureSwap, uniTargetA)).toBe(false);

    // Contract fallback (project_id: null) + shared PositionManager -> disambiguates via token overlap.
    const uniCollectWeth = makeTxRow({
      id: '0xuni_collect_weth',
      chain: 'eth',
      project_id: null,
      cate_id: null,
      other_addr: uniPosMgr,
      tx: { name: 'collect', to_addr: uniPosMgr, status: 1 } as any,
      receives: [{ token_id: wethAddr, amount: 0.01 } as any],
    });
    expect(matchesHistoryProtocol(uniCollectWeth, uniTargetA)).toBe(true);
    expect(matchesHistoryProtocol(uniCollectWeth, uniTargetB)).toBe(false);

    // Shared token (USDC in both pools) -> inclusive fallback shows on both rather than dropping.
    const uniCollectUsdc = makeTxRow({
      id: '0xuni_collect_usdc',
      chain: 'eth',
      project_id: 'uniswap3',
      cate_id: null,
      other_addr: uniPosMgr,
      tx: { name: 'collect', to_addr: uniPosMgr, status: 1 } as any,
      receives: [{ token_id: usdcAddr, amount: 8.4 } as any],
    });
    expect(matchesHistoryProtocol(uniCollectUsdc, uniTargetA)).toBe(true);
    expect(matchesHistoryProtocol(uniCollectUsdc, uniTargetB)).toBe(true);

    // Wrong chain must never match.
    const arbAaveTx = makeTxRow({
      id: '0xarb_withdraw',
      chain: 'arb',
      project_id: 'aave3',
      cate_id: null,
      tx: { name: 'withdraw', status: 1 } as any,
    });
    expect(matchesHistoryProtocol(arbAaveTx, lendingTarget)).toBe(false);
  });

  test('protocolFormatters matches Guard Mode catalog strictly, validates safe URLs, and classifies position kinds', () => {
    expect(
      matchGuardModeDapp({ id: 'aave3', site_url: 'https://app.aave.com' })?.id
    ).toBe('aave');
    expect(matchGuardModeDapp({ id: 'arb_aave3', site_url: '' })?.id).toBe(
      'aave'
    );
    expect(
      matchGuardModeDapp({ id: 'curve', site_url: 'https://curve.fi' })?.id
    ).toBe('curve');
    // Lido is excluded from Terminal's iframe Guard Mode catalog due to CSP.
    expect(
      matchGuardModeDapp({ id: 'lido', site_url: 'https://stake.lido.fi' })
    ).toBeNull();
    expect(
      matchGuardModeDapp({
        id: 'uniswap3',
        site_url: 'https://app.uniswap.org',
      })
    ).toBeNull();

    expect(getSafeProtocolSiteUrl('https://stake.lido.fi')).toBe(
      'https://stake.lido.fi/'
    );
    expect(getSafeProtocolSiteUrl('javascript:alert(1)')).toBeNull();
    expect(getSafeProtocolSiteUrl('http://insecure.example.com')).toBeNull();

    expect(
      resolveProtocolPositionKind({ name: 'Staking', detail_types: ['common'] })
    ).toBe('staking');
    expect(
      resolveProtocolPositionKind({ name: 'Farming', detail_types: ['common'] })
    ).toBe('farming');
    expect(
      resolveProtocolPositionKind({ name: 'Locked', detail_types: ['locked'] })
    ).toBe('locked');
    expect(
      resolveProtocolPositionKind({
        name: 'Lending',
        detail_types: ['lending'],
      })
    ).toBe('lending');
    expect(
      resolveProtocolPositionKind({ name: 'Rewards', detail_types: ['reward'] })
    ).toBe('rewards');
    expect(
      resolveProtocolPositionKind({
        name: 'Liquidity Pool',
        detail_types: ['common'],
      })
    ).toBe('liquidity');
    expect(
      resolveProtocolPositionKind({
        name: 'Vesting',
        detail_types: ['vesting'],
      })
    ).toBe('vesting');
    expect(
      resolveProtocolPositionKind({
        name: 'Perpetuals',
        detail_types: ['perpetuals'],
      })
    ).toBe('perpetuals');

    expect(resolveCommonSupplyTitleKey('staking')).toBe(
      'page.terminal.assets.protocolYourStake'
    );
    expect(resolveCommonSupplyTitleKey('liquidity')).toBe(
      'page.terminal.assets.protocolYourLiquidity'
    );
    expect(resolveCommonSupplyTitleKey('yield')).toBe(
      'page.terminal.assets.protocolYourHolding'
    );
    expect(resolveCommonSupplyTitleKey('deposit')).toBe(
      'page.terminal.assets.protocolYourDeposit'
    );
  });

  test('token folding mirrors DesktopProfile: 3-tier is_core sort + 1% core-total threshold capped at $1000 (>=4 small items)', () => {
    const rawDisplayTokens = [
      // Non-core token with inflated price must stay behind valued core tokens and NOT inflate threshold.
      { id: 'fake', is_core: null, amount: 1, price: 9000, _usdValue: 9000 },
      { id: 'usdc', is_core: true, amount: 400, price: 1, _usdValue: 400 },
      { id: 'eth', is_core: true, amount: 1, price: 600, _usdValue: 600 },
      { id: 'dust1', is_core: true, amount: 5, price: 1, _usdValue: 5 },
      { id: 'dust2', is_core: true, amount: 2, price: 1, _usdValue: 2 },
      { id: 'dust3', is_core: true, amount: 1, price: 1, _usdValue: 1 },
      { id: 'dust4', is_core: true, amount: 0.5, price: 1, _usdValue: 0.5 },
      { id: 'zero', is_core: true, amount: 0, price: 100, _usdValue: 0 },
    ];

    const sorted = sortDisplayTokensByCoreTier(rawDisplayTokens);
    expect(sorted.map((t) => t.id)).toEqual([
      'eth',
      'usdc',
      'dust1',
      'dust2',
      'dust3',
      'dust4',
      'fake',
      'zero',
    ]);

    // Core total excludes `fake` ($9000): 600 + 400 + 5 + 2 + 1 + 0.5 = 1008.5 -> 1% threshold = 10.085.
    const coreTotal = computeCoreDisplayTokensUsdTotal(sorted);
    expect(coreTotal).toBeCloseTo(1008.5, 4);

    // `dust1` ($5 < 10.085) is index 2; 6 items from index 2..7 (>= 4) -> folds cleanly.
    const fold = getExpandListSwitch(sorted, coreTotal);
    expect(fold).toEqual({ thresholdIndex: 2, hasExpandSwitch: true });

    // Fewer than 4 small items -> never folds.
    const onlyThreeSmall = sorted.slice(0, 5); // eth, usdc, dust1, dust2, dust3
    const noFold = getExpandListSwitch(
      onlyThreeSmall,
      computeCoreDisplayTokensUsdTotal(onlyThreeSmall)
    );
    expect(noFold.hasExpandSwitch).toBe(false);

    // $1,000 cap: even with $500,000 total (1% = $5,000), a $1,200 token is NEVER folded.
    const whaleTokens = [
      { id: 'btc', is_core: true, amount: 5, price: 100000, _usdValue: 500000 },
      { id: 'eth', is_core: true, amount: 0.4, price: 3000, _usdValue: 1200 },
      { id: 'a', is_core: true, amount: 500, price: 1, _usdValue: 500 },
      { id: 'b', is_core: true, amount: 400, price: 1, _usdValue: 400 },
      { id: 'c', is_core: true, amount: 300, price: 1, _usdValue: 300 },
      { id: 'd', is_core: true, amount: 200, price: 1, _usdValue: 200 },
    ];
    const whaleFold = getExpandListSwitch(
      whaleTokens,
      computeCoreDisplayTokensUsdTotal(whaleTokens)
    );
    expect(whaleFold).toEqual({ thresholdIndex: 2, hasExpandSwitch: true });
  });

  test('DeFi folding mirrors DesktopProfile DifiTab: 0.1% net-worth threshold capped at $1000 (>=4 small protocols)', () => {
    const protocols = [
      { id: 'lido', netWorth: 6000 },
      { id: 'aave3', netWorth: 4000 },
      // $50 is 0.5% of ~$10,060: folded under Token's 1% rule, but KEPT visible under DeFi's 0.1% (~$10.06) rule!
      { id: 'curve', netWorth: 50 },
      { id: 'dust1', netWorth: 5 },
      { id: 'dust2', netWorth: 3 },
      { id: 'dust3', netWorth: 1.5 },
      { id: 'dust4', netWorth: 0.5 },
      { id: 'underwater', netWorth: -20 },
    ];

    const netWorthTotal = computeDisplayProtocolsNetWorth(protocols);
    expect(netWorthTotal).toBe(10060);

    // 0.1% of 10,060 = 10.06 -> `dust1` ($5) is index 3; 5 small items (index 3..7 >= 4) -> folds from index 3.
    const fold = getDefiExpandListSwitch(protocols, netWorthTotal);
    expect(fold).toEqual({ thresholdIndex: 3, hasExpandSwitch: true });

    // Only 3 small protocols -> does not fold.
    const smallShort = protocols.slice(0, 6);
    expect(
      getDefiExpandListSwitch(
        smallShort,
        computeDisplayProtocolsNetWorth(smallShort)
      ).hasExpandSwitch
    ).toBe(false);
  });

  test('coordinator.stop({ clearStore: false }) resets stuck loading flags, and HistoryDeltaSource honors shouldCommit after lock', async () => {
    const store = useConsistencyStore.getState();
    store.setActiveSession(
      `${OWNER_LOWER}:${KEYRING_TYPE.WatchAddressKeyring}`
    );
    store.setBootstrapping(true);
    store.setSyncingHistory(true);

    const wallet = createMockWallet();
    const coordinator = new AssetsConsistencyCoordinator({
      wallet,
      isUnlocked: () => true,
    });
    coordinator.stop({ clearStore: false });

    expect(useConsistencyStore.getState().isBootstrapping).toBe(false);
    expect(useConsistencyStore.getState().isSyncingHistory).toBe(false);

    // Watch in-flight syncMemoryHistory resolving after lock (`shouldCommit` -> false)
    // must NOT write back to memoryBacking.
    let resolveList!: (value: any) => void;
    const upsertHistory = jest.fn(() => []);
    const setHistoryUpdatedAt = jest.fn();
    const deltaSource = new HistoryDeltaSource({
      getHistory: () => [],
      getHistoryUpdatedAt: () => 0,
      upsertHistory,
      setHistoryUpdatedAt,
    });
    let active = true;
    const pending = deltaSource.syncHistory({
      sessionKey: `${OWNER_LOWER}:${KEYRING_TYPE.WatchAddressKeyring}`,
      address: OWNER_LOWER,
      historyInDb: false,
      openapi: {
        hasNewTxFrom: jest.fn(),
        getAllTxHistory: jest.fn(),
        getTxCount: jest.fn(),
        listTxHistory: jest.fn(
          () =>
            new Promise((resolve) => {
              resolveList = resolve;
            })
        ),
      },
      isBootstrap: true,
      shouldCommit: () => active,
    });

    // Lock happens while request is in flight.
    active = false;
    resolveList({
      history_list: [
        {
          id: '0xpostlock',
          chain: 'eth',
          time_at: Math.floor(Date.now() / 1000),
          sends: [],
          receives: [],
        },
      ],
      token_dict: {},
      project_dict: {},
      cate_dict: {},
    });
    const res = await pending;
    expect(res.unconsumedRows).toEqual([]);
    expect(upsertHistory).not.toHaveBeenCalled();
    expect(setHistoryUpdatedAt).not.toHaveBeenCalled();
  });

  test('protocolFilter allows real-portfolio slugs (blur/looksrare/paraswap/safe) and swapCollateral/swapDebt; ignored scam tx returns false from check', async () => {
    const scope = extractAssetChanges(
      [
        makeTxRow({
          id: '0xswap_coll',
          chain: 'eth',
          cate_id: null,
          project_id: 'aave3',
          tx: {
            name: 'swapCollateral',
            from_addr: OWNER_LOWER,
            status: 1,
          } as any,
          sends: [{ token_id: '0xusdc', amount: 100 } as any],
          receives: [{ token_id: '0xweth', amount: 0.03 } as any],
        }),
        makeTxRow({
          id: '0xswap_debt',
          chain: 'eth',
          cate_id: null,
          project_id: 'aave3',
          tx: { name: 'swapDebt', from_addr: OWNER_LOWER, status: 1 } as any,
          sends: [{ token_id: '0xusdc', amount: 50 } as any],
          receives: [{ token_id: '0xdai', amount: 50 } as any],
        }),
        makeTxRow({
          id: '0xblur_stake',
          chain: 'eth',
          cate_id: null,
          project_id: 'blur',
          tx: { name: 'stake', from_addr: OWNER_LOWER, status: 1 } as any,
        }),
        makeTxRow({
          id: '0xsafe_lock',
          chain: 'eth',
          cate_id: null,
          project_id: 'safe',
          tx: { name: 'lock', from_addr: OWNER_LOWER, status: 1 } as any,
        }),
      ],
      OWNER_LOWER
    );
    expect(scope.projectIds).toEqual(
      expect.arrayContaining(['aave3', 'blur', 'safe'])
    );

    // Ignored scam tx must return `false` from manualCheckHistory so burst retries aren't cancelled.
    mockHistoryDb.syncWithDelta
      .mockResolvedValueOnce({
        address: OWNER_LOWER,
        isInitialSync: false,
        requiresFullRefresh: false,
        newRows: [],
        syncedAt: Date.now(),
      })
      .mockResolvedValueOnce({
        address: OWNER_LOWER,
        isInitialSync: false,
        requiresFullRefresh: false,
        newRows: [
          makeTxRow({
            id: '0xspam_only',
            chain: 'eth',
            is_scam: true,
          }),
        ],
        syncedAt: Date.now(),
      });
    mockHistoryDb.queryRecent.mockResolvedValue([]);
    mockSyncDb.getUpdatedAt.mockResolvedValue(Date.now());

    const wallet = createMockWallet();
    const coordinator = new AssetsConsistencyCoordinator({
      wallet,
      isUnlocked: () => true,
    });
    await coordinator.start({
      address: OWNER,
      type: KEYRING_TYPE.HdKeyring,
      brandName: 'HD',
    });
    const triggered = await coordinator.manualCheckHistory();
    expect(triggered).toBe(false);
    coordinator.stop({ clearStore: true });
  });
});
