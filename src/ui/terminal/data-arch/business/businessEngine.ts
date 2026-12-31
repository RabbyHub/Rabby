import type {
  DatabaseChangeEvent,
  StorageReadStore,
  StorageTableName,
} from '../storage/schema';
import { BUSINESS_API_TABLE_DEPS, executeBusinessQuery } from './queries';
import {
  buildSubscriptionKey,
  BusinessStateStore,
  DISABLED_IDLE_SNAPSHOT,
  INITIAL_LOADING_SNAPSHOT,
} from './stateStore';
import type {
  ActiveSubscriptionInfo,
  BusinessApiMap,
  BusinessApiName,
  BusinessQuerySnapshot,
  QueryComputeContext,
} from './types';

const SHARED_PUBLIC_TABLES = new Set<StorageTableName>([
  'token_price',
  'token_profile',
]);

export interface BusinessDataEngineOptions {
  readStore: StorageReadStore;
  /** 变更合并微批窗口（毫秒），默认 50ms */
  recomputeCoalesceMs?: number;
  /** 退订归零防抖宽限期（毫秒），默认 100ms */
  unsubscribeGraceMs?: number;
  /** 外部注入链校验函数 */
  isValidChain?: (chainId: string) => boolean;
  /** 外部锁屏三态校验函数 */
  isSessionUnlocked?: () => boolean;
  /** 活跃订阅总数变化回调（用于在归零时通知释放 Web Lock） */
  onActiveCountChange?: (activeCount: number) => void;
}

/**
 * 业务数据层核心薄协调器（零 React / 零 Redux / 零 i18n，与 sync/ 零互引）。
 * 监听 StorageReadStore 变更 -> 50ms 微批合并 + 同键单飞重算 -> 指纹 Diff 写回纯内存 stateStore。
 */
export class BusinessDataEngine {
  private readonly store: StorageReadStore;
  private readonly stateStore: BusinessStateStore;
  private readonly recomputeCoalesceMs: number;
  private readonly computeCtx: QueryComputeContext;
  private readonly isSessionUnlocked: () => boolean;

  private readonly pendingKeys = new Set<string>();
  private readonly inFlightPromises = new Set<Promise<void>>();
  private unsubscribeDb: (() => void) | null = null;
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionEpoch = 0;
  private disposed = false;

  constructor(options: BusinessDataEngineOptions) {
    this.store = options.readStore;
    this.recomputeCoalesceMs = options.recomputeCoalesceMs ?? 50;
    this.computeCtx = { isValidChain: options.isValidChain };
    this.isSessionUnlocked = options.isSessionUnlocked ?? (() => true);
    this.stateStore = new BusinessStateStore({
      unsubscribeGraceMs: options.unsubscribeGraceMs ?? 100,
      onActiveCountChange: options.onActiveCountChange,
    });

    this.unsubscribeDb = this.store.subscribeChanges((event) => {
      this.handleDatabaseChange(event);
    });
  }

  buildKey<K extends BusinessApiName>(
    apiName: K,
    params: BusinessApiMap[K]['params']
  ): string {
    return buildSubscriptionKey(apiName, params);
  }

  getSnapshot<K extends BusinessApiName>(
    apiName: K,
    params: BusinessApiMap[K]['params']
  ): BusinessQuerySnapshot<K> {
    if (!this.isSessionUnlocked()) {
      return INITIAL_LOADING_SNAPSHOT as BusinessQuerySnapshot<K>;
    }
    return this.stateStore.getSnapshot(apiName, params);
  }

  /** UI 唯一消费动作：注册业务接口订阅，返回取消订阅函数 */
  subscribe<K extends BusinessApiName>(
    apiName: K,
    params: BusinessApiMap[K]['params'],
    listener: (snapshot: BusinessQuerySnapshot<K>) => void
  ): () => void {
    if (this.disposed) {
      return () => undefined;
    }
    const { key, shouldCompute } = this.stateStore.addSubscriber(
      apiName,
      params,
      BUSINESS_API_TABLE_DEPS[apiName],
      listener
    );

    if (shouldCompute && this.isSessionUnlocked()) {
      void this.recomputeKey(key);
    }

    return () => {
      this.stateStore.removeSubscriber(key, listener);
    };
  }

  /** 一次性查询（用于单测或独立诊断，严格遵循锁屏 fail-closed 护栏） */
  async queryOnce<K extends BusinessApiName>(
    apiName: K,
    params: BusinessApiMap[K]['params']
  ): Promise<BusinessApiMap[K]['result']> {
    if (!this.isSessionUnlocked()) {
      throw new Error('[data-arch/business] 会话已锁定，拒绝读取业务数据');
    }
    return executeBusinessQuery(this.store, apiName, params, this.computeCtx);
  }

  /** 锁屏/重置密码 0ms 清空全部内存结果并作废所有在途读取 */
  clearMemoryState(): void {
    this.sessionEpoch += 1;
    this.pendingKeys.clear();
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    this.stateStore.clearMemoryState();
  }

  getActiveSubscriptions(): ActiveSubscriptionInfo[] {
    return this.stateStore.getActiveSubscriptions();
  }

  /** 等待所有待合并与在途重算完成（供单测稳定断言） */
  async flush(): Promise<void> {
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
      this.drainPendingKeys();
    }
    while (this.inFlightPromises.size > 0) {
      await Promise.all(Array.from(this.inFlightPromises));
    }
  }

  private handleDatabaseChange(event: DatabaseChangeEvent): void {
    if (
      this.disposed ||
      !this.isSessionUnlocked() ||
      this.stateStore.getActiveCount() === 0
    ) {
      return;
    }

    const changedTables = new Set(event.tables);
    const affectedUsers = new Set(
      event.affectedUsers.map((u) => u.toLowerCase())
    );
    const touchedPublic = event.tables.some((t) => SHARED_PUBLIC_TABLES.has(t));

    let matched = false;
    for (const entry of this.stateStore.getAllEntries()) {
      if (entry.listeners.size === 0) {
        continue;
      }
      const tableHit = entry.dependsOn.some((dep) => changedTables.has(dep));
      if (!tableHit) {
        continue;
      }
      const userHit =
        touchedPublic ||
        affectedUsers.size === 0 ||
        affectedUsers.has(entry.address);
      if (!userHit) {
        continue;
      }
      this.pendingKeys.add(entry.key);
      matched = true;
    }

    if (!matched) {
      return;
    }

    if (this.recomputeCoalesceMs <= 0) {
      this.drainPendingKeys();
      return;
    }
    if (!this.coalesceTimer) {
      this.coalesceTimer = setTimeout(() => {
        this.coalesceTimer = null;
        this.drainPendingKeys();
      }, this.recomputeCoalesceMs);
    }
  }

  private drainPendingKeys(): void {
    const keys = Array.from(this.pendingKeys);
    this.pendingKeys.clear();
    for (const key of keys) {
      void this.recomputeKey(key);
    }
  }

  private recomputeKey(key: string): Promise<void> {
    const entry = this.stateStore.getEntry(key);
    if (!entry || this.disposed || !this.isSessionUnlocked()) {
      return Promise.resolve();
    }

    // 同键单飞：若当前正在计算，仅标记需要补跑 1 次，绝不并发踩踏
    if (entry.inFlight) {
      entry.rerunPending = true;
      return Promise.resolve();
    }

    entry.inFlight = true;
    const seq = ++entry.computeSeq;
    const epoch = this.sessionEpoch;

    const task = (async () => {
      try {
        const result = await executeBusinessQuery(
          this.store,
          entry.apiName,
          entry.params,
          this.computeCtx
        );
        if (
          this.disposed ||
          this.sessionEpoch !== epoch ||
          !this.isSessionUnlocked() ||
          entry.computeSeq !== seq ||
          this.stateStore.getEntry(key) !== entry
        ) {
          return;
        }
        this.stateStore.commitResult(key, result);
      } catch (err) {
        if (
          this.disposed ||
          this.sessionEpoch !== epoch ||
          !this.isSessionUnlocked() ||
          entry.computeSeq !== seq ||
          this.stateStore.getEntry(key) !== entry
        ) {
          return;
        }
        const error = err instanceof Error ? err : new Error(String(err));
        this.stateStore.commitError(key, error);
      } finally {
        // 仅当仍是当前代际与同序号任务时才释放 inFlight，防止旧任务误清后续任务锁
        const isCurrentTask =
          this.sessionEpoch === epoch &&
          entry.computeSeq === seq &&
          this.stateStore.getEntry(key) === entry;
        if (isCurrentTask) {
          entry.inFlight = false;
          if (
            entry.rerunPending &&
            !this.disposed &&
            this.isSessionUnlocked()
          ) {
            entry.rerunPending = false;
            void this.recomputeKey(key);
          }
        }
      }
    })();

    this.inFlightPromises.add(task);
    void task.finally(() => {
      this.inFlightPromises.delete(task);
    });
    return task;
  }

  dispose(): void {
    this.disposed = true;
    this.sessionEpoch += 1;
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    this.unsubscribeDb?.();
    this.unsubscribeDb = null;
    this.pendingKeys.clear();
    this.stateStore.dispose();
  }
}

export { DISABLED_IDLE_SNAPSHOT, INITIAL_LOADING_SNAPSHOT };
