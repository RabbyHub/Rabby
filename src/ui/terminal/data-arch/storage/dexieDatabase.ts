import { Dexie } from 'dexie';
import type { Table } from 'dexie';
import { StorageChangeBus, STORAGE_BROADCAST_CHANNEL } from './changeBus';
import { MemoryStorageDatabase } from './memoryDatabase';
import {
  mergePriceRow,
  normalizeBalanceRow,
  normalizeEventRow,
  normalizePriceRow,
  normalizeProfileRow,
  selectExpiredUserEvents,
  shouldAcceptBalance,
  sortBlockEventsDesc,
} from './mergeRules';
import { makeTokenKey, nowUnixSec } from './schema';
import type {
  DatabaseChangeEvent,
  JoinedUserTokenRow,
  LeaderHandshakeState,
  StorageBatchApplyResult,
  StorageBatchWrite,
  StorageDatabase,
  StorageStats,
  StorageTableName,
  TokenPriceRow,
  TokenProfileRow,
  UserBlockEventRow,
  UserTokenBalanceRow,
} from './schema';

const CHAINTABLE_DB_NAME = 'rabby-chaintable-v1';
const DB_OPEN_TIMEOUT_MS = 10_000;

class ChaintableDexie extends Dexie {
  user_block_event!: Table<UserBlockEventRow, [string, string, string, string]>;
  user_token_balance!: Table<UserTokenBalanceRow, [string, string, string]>;
  token_price!: Table<TokenPriceRow, [string, string]>;
  token_profile!: Table<TokenProfileRow, [string, string]>;

  constructor(dbName: string) {
    super(dbName);
    this.version(1).stores({
      user_block_event:
        '[user_id+chain_id+table_id+event_id], [user_id+block_timestamp], [user_id+chain_id+block_timestamp], [user_id+tx_id]',
      user_token_balance:
        '[user_id+chain_id+token_id], user_id, [user_id+chain_id]',
      token_price: '[chain_id+token_id], chain_id',
      token_profile: '[chain_id+token_id], chain_id',
    });
  }
}

/**
 * 持久化 Dexie 4 表数据库（rabby-chaintable-v1，与旧 rabby-database 彻底隔离）。
 * 内置打开超时与 blocked/versionchange 保护；打开失败时自动降级为隔离内存库并退出跨 Tab 广播。
 */
export class DexieStorageDatabase implements StorageDatabase {
  private readonly dexie: ChaintableDexie;
  private readonly bus: StorageChangeBus;
  private readonly clockSec: () => number;
  private readonly degradeListeners = new Set<() => void>();
  private openPromise: Promise<boolean> | null = null;
  private fallbackMemory: MemoryStorageDatabase | null = null;

  constructor(
    dbName = CHAINTABLE_DB_NAME,
    clockSec: () => number = nowUnixSec
  ) {
    this.dexie = new ChaintableDexie(dbName);
    this.bus = new StorageChangeBus(STORAGE_BROADCAST_CHANNEL);
    this.clockSec = clockSec;

    this.dexie.on('blocked', () => {
      console.warn('[data-arch/storage] Dexie 打开被阻塞，准备降级隔离内存库');
    });
    this.dexie.on('versionchange', () => {
      // 版本变更关闭句柄时同步清掉 openPromise，避免后续误判库已打开
      this.openPromise = null;
      this.dexie.close();
    });
  }

  isDegradedToMemory(): boolean {
    return this.fallbackMemory !== null;
  }

  subscribeDegrade(listener: () => void): () => void {
    this.degradeListeners.add(listener);
    if (this.fallbackMemory) {
      listener();
    }
    return () => {
      this.degradeListeners.delete(listener);
    };
  }

  clearMemoryData(): void {
    this.fallbackMemory?.clearMemoryData();
    this.bus.resetHandshakeState();
  }

  private degradeToMemory(reason: unknown): MemoryStorageDatabase {
    if (!this.fallbackMemory) {
      console.warn('[data-arch/storage] Dexie 降级为隔离内存库:', reason);
      this.bus.disableCrossTab();
      // 复用原 bus 实例，确保已订阅的 BusinessDataEngine 不会断链
      this.fallbackMemory = new MemoryStorageDatabase({
        enableCrossTab: false,
        degraded: true,
        nowSec: this.clockSec,
        bus: this.bus,
      });
      for (const listener of Array.from(this.degradeListeners)) {
        try {
          listener();
        } catch (err) {
          console.error('[data-arch/storage] 降级通知回调异常:', err);
        }
      }
    }
    return this.fallbackMemory;
  }

  /** 懒打开 Dexie（带超时保护，避免 IndexedDB 挂死卡住页面） */
  private async ensureReady(): Promise<boolean> {
    if (this.fallbackMemory) {
      return false;
    }
    if (this.dexie.isOpen()) {
      return true;
    }
    if (!this.openPromise) {
      this.openPromise = new Promise<boolean>((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.openPromise = null;
            this.degradeToMemory('open timeout');
            resolve(false);
          }
        }, DB_OPEN_TIMEOUT_MS);

        this.dexie
          .open()
          .then(() => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(true);
            } else {
              // 超时降级后才完成的 open 必须关闭，防止泄漏句柄
              this.dexie.close();
            }
          })
          .catch((err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              this.openPromise = null;
              this.degradeToMemory(err);
              resolve(false);
            }
          });
      });
    }
    return this.openPromise;
  }

  async queryUserTokenBalances(
    userId: string,
    options?: { chainId?: string; includeZero?: boolean }
  ): Promise<UserTokenBalanceRow[]> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.queryUserTokenBalances(userId, options);
    }
    const owner = userId.toLowerCase();
    const chain = options?.chainId?.toLowerCase();
    const includeZero = Boolean(options?.includeZero);
    const rows = chain
      ? await this.dexie.user_token_balance
          .where('[user_id+chain_id]')
          .equals([owner, chain])
          .toArray()
      : await this.dexie.user_token_balance
          .where('user_id')
          .equals(owner)
          .toArray();
    return includeZero ? rows : rows.filter((row) => row.amount > 0);
  }

  async queryJoinedUserTokens(
    userId: string,
    options?: { chainId?: string; includeZero?: boolean }
  ): Promise<JoinedUserTokenRow[]> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.queryJoinedUserTokens(userId, options);
    }
    const balances = await this.queryUserTokenBalances(userId, options);
    if (!balances.length) {
      return [];
    }
    const keys = balances.map((b) => ({
      chain_id: b.chain_id,
      token_id: b.token_id,
    }));
    const [profiles, prices] = await Promise.all([
      this.queryTokenProfiles(keys),
      this.queryTokenPrices(keys),
    ]);
    return balances.map((balance) => {
      const key = makeTokenKey(balance.chain_id, balance.token_id);
      return {
        balance,
        profile: profiles.get(key),
        price: prices.get(key),
      };
    });
  }

  async queryTokenProfiles(
    keys?: Array<{ chain_id: string; token_id: string }>
  ): Promise<Map<string, TokenProfileRow>> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.queryTokenProfiles(keys);
    }
    const result = new Map<string, TokenProfileRow>();
    if (!keys) {
      const all = await this.dexie.token_profile.toArray();
      for (const row of all) {
        result.set(makeTokenKey(row.chain_id, row.token_id), row);
      }
      return result;
    }
    if (!keys.length) {
      return result;
    }
    const tuples: [string, string][] = keys.map((k) => [
      k.chain_id.toLowerCase(),
      k.token_id.toLowerCase(),
    ]);
    const rows = await this.dexie.token_profile.bulkGet(tuples);
    for (const row of rows) {
      if (row) {
        result.set(makeTokenKey(row.chain_id, row.token_id), row);
      }
    }
    return result;
  }

  async queryTokenPrices(
    keys?: Array<{ chain_id: string; token_id: string }>
  ): Promise<Map<string, TokenPriceRow>> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.queryTokenPrices(keys);
    }
    const result = new Map<string, TokenPriceRow>();
    if (!keys) {
      const all = await this.dexie.token_price.toArray();
      for (const row of all) {
        result.set(makeTokenKey(row.chain_id, row.token_id), row);
      }
      return result;
    }
    if (!keys.length) {
      return result;
    }
    const tuples: [string, string][] = keys.map((k) => [
      k.chain_id.toLowerCase(),
      k.token_id.toLowerCase(),
    ]);
    const rows = await this.dexie.token_price.bulkGet(tuples);
    for (const row of rows) {
      if (row) {
        result.set(makeTokenKey(row.chain_id, row.token_id), row);
      }
    }
    return result;
  }

  async queryUserBlockEvents(
    userId: string,
    options?: { chainId?: string; limit?: number }
  ): Promise<UserBlockEventRow[]> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.queryUserBlockEvents(userId, options);
    }
    const owner = userId.toLowerCase();
    const chain = options?.chainId?.toLowerCase();
    const raw = chain
      ? await this.dexie.user_block_event
          .where('[user_id+chain_id+block_timestamp]')
          .between([owner, chain, Dexie.minKey], [owner, chain, Dexie.maxKey])
          .reverse()
          .toArray()
      : await this.dexie.user_block_event
          .where('[user_id+block_timestamp]')
          .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
          .reverse()
          .toArray();
    const sorted = sortBlockEventsDesc(raw);
    if (typeof options?.limit === 'number' && options.limit > 0) {
      return sorted.slice(0, options.limit);
    }
    return sorted;
  }

  async getStats(userId?: string): Promise<StorageStats> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.getStats(userId);
    }
    if (!userId) {
      const [events, balances, prices, profiles] = await Promise.all([
        this.dexie.user_block_event.count(),
        this.dexie.user_token_balance.count(),
        this.dexie.token_price.count(),
        this.dexie.token_profile.count(),
      ]);
      return {
        user_block_event: events,
        user_token_balance: balances,
        token_price: prices,
        token_profile: profiles,
      };
    }
    const owner = userId.toLowerCase();
    const [events, balances, prices, profiles] = await Promise.all([
      this.dexie.user_block_event
        .where('[user_id+block_timestamp]')
        .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
        .count(),
      this.dexie.user_token_balance
        .where('user_id')
        .equals(owner)
        .filter((row) => row.amount > 0)
        .count(),
      this.dexie.token_price.count(),
      this.dexie.token_profile.count(),
    ]);
    return {
      user_block_event: events,
      user_token_balance: balances,
      token_price: prices,
      token_profile: profiles,
    };
  }

  async applyBatch(write: StorageBatchWrite): Promise<StorageBatchApplyResult> {
    if (!(await this.ensureReady())) {
      return this.fallbackMemory!.applyBatch(write);
    }
    const changedTables = new Set<StorageTableName>();
    const affectedUsers = new Set<string>();
    const affectedChains = new Set<string>();
    const affectedTokenKeys = new Set<string>();
    const writtenCounts: Record<StorageTableName, number> = {
      user_block_event: 0,
      user_token_balance: 0,
      token_price: 0,
      token_profile: 0,
    };
    let ignoredStaleBalances = 0;
    let prunedEvents = 0;

    await this.dexie.transaction(
      'rw',
      [
        this.dexie.user_block_event,
        this.dexie.user_token_balance,
        this.dexie.token_price,
        this.dexie.token_profile,
      ],
      async () => {
        const wipeTarget = (
          write.replaceUserSnapshotFor || write.clearUserData
        )?.toLowerCase();
        if (wipeTarget) {
          affectedUsers.add(wipeTarget);
          await Promise.all([
            this.dexie.user_block_event
              .where('[user_id+block_timestamp]')
              .between([wipeTarget, Dexie.minKey], [wipeTarget, Dexie.maxKey])
              .delete(),
            this.dexie.user_token_balance
              .where('user_id')
              .equals(wipeTarget)
              .delete(),
          ]);
          changedTables.add('user_block_event');
          changedTables.add('user_token_balance');
        }

        if (write.tokenProfiles?.length) {
          const rows = write.tokenProfiles.map(normalizeProfileRow);
          await this.dexie.token_profile.bulkPut(rows);
          writtenCounts.token_profile = rows.length;
          changedTables.add('token_profile');
          for (const row of rows) {
            affectedChains.add(row.chain_id);
            affectedTokenKeys.add(makeTokenKey(row.chain_id, row.token_id));
          }
        }

        if (write.tokenPrices?.length) {
          const normalized = write.tokenPrices.map(normalizePriceRow);
          const keys: [string, string][] = normalized.map((r) => [
            r.chain_id,
            r.token_id,
          ]);
          const existingRows = await this.dexie.token_price.bulkGet(keys);
          // 批次内按主键归并，防止同批重复键乱序覆盖或丢失 price_24h_ago
          const mergedMap = new Map<string, TokenPriceRow>();
          normalized.forEach((row, idx) => {
            const k = makeTokenKey(row.chain_id, row.token_id);
            const baseline = mergedMap.get(k) ?? existingRows[idx];
            const merged = mergePriceRow(baseline, row);
            if (!merged) {
              return;
            }
            mergedMap.set(k, merged);
            affectedChains.add(row.chain_id);
            affectedTokenKeys.add(k);
          });
          if (mergedMap.size > 0) {
            const toPut = Array.from(mergedMap.values());
            await this.dexie.token_price.bulkPut(toPut);
            writtenCounts.token_price = toPut.length;
            changedTables.add('token_price');
          }
        }

        if (write.userTokenBalances?.length) {
          const normalized = write.userTokenBalances.map(normalizeBalanceRow);
          const keys: [string, string, string][] = normalized.map((r) => [
            r.user_id,
            r.chain_id,
            r.token_id,
          ]);
          const existingRows = await this.dexie.user_token_balance.bulkGet(
            keys
          );
          // 批次内按主键归并，保证同批多条不同块高依然严格满足 block_height >=
          const mergedMap = new Map<string, UserTokenBalanceRow>();
          normalized.forEach((row, idx) => {
            const k = `${row.user_id}:${row.chain_id}:${row.token_id}`;
            const baseline = mergedMap.get(k) ?? existingRows[idx];
            if (!shouldAcceptBalance(baseline, row)) {
              ignoredStaleBalances += 1;
              return;
            }
            mergedMap.set(k, row);
            affectedUsers.add(row.user_id);
            affectedChains.add(row.chain_id);
            affectedTokenKeys.add(makeTokenKey(row.chain_id, row.token_id));
          });
          if (mergedMap.size > 0) {
            const toPut = Array.from(mergedMap.values());
            await this.dexie.user_token_balance.bulkPut(toPut);
            writtenCounts.user_token_balance = toPut.length;
            changedTables.add('user_token_balance');
          }
        }

        const touchedEventUsers = new Set<string>();
        if (write.userBlockEvents?.length) {
          const rows = write.userBlockEvents.map(normalizeEventRow);
          await this.dexie.user_block_event.bulkPut(rows);
          writtenCounts.user_block_event = rows.length;
          changedTables.add('user_block_event');
          for (const row of rows) {
            affectedUsers.add(row.user_id);
            affectedChains.add(row.chain_id);
            touchedEventUsers.add(row.user_id);
          }
        }

        // 留存裁剪：保留近 90 天且单地址最多 2000 条
        if (touchedEventUsers.size > 0) {
          const now = this.clockSec();
          for (const owner of touchedEventUsers) {
            const ownerRows = await this.dexie.user_block_event
              .where('[user_id+block_timestamp]')
              .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
              .toArray();
            const expired = selectExpiredUserEvents(ownerRows, now);
            if (expired.length) {
              const delKeys: [
                string,
                string,
                string,
                string
              ][] = expired.map((r) => [
                r.user_id,
                r.chain_id,
                r.table_id,
                r.event_id,
              ]);
              await this.dexie.user_block_event.bulkDelete(delKeys);
              prunedEvents += expired.length;
            }
          }
        }
      }
    );

    // 严格在 IndexedDB 事务提交后再发射变更与广播
    const revision = this.bus.nextRevision();
    this.bus.emitLocalChange(
      revision,
      changedTables,
      affectedUsers,
      affectedChains,
      affectedTokenKeys
    );

    return { revision, writtenCounts, ignoredStaleBalances, prunedEvents };
  }

  publishLeaderHandshake(state: LeaderHandshakeState): void {
    if (this.fallbackMemory) {
      this.fallbackMemory.publishLeaderHandshake(state);
      return;
    }
    this.bus.publishLeaderHandshake(state);
  }

  requestLeaderHandshake(): void {
    if (this.fallbackMemory) {
      this.fallbackMemory.requestLeaderHandshake();
      return;
    }
    this.bus.requestLeaderHandshake();
  }

  subscribeChanges(listener: (event: DatabaseChangeEvent) => void): () => void {
    if (this.fallbackMemory) {
      return this.fallbackMemory.subscribeChanges(listener);
    }
    return this.bus.subscribeChanges(listener);
  }

  subscribeLeaderHandshake(
    listener: (state: LeaderHandshakeState) => void
  ): () => void {
    if (this.fallbackMemory) {
      return this.fallbackMemory.subscribeLeaderHandshake(listener);
    }
    return this.bus.subscribeLeaderHandshake(listener);
  }

  dispose(): void {
    this.degradeListeners.clear();
    this.fallbackMemory?.dispose();
    this.bus.dispose();
    this.dexie.close();
  }
}

export const createStorageDatabase = (
  options: { preferMemory?: boolean; dbName?: string } = {}
): StorageDatabase => {
  if (options.preferMemory || typeof indexedDB === 'undefined') {
    return new MemoryStorageDatabase();
  }
  return new DexieStorageDatabase(options.dbName);
};
