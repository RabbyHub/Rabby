/**
 * Chaintable 5 层解耦数据架构唯一公共出口。
 * 外部 UI 页面与调试面板只能从此文件导入，禁止越层直连内部模块。
 */

// 1. Remote 契约（及测试期 Mock 导出，供单测使用）
export { formatChainTableId, parseChainTableId } from './remote/types';
export type {
  BlockEventPayload,
  ChaintableClient,
  ChaintableFunctionMap,
  ChaintableFunctionName,
  ChaintableStreamHandle,
  ChaintableStreamHandlers,
  ChaintableStreamState,
  CreateSubscriptionResult,
  RemoteBlockTableRow,
  RemoteTimeTableRow,
  RemoteTokenKey,
  RemoteTokenPrice,
  RemoteTokenProfile,
  RemoteUserBlockEvent,
  RemoteUserTokenBalance,
  SubscribeFilter,
  TimeEventPayload,
} from './remote/types';
export { MockChaintableClient } from './remote/mock/mockClient';
export type { MockChaintableClientOptions } from './remote/mock/mockClient';

// 2. Sync 同步组件层
export {
  ManualLeaderElection,
  WebLocksLeaderElection,
} from './sync/leaderElection';
export type {
  LeaderElection,
  WriterLeadershipRole,
} from './sync/leaderElection';
export {
  buildFixedTopPriceTables,
  SUPPORTED_BLOCK_CHAINS,
  TOP_100_PRICE_TOKENS,
} from './sync/subscriptionConfig';
export {
  buildSubscribeFilter,
  collectReferencedTokenKeys,
  extractTxIdFromEventData,
  findMissingTokenKeys,
  planSseEventsBatch,
} from './sync/syncRules';
export type { PlannedSseMutation } from './sync/syncRules';
export { SseEventBatcher, TokenBackfillBatcher } from './sync/eventBatcher';
export type {
  SseEventBatcherOptions,
  TokenBackfillBatcherOptions,
} from './sync/eventBatcher';
export {
  DEFAULT_BACKOFF_STEPS_MS,
  ReconnectBackoff,
} from './sync/reconnectBackoff';
export type { ReconnectBackoffOptions } from './sync/reconnectBackoff';
export { DataSyncEngine } from './sync/syncEngine';
export type {
  SyncEngineOptions,
  SyncEngineStatus,
  SyncLogEntry,
} from './sync/syncEngine';

// 3. Storage 本地 4 表数据库层
export {
  makeBalanceKey,
  makeEventKey,
  makeTokenKey,
  nowUnixSec,
} from './storage/schema';
export type {
  DatabaseChangeEvent,
  JoinedUserTokenRow,
  LeaderHandshakeState,
  LeaderSyncPhase,
  StorageBatchApplyResult,
  StorageBatchWrite,
  StorageDatabase,
  StorageReadStore,
  StorageStats,
  StorageTableName,
  TokenPriceRow,
  TokenProfileRow,
  UserBlockEventRow,
  UserTokenBalanceRow,
} from './storage/schema';
export {
  ensureUnixSec,
  EVENT_RETENTION_SECONDS,
  MAX_EVENTS_PER_USER,
  MAX_UNIX_SEC,
  mergePriceRow,
  selectExpiredUserEvents,
  shouldAcceptBalance,
} from './storage/mergeRules';
export { MemoryStorageDatabase } from './storage/memoryDatabase';
export {
  createStorageDatabase,
  DexieStorageDatabase,
} from './storage/dexieDatabase';

// 4. Business 业务数据层
export {
  BusinessDataEngine,
  DISABLED_IDLE_SNAPSHOT,
  INITIAL_LOADING_SNAPSHOT,
} from './business/businessEngine';
export type { BusinessDataEngineOptions } from './business/businessEngine';
export {
  BUSINESS_API_TABLE_DEPS,
  computePrice24hChangeRatio,
  computeTokenDetail,
  computeTokenList,
  computeTokenTotalBalance,
  computeTxHistory,
  executeBusinessQuery,
} from './business/queries';
export {
  buildSubscriptionKey,
  BusinessStateStore,
} from './business/stateStore';
export type {
  ActiveSubscriptionInfo,
  BusinessApiMap,
  BusinessApiName,
  BusinessQuerySnapshot,
  GetTokenDetailParams,
  GetTokenDetailResult,
  GetTokenListParams,
  GetTokenListResult,
  GetTokenTotalBalanceParams,
  GetTokenTotalBalanceResult,
  GetTxHistoryParams,
  GetTxHistoryResult,
  QueryComputeContext,
} from './business/types';

// 5. UI 接入层
export { getChaintableRuntime } from './ui/runtime';
export type {
  ChaintableDebugActions,
  ChaintableRuntime,
  StorageLane,
} from './ui/runtime';
export { useBusinessQuery, useSyncEngineStatus } from './ui/useBusinessQuery';
export type { UseBusinessQueryOptions } from './ui/useBusinessQuery';
