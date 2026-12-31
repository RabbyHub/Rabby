/**
 * 本地 4 张表 Schema 与读写分离接口定义。
 * 所有表均带有 refreshed_at，且全表时间字段严格统一为 Unix 秒。
 */

export type StorageTableName =
  | 'user_block_event'
  | 'user_token_balance'
  | 'token_price'
  | 'token_profile';

/** 1. 用户区块事件表（主键：[user_id, chain_id, table_id, event_id]） */
export interface UserBlockEventRow {
  user_id: string;
  chain_id: string;
  table_id: string;
  event_id: string;
  tx_id: string;
  event_data: Record<string, unknown>;
  block_id: string;
  block_height: number;
  block_timestamp: number; // Unix 秒
  refreshed_at: number; // Unix 秒
}

/** 2. 用户代币余额表（主键：[user_id, chain_id, token_id]） */
export interface UserTokenBalanceRow {
  user_id: string;
  chain_id: string;
  token_id: string;
  amount: number;
  raw_amount?: string;
  block_id: string;
  block_height: number;
  block_timestamp: number; // Unix 秒
  refreshed_at: number; // Unix 秒
}

/** 3. 公共币价表（主键：[chain_id, token_id]） */
export interface TokenPriceRow {
  chain_id: string;
  token_id: string;
  price: number;
  price_24h_ago?: number;
  time_at: number; // Unix 秒
  refreshed_at: number; // Unix 秒
}

/** 4. 公共币种资料表（主键：[chain_id, token_id]） */
export interface TokenProfileRow {
  chain_id: string;
  token_id: string;
  name: string;
  symbol: string;
  logo: string;
  decimals: number;
  is_core: boolean;
  is_verified: boolean;
  is_suspicious: boolean;
  protocol_id?: string;
  refreshed_at: number; // Unix 秒
}

export interface StorageBatchWrite {
  userBlockEvents?: UserBlockEventRow[];
  userTokenBalances?: UserTokenBalanceRow[];
  tokenPrices?: TokenPriceRow[];
  tokenProfiles?: TokenProfileRow[];
  /** 按指定用户整批替换余额与区块事件（用于冷启动与断线重初始化，清掉离线卖空僵尸币） */
  replaceUserSnapshotFor?: string;
  /** 仅清空指定用户的两张用户表 */
  clearUserData?: string;
}

export interface StorageBatchApplyResult {
  revision: number;
  writtenCounts: Record<StorageTableName, number>;
  ignoredStaleBalances: number;
  prunedEvents: number;
}

export interface DatabaseChangeEvent {
  revision: number;
  timestamp: number; // Unix 秒
  tables: StorageTableName[];
  affectedUsers: string[];
  affectedChains: string[];
  affectedTokenKeys: string[];
  source: 'local' | 'cross_tab';
}

export type LeaderSyncPhase =
  | 'idle'
  | 'initializing'
  | 'ready'
  | 'reconnecting';

/** 跨 Tab Leader 握手状态（帮助 Follower 区分“正在初始化”与“确实为空”） */
export interface LeaderHandshakeState {
  address: string | null;
  phase: LeaderSyncPhase;
  epoch: number;
  updatedAt: number; // Unix 秒
}

export interface JoinedUserTokenRow {
  balance: UserTokenBalanceRow;
  profile?: TokenProfileRow;
  price?: TokenPriceRow;
}

export interface StorageStats {
  user_block_event: number;
  user_token_balance: number;
  token_price: number;
  token_profile: number;
}

/** 只读存储接口（仅暴露给 business/ 层，物理禁止业务层写库） */
export interface StorageReadStore {
  queryUserTokenBalances(
    userId: string,
    options?: { chainId?: string; includeZero?: boolean }
  ): Promise<UserTokenBalanceRow[]>;

  queryJoinedUserTokens(
    userId: string,
    options?: { chainId?: string; includeZero?: boolean }
  ): Promise<JoinedUserTokenRow[]>;

  queryTokenProfiles(
    keys?: Array<{ chain_id: string; token_id: string }>
  ): Promise<Map<string, TokenProfileRow>>;

  queryTokenPrices(
    keys?: Array<{ chain_id: string; token_id: string }>
  ): Promise<Map<string, TokenPriceRow>>;

  queryUserBlockEvents(
    userId: string,
    options?: { chainId?: string; limit?: number }
  ): Promise<UserBlockEventRow[]>;

  getStats(userId?: string): Promise<StorageStats>;

  subscribeChanges(listener: (event: DatabaseChangeEvent) => void): () => void;

  subscribeLeaderHandshake(
    listener: (state: LeaderHandshakeState) => void
  ): () => void;

  requestLeaderHandshake(): void;
}

/** 完整存储接口（含单事务写入与 Leader 状态广播，仅暴露给 sync/ 唯一写入者） */
export interface StorageDatabase extends StorageReadStore {
  applyBatch(write: StorageBatchWrite): Promise<StorageBatchApplyResult>;

  publishLeaderHandshake(state: LeaderHandshakeState): void;

  /** 是否已降级为隔离内存库（降级后应退出跨 Tab 选举防裂脑） */
  isDegradedToMemory(): boolean;

  /** 订阅 Dexie 降级事件，便于同步引擎立刻退出跨 Tab Web Locks 选举 */
  subscribeDegrade(listener: () => void): () => void;

  /** 清空内存驻留数据与握手缓存（用于锁屏、切号及内存管道回收） */
  clearMemoryData(): void;

  dispose(): void;
}

export const nowUnixSec = (): number => Math.floor(Date.now() / 1000);

export const makeTokenKey = (chainId: string, tokenId: string): string =>
  `${chainId.toLowerCase()}:${tokenId.toLowerCase()}`;

export const makeBalanceKey = (
  userId: string,
  chainId: string,
  tokenId: string
): string =>
  `${userId.toLowerCase()}:${chainId.toLowerCase()}:${tokenId.toLowerCase()}`;

export const makeEventKey = (
  userId: string,
  chainId: string,
  tableId: string,
  eventId: string
): string =>
  `${userId.toLowerCase()}:${chainId.toLowerCase()}:${tableId}:${eventId}`;
