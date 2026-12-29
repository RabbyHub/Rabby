import { StorageChangeBus, STORAGE_BROADCAST_CHANNEL } from './changeBus';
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
import {
  makeBalanceKey,
  makeEventKey,
  makeTokenKey,
  nowUnixSec,
} from './schema';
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

/**
 * 内存版 4 表数据库（用于单测、非持久化账号与 Dexie 打开失败降级兜底）。
 * 复用 mergeRules.ts，与持久化 Dexie 保持完全一致的写入与裁剪语义。
 */
export class MemoryStorageDatabase implements StorageDatabase {
  private readonly events = new Map<string, UserBlockEventRow>();
  private readonly balances = new Map<string, UserTokenBalanceRow>();
  private readonly prices = new Map<string, TokenPriceRow>();
  private readonly profiles = new Map<string, TokenProfileRow>();
  private readonly bus: StorageChangeBus;
  private readonly ownsBus: boolean;
  private readonly degraded: boolean;
  private readonly clockSec: () => number;

  constructor(
    options: {
      enableCrossTab?: boolean;
      degraded?: boolean;
      nowSec?: () => number;
      /** 可选外部共享总线（Dexie 降级时传入原总线，保证既有订阅不断链） */
      bus?: StorageChangeBus;
    } = {}
  ) {
    this.degraded = Boolean(options.degraded);
    this.clockSec = options.nowSec ?? nowUnixSec;
    if (options.bus) {
      this.bus = options.bus;
      this.ownsBus = false;
    } else {
      this.bus = new StorageChangeBus(
        options.enableCrossTab && !this.degraded
          ? STORAGE_BROADCAST_CHANNEL
          : undefined
      );
      this.ownsBus = true;
    }
  }

  isDegradedToMemory(): boolean {
    return this.degraded;
  }

  subscribeDegrade(_listener: () => void): () => void {
    return () => undefined;
  }

  clearMemoryData(): void {
    this.events.clear();
    this.balances.clear();
    this.prices.clear();
    this.profiles.clear();
    this.bus.resetHandshakeState();
  }

  async queryUserTokenBalances(
    userId: string,
    options?: { chainId?: string; includeZero?: boolean }
  ): Promise<UserTokenBalanceRow[]> {
    const owner = userId.toLowerCase();
    const chain = options?.chainId?.toLowerCase();
    const includeZero = Boolean(options?.includeZero);
    const out: UserTokenBalanceRow[] = [];
    for (const row of this.balances.values()) {
      if (row.user_id !== owner) continue;
      if (chain && row.chain_id !== chain) continue;
      if (!includeZero && !(row.amount > 0)) continue;
      out.push({ ...row });
    }
    return out;
  }

  async queryJoinedUserTokens(
    userId: string,
    options?: { chainId?: string; includeZero?: boolean }
  ): Promise<JoinedUserTokenRow[]> {
    const balances = await this.queryUserTokenBalances(userId, options);
    return balances.map((balance) => {
      const key = makeTokenKey(balance.chain_id, balance.token_id);
      const profile = this.profiles.get(key);
      const price = this.prices.get(key);
      return {
        balance,
        profile: profile ? { ...profile } : undefined,
        price: price ? { ...price } : undefined,
      };
    });
  }

  async queryTokenProfiles(
    keys?: Array<{ chain_id: string; token_id: string }>
  ): Promise<Map<string, TokenProfileRow>> {
    const result = new Map<string, TokenProfileRow>();
    if (!keys) {
      for (const [k, row] of this.profiles.entries()) {
        result.set(k, { ...row });
      }
      return result;
    }
    for (const item of keys) {
      const k = makeTokenKey(item.chain_id, item.token_id);
      const found = this.profiles.get(k);
      if (found) {
        result.set(k, { ...found });
      }
    }
    return result;
  }

  async queryTokenPrices(
    keys?: Array<{ chain_id: string; token_id: string }>
  ): Promise<Map<string, TokenPriceRow>> {
    const result = new Map<string, TokenPriceRow>();
    if (!keys) {
      for (const [k, row] of this.prices.entries()) {
        result.set(k, { ...row });
      }
      return result;
    }
    for (const item of keys) {
      const k = makeTokenKey(item.chain_id, item.token_id);
      const found = this.prices.get(k);
      if (found) {
        result.set(k, { ...found });
      }
    }
    return result;
  }

  async queryUserBlockEvents(
    userId: string,
    options?: { chainId?: string; limit?: number }
  ): Promise<UserBlockEventRow[]> {
    const owner = userId.toLowerCase();
    const chain = options?.chainId?.toLowerCase();
    const matched: UserBlockEventRow[] = [];
    for (const row of this.events.values()) {
      if (row.user_id !== owner) continue;
      if (chain && row.chain_id !== chain) continue;
      matched.push({ ...row, event_data: { ...row.event_data } });
    }
    const sorted = sortBlockEventsDesc(matched);
    if (typeof options?.limit === 'number' && options.limit > 0) {
      return sorted.slice(0, options.limit);
    }
    return sorted;
  }

  async getStats(userId?: string): Promise<StorageStats> {
    if (!userId) {
      return {
        user_block_event: this.events.size,
        user_token_balance: this.balances.size,
        token_price: this.prices.size,
        token_profile: this.profiles.size,
      };
    }
    const owner = userId.toLowerCase();
    let eventCount = 0;
    let balanceCount = 0;
    for (const row of this.events.values()) {
      if (row.user_id === owner) eventCount += 1;
    }
    for (const row of this.balances.values()) {
      if (row.user_id === owner && row.amount > 0) balanceCount += 1;
    }
    return {
      user_block_event: eventCount,
      user_token_balance: balanceCount,
      token_price: this.prices.size,
      token_profile: this.profiles.size,
    };
  }

  async applyBatch(write: StorageBatchWrite): Promise<StorageBatchApplyResult> {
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

    // 整批快照替换或显式清空时，先清除该用户的两张用户表旧行（消灭离线卖空僵尸币）
    const wipeTarget = (
      write.replaceUserSnapshotFor || write.clearUserData
    )?.toLowerCase();
    if (wipeTarget) {
      affectedUsers.add(wipeTarget);
      for (const [k, v] of this.balances.entries()) {
        if (v.user_id === wipeTarget) {
          this.balances.delete(k);
          changedTables.add('user_token_balance');
        }
      }
      for (const [k, v] of this.events.entries()) {
        if (v.user_id === wipeTarget) {
          this.events.delete(k);
          changedTables.add('user_block_event');
        }
      }
    }

    if (write.tokenProfiles?.length) {
      for (const raw of write.tokenProfiles) {
        const row = normalizeProfileRow(raw);
        const key = makeTokenKey(row.chain_id, row.token_id);
        this.profiles.set(key, row);
        writtenCounts.token_profile += 1;
        changedTables.add('token_profile');
        affectedChains.add(row.chain_id);
        affectedTokenKeys.add(key);
      }
    }

    if (write.tokenPrices?.length) {
      for (const raw of write.tokenPrices) {
        const row = normalizePriceRow(raw);
        const key = makeTokenKey(row.chain_id, row.token_id);
        const merged = mergePriceRow(this.prices.get(key), row);
        if (!merged) {
          continue;
        }
        this.prices.set(key, merged);
        writtenCounts.token_price += 1;
        changedTables.add('token_price');
        affectedChains.add(row.chain_id);
        affectedTokenKeys.add(key);
      }
    }

    if (write.userTokenBalances?.length) {
      for (const raw of write.userTokenBalances) {
        const row = normalizeBalanceRow(raw);
        const key = makeBalanceKey(row.user_id, row.chain_id, row.token_id);
        const existing = this.balances.get(key);
        if (!shouldAcceptBalance(existing, row)) {
          ignoredStaleBalances += 1;
          continue;
        }
        this.balances.set(key, row);
        writtenCounts.user_token_balance += 1;
        changedTables.add('user_token_balance');
        affectedUsers.add(row.user_id);
        affectedChains.add(row.chain_id);
        affectedTokenKeys.add(makeTokenKey(row.chain_id, row.token_id));
      }
    }

    const touchedEventUsers = new Set<string>();
    if (write.userBlockEvents?.length) {
      for (const raw of write.userBlockEvents) {
        const row = normalizeEventRow(raw);
        const key = makeEventKey(
          row.user_id,
          row.chain_id,
          row.table_id,
          row.event_id
        );
        this.events.set(key, row);
        writtenCounts.user_block_event += 1;
        changedTables.add('user_block_event');
        affectedUsers.add(row.user_id);
        affectedChains.add(row.chain_id);
        touchedEventUsers.add(row.user_id);
      }
    }

    // 留存上限裁剪：保留近 90 天且单用户最多 2000 条
    if (touchedEventUsers.size > 0) {
      const now = this.clockSec();
      for (const owner of touchedEventUsers) {
        const ownerRows: UserBlockEventRow[] = [];
        for (const row of this.events.values()) {
          if (row.user_id === owner) {
            ownerRows.push(row);
          }
        }
        const expired = selectExpiredUserEvents(ownerRows, now);
        for (const row of expired) {
          this.events.delete(
            makeEventKey(row.user_id, row.chain_id, row.table_id, row.event_id)
          );
          prunedEvents += 1;
        }
      }
    }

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
    this.bus.publishLeaderHandshake(state);
  }

  requestLeaderHandshake(): void {
    this.bus.requestLeaderHandshake();
  }

  subscribeChanges(listener: (event: DatabaseChangeEvent) => void): () => void {
    return this.bus.subscribeChanges(listener);
  }

  subscribeLeaderHandshake(
    listener: (state: LeaderHandshakeState) => void
  ): () => void {
    return this.bus.subscribeLeaderHandshake(listener);
  }

  dispose(): void {
    this.clearMemoryData();
    if (this.ownsBus) {
      this.bus.dispose();
    }
  }
}
