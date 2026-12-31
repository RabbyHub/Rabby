import type { Account } from '@/background/service/preference';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { isSupportDBAccount } from '@/utils/account';
import { findChain, findChainByEnum } from '@/utils/chain';
import { BusinessDataEngine } from '../business/businessEngine';
import type { ActiveSubscriptionInfo } from '../business/types';
import { MockChaintableClient } from '../remote/mock/mockClient';
import { createStorageDatabase } from '../storage/dexieDatabase';
import { MemoryStorageDatabase } from '../storage/memoryDatabase';
import type { StorageDatabase, StorageStats } from '../storage/schema';
import {
  ManualLeaderElection,
  WebLocksLeaderElection,
} from '../sync/leaderElection';
import { DataSyncEngine } from '../sync/syncEngine';

/**
 * 唯一依赖注入装配根（UI 接入层）：
 * - 统一装配 Remote -> Sync -> Storage -> Business，各层互不 new 彼此实现；
 * - 正常持久化账号走 Dexie + Web Locks，Watch 等非持久化账号自动分流至隔离内存库；
 * - 注册进程级完整三态锁屏守卫（isInitialized && isBooted && isUnlocked），0ms 清空状态；
 * - 对外提供受控调试入口供 ChaintableLabPanel 使用，禁止页面越层直连 MockClient。
 */

export type StorageLane = 'dexie' | 'memory';

interface PipelineSlot {
  database: StorageDatabase;
  syncEngine: DataSyncEngine;
  businessEngine: BusinessDataEngine;
}

export interface ChaintableDebugActions {
  simulateSwap: (address: string) => void;
  simulateReceiveNewToken: (address: string) => void;
  simulatePriceTick: () => void;
  simulateDisconnectWithMissedBlock: (address: string) => void;
  resetMockData: (address: string, account?: Account | null) => Promise<void>;
  resync: (account?: Account | null) => Promise<void>;
  refreshPricesByTtl: (account?: Account | null) => Promise<void>;
  getDbStats: (
    address?: string,
    account?: Account | null
  ) => Promise<StorageStats>;
  getActiveSubscriptions: (
    account?: Account | null
  ) => ActiveSubscriptionInfo[];
}

export interface ChaintableRuntime {
  resolveLane: (account?: Account | null) => StorageLane;
  activateAccount: (account?: Account | null) => Promise<void>;
  resync: (account?: Account | null) => Promise<void>;
  lockAll: () => void;
  getBusinessEngine: (account?: Account | null) => BusinessDataEngine;
  getSyncEngine: (account?: Account | null) => DataSyncEngine;
  getDatabase: (account?: Account | null) => StorageDatabase;
  debug: ChaintableDebugActions;
}

const isWalletSessionUnlocked = (): boolean => {
  const s = useWalletStatusStore.getState();
  return Boolean(s.isInitialized && s.isBooted && s.isUnlocked);
};

const isSupportedRabbyChain = (chainId: string): boolean => {
  const chain = findChain({ serverId: chainId });
  return Boolean(findChainByEnum(chain?.enum));
};

let runtimeSingleton: ChaintableRuntime | null = null;
let lockGuardRegistered = false;

const createPipelineSlot = (
  client: MockChaintableClient,
  lane: StorageLane
): PipelineSlot => {
  const database: StorageDatabase =
    lane === 'dexie'
      ? createStorageDatabase({ preferMemory: false })
      : new MemoryStorageDatabase({ enableCrossTab: false });

  const leaderElection =
    lane === 'dexie'
      ? new WebLocksLeaderElection()
      : new ManualLeaderElection('leader');

  const syncEngine = new DataSyncEngine({
    client,
    database,
    leaderElection,
    isSessionUnlocked: isWalletSessionUnlocked,
  });

  const businessEngine = new BusinessDataEngine({
    readStore: database,
    recomputeCoalesceMs: 50,
    unsubscribeGraceMs: 100,
    isValidChain: isSupportedRabbyChain,
    isSessionUnlocked: isWalletSessionUnlocked,
    onActiveCountChange: (count) => {
      // 切离 /assets 且退订宽限期归零后主动停流释放 Web Lock，并清 Watch 内存通道
      if (count === 0) {
        syncEngine.lock();
        if (lane === 'memory') {
          database.clearMemoryData();
        }
      }
    },
  });

  return { database, syncEngine, businessEngine };
};

export const getChaintableRuntime = (): ChaintableRuntime => {
  if (runtimeSingleton) {
    return runtimeSingleton;
  }

  // 后续接真实 Chaintable 后端时，只需替换这一行实例化并删除 remote/mock/
  const client = new MockChaintableClient();
  const dexieSlot = createPipelineSlot(client, 'dexie');
  const memorySlot = createPipelineSlot(client, 'memory');
  let activeLane: StorageLane = 'dexie';

  const resolveLane = (account?: Account | null): StorageLane => {
    if (!account) {
      return activeLane;
    }
    return isSupportDBAccount(account) ? 'dexie' : 'memory';
  };

  const getSlot = (lane: StorageLane): PipelineSlot =>
    lane === 'dexie' ? dexieSlot : memorySlot;

  const lockAll = () => {
    dexieSlot.syncEngine.lock();
    dexieSlot.businessEngine.clearMemoryState();
    dexieSlot.database.clearMemoryData();
    memorySlot.syncEngine.lock();
    memorySlot.businessEngine.clearMemoryState();
    memorySlot.database.clearMemoryData();
  };

  const activateAccount = async (account?: Account | null): Promise<void> => {
    if (!account?.address || !isWalletSessionUnlocked()) {
      lockAll();
      return;
    }
    const nextLane = resolveLane(account);
    const otherLane: StorageLane = nextLane === 'dexie' ? 'memory' : 'dexie';
    activeLane = nextLane;

    // 停掉另一条隔离管道，确保同一时刻仅有当前账号所属管道运行；切离内存通道时立即清 RAM
    const other = getSlot(otherLane);
    if (other.syncEngine.getStatus().activeAddress || otherLane === 'memory') {
      other.syncEngine.lock();
      other.businessEngine.clearMemoryState();
      if (otherLane === 'memory') {
        other.database.clearMemoryData();
      }
    }

    const target = getSlot(nextLane);
    const prevAddr = target.syncEngine.getStatus().activeAddress;
    const nextAddr = account.address.toLowerCase();
    // Watch 等非持久化账号切换地址时，立即清空上一地址内存表数据防残留
    if (nextLane === 'memory' && prevAddr && prevAddr !== nextAddr) {
      target.businessEngine.clearMemoryState();
      target.database.clearMemoryData();
    }

    await target.syncEngine.setActiveAddress(account.address);
  };

  const resync = (account?: Account | null) =>
    getSlot(resolveLane(account)).syncEngine.resync();

  const runtime: ChaintableRuntime = {
    resolveLane,
    activateAccount,
    resync,
    lockAll,
    getBusinessEngine: (account) =>
      getSlot(resolveLane(account)).businessEngine,
    getSyncEngine: (account) => getSlot(resolveLane(account)).syncEngine,
    getDatabase: (account) => getSlot(resolveLane(account)).database,
    debug: {
      simulateSwap: (address) => {
        client.simulateSwap(address);
      },
      simulateReceiveNewToken: (address) => {
        client.simulateReceiveNewToken(address);
      },
      simulatePriceTick: () => {
        client.simulatePriceTick();
      },
      simulateDisconnectWithMissedBlock: (address) => {
        client.simulateDisconnectWithMissedBlock(address);
      },
      resetMockData: async (address, account) => {
        client.resetLedger(address);
        await getSlot(resolveLane(account)).syncEngine.resync();
      },
      resync,
      refreshPricesByTtl: (account) =>
        getSlot(resolveLane(account)).syncEngine.refreshPricesByTtl(),
      getDbStats: (address, account) =>
        getSlot(resolveLane(account)).database.getStats(address),
      getActiveSubscriptions: (account) =>
        getSlot(resolveLane(account)).businessEngine.getActiveSubscriptions(),
    },
  };

  if (!lockGuardRegistered) {
    lockGuardRegistered = true;
    // 进程级完整三态守卫：即使 AssetsPage 未挂载，锁屏或重置密码也 0ms 断开 SSE 并清内存
    useWalletStatusStore.subscribe((state, prev) => {
      const wasUnlocked =
        prev.isInitialized && prev.isBooted && prev.isUnlocked;
      const isNowUnlocked =
        state.isInitialized && state.isBooted && state.isUnlocked;
      if (wasUnlocked && !isNowUnlocked) {
        runtime.lockAll();
      }
    });
  }

  runtimeSingleton = runtime;
  return runtime;
};
