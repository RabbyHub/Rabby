import { nowUnixSec } from '../storage/schema';
import type { StorageTableName } from '../storage/schema';
import type {
  ActiveSubscriptionInfo,
  BusinessApiMap,
  BusinessApiName,
  BusinessQuerySnapshot,
} from './types';

/**
 * 业务数据层状态存储：统一管理「订阅状态」与「纯内存结果状态」。
 * - 不可变快照引用：结果指纹不变时保留原引用，防止 React 19 无效重渲染；
 * - 100ms 退订宽限期：抵御 StrictMode 双挂载与快速切 Tab 抖动；
 * - 锁屏 0ms 秒清：clearMemoryState() 立即清空内存不走宽限期。
 */

export const INITIAL_LOADING_SNAPSHOT: BusinessQuerySnapshot<BusinessApiName> = Object.freeze(
  {
    data: undefined,
    isLoading: true,
    error: null,
    revision: 0,
    computedAt: 0,
  }
);

export const DISABLED_IDLE_SNAPSHOT: BusinessQuerySnapshot<BusinessApiName> = Object.freeze(
  {
    data: undefined,
    isLoading: false,
    error: null,
    revision: 0,
    computedAt: 0,
  }
);

export interface ActiveSubscriptionEntry<
  K extends BusinessApiName = BusinessApiName
> {
  key: string;
  apiName: K;
  address: string;
  params: BusinessApiMap[K]['params'];
  dependsOn: StorageTableName[];
  listeners: Set<(snapshot: BusinessQuerySnapshot<K>) => void>;
  computeSeq: number;
  inFlight: boolean;
  rerunPending: boolean;
  evictTimer: ReturnType<typeof setTimeout> | null;
}

interface StoredResultEntry<K extends BusinessApiName = BusinessApiName> {
  snapshot: BusinessQuerySnapshot<K>;
  fingerprint: string;
}

/** 将接口名与参数规范化为稳定的唯一订阅键 */
export const buildSubscriptionKey = <K extends BusinessApiName>(
  apiName: K,
  params: BusinessApiMap[K]['params']
): string => {
  const record = (params as unknown) as Record<string, unknown>;
  const entries = Object.entries(record)
    .filter(([, val]) => val !== undefined)
    .map(([k, v]) => {
      if (
        (k === 'address' || k === 'chainId' || k === 'tokenId') &&
        typeof v === 'string'
      ) {
        return [k, v.toLowerCase()];
      }
      if (k === 'trustedSigners' && Array.isArray(v)) {
        return [
          k,
          Array.from(new Set(v.map((s) => String(s).toLowerCase()))).sort(),
        ];
      }
      return [k, v];
    })
    .sort(([a], [b]) => String(a).localeCompare(String(b)));

  return `${apiName}:${JSON.stringify(entries)}`;
};

const computeFingerprint = (value: unknown): string => {
  try {
    return JSON.stringify(value);
  } catch {
    return String(Date.now());
  }
};

export interface BusinessStateStoreOptions {
  /** 退订归零后的防抖宽限期（毫秒），默认 100ms */
  unsubscribeGraceMs?: number;
  /** 活跃订阅总数变化回调（用于驱动无订阅时释放 Web Lock） */
  onActiveCountChange?: (activeCount: number) => void;
}

export class BusinessStateStore {
  private readonly unsubscribeGraceMs: number;
  private readonly onActiveCountChange?: (activeCount: number) => void;
  private readonly subscriptions = new Map<string, ActiveSubscriptionEntry>();
  private readonly results = new Map<string, StoredResultEntry>();
  private globalRevision = 0;

  constructor(options: BusinessStateStoreOptions = {}) {
    this.unsubscribeGraceMs = options.unsubscribeGraceMs ?? 100;
    this.onActiveCountChange = options.onActiveCountChange;
  }

  getEntry(key: string): ActiveSubscriptionEntry | undefined {
    return this.subscriptions.get(key);
  }

  getAllEntries(): ActiveSubscriptionEntry[] {
    return Array.from(this.subscriptions.values());
  }

  getActiveCount(): number {
    return this.subscriptions.size;
  }

  getSnapshot<K extends BusinessApiName>(
    apiName: K,
    params: BusinessApiMap[K]['params']
  ): BusinessQuerySnapshot<K> {
    const key = buildSubscriptionKey(apiName, params);
    const stored = this.results.get(key) as StoredResultEntry<K> | undefined;
    if (stored) {
      return stored.snapshot;
    }
    return INITIAL_LOADING_SNAPSHOT as BusinessQuerySnapshot<K>;
  }

  /** 注册监听者；返回 { entry, isNew } 以决定是否触发首次初始化计算 */
  addSubscriber<K extends BusinessApiName>(
    apiName: K,
    params: BusinessApiMap[K]['params'],
    dependsOn: StorageTableName[],
    listener: (snapshot: BusinessQuerySnapshot<K>) => void
  ): {
    key: string;
    entry: ActiveSubscriptionEntry<K>;
    shouldCompute: boolean;
  } {
    const key = buildSubscriptionKey(apiName, params);
    let entry = this.subscriptions.get(key) as
      | ActiveSubscriptionEntry<K>
      | undefined;
    const isBrandNew = !entry;

    if (!entry) {
      entry = {
        key,
        apiName,
        address: params.address.toLowerCase(),
        params,
        dependsOn,
        listeners: new Set(),
        computeSeq: 0,
        inFlight: false,
        rerunPending: false,
        evictTimer: null,
      };
      this.subscriptions.set(
        key,
        (entry as unknown) as ActiveSubscriptionEntry
      );
    } else if (entry.evictTimer) {
      // 宽限期内重新订阅（如 StrictMode 或快速切 Tab），取消回收直接复用结果
      clearTimeout(entry.evictTimer);
      entry.evictTimer = null;
    }

    entry.listeners.add(listener);

    const stored = this.results.get(key);
    if (!stored) {
      this.results.set(key, {
        snapshot: INITIAL_LOADING_SNAPSHOT,
        fingerprint: '__loading__',
      });
    }

    if (isBrandNew) {
      this.onActiveCountChange?.(this.subscriptions.size);
    }

    return {
      key,
      entry,
      shouldCompute:
        isBrandNew || !stored || (stored.snapshot.isLoading && !entry.inFlight),
    };
  }

  /** 移除监听者；引用计数归零后进入退订宽限期再清理 */
  removeSubscriber<K extends BusinessApiName>(
    key: string,
    listener: (snapshot: BusinessQuerySnapshot<K>) => void
  ): void {
    const entry = this.subscriptions.get(key) as
      | ActiveSubscriptionEntry<K>
      | undefined;
    if (!entry) {
      return;
    }
    entry.listeners.delete(listener);
    if (entry.listeners.size > 0) {
      return;
    }

    if (this.unsubscribeGraceMs <= 0) {
      this.evictKeyNow(key);
      return;
    }

    if (!entry.evictTimer) {
      entry.evictTimer = setTimeout(() => {
        entry.evictTimer = null;
        const latest = this.subscriptions.get(key);
        if (latest && latest.listeners.size === 0) {
          this.evictKeyNow(key);
        }
      }, this.unsubscribeGraceMs);
    }
  }

  private evictKeyNow(key: string): void {
    const entry = this.subscriptions.get(key);
    if (entry?.evictTimer) {
      clearTimeout(entry.evictTimer);
      entry.evictTimer = null;
    }
    const deleted = this.subscriptions.delete(key);
    this.results.delete(key);
    if (deleted) {
      this.onActiveCountChange?.(this.subscriptions.size);
    }
  }

  /** 写入计算结果（指纹不变时直接吞掉，不通知 UI） */
  commitResult(
    key: string,
    data: BusinessApiMap[BusinessApiName]['result']
  ): boolean {
    const entry = this.subscriptions.get(key);
    if (!entry) {
      return false;
    }
    const nextFingerprint = computeFingerprint(data);
    const prev = this.results.get(key);
    if (
      prev &&
      !prev.snapshot.isLoading &&
      prev.snapshot.error === null &&
      prev.fingerprint === nextFingerprint
    ) {
      return false;
    }

    const nextSnapshot: BusinessQuerySnapshot<BusinessApiName> = Object.freeze({
      data,
      isLoading: false,
      error: null,
      revision: ++this.globalRevision,
      computedAt: nowUnixSec(),
    });
    this.results.set(key, {
      snapshot: nextSnapshot,
      fingerprint: nextFingerprint,
    });
    this.notify(entry, nextSnapshot);
    return true;
  }

  commitError(key: string, error: Error): void {
    const entry = this.subscriptions.get(key);
    if (!entry) {
      return;
    }
    const prev = this.results.get(key);
    const nextSnapshot: BusinessQuerySnapshot<BusinessApiName> = Object.freeze({
      data: prev?.snapshot.data,
      isLoading: false,
      error,
      revision: ++this.globalRevision,
      computedAt: nowUnixSec(),
    });
    this.results.set(key, {
      snapshot: nextSnapshot,
      fingerprint: `__error__:${error.message}`,
    });
    this.notify(entry, nextSnapshot);
  }

  /** 锁屏/重置密码 0ms 秒清全部内存结果态（不走宽限期） */
  clearMemoryState(): void {
    for (const [key, entry] of this.subscriptions.entries()) {
      entry.computeSeq += 1;
      entry.inFlight = false;
      entry.rerunPending = false;
      if (entry.evictTimer) {
        clearTimeout(entry.evictTimer);
        entry.evictTimer = null;
      }
      // 统一删掉结果缓存，确保宽限期内重新订阅必触发重算而非卡在 loading
      this.results.delete(key);
      if (entry.listeners.size === 0) {
        this.subscriptions.delete(key);
        continue;
      }
      this.notify(entry, INITIAL_LOADING_SNAPSHOT);
    }
    this.results.clear();
    this.onActiveCountChange?.(this.subscriptions.size);
  }

  getActiveSubscriptions(): ActiveSubscriptionInfo[] {
    const out: ActiveSubscriptionInfo[] = [];
    for (const [key, entry] of this.subscriptions.entries()) {
      if (entry.listeners.size === 0) {
        continue;
      }
      const stored = this.results.get(key);
      out.push({
        key,
        apiName: entry.apiName,
        address: entry.address,
        subscriberCount: entry.listeners.size,
        dependsOn: [...entry.dependsOn],
        revision: stored?.snapshot.revision ?? 0,
        computedAt: stored?.snapshot.computedAt ?? 0,
      });
    }
    return out;
  }

  private notify(
    entry: ActiveSubscriptionEntry,
    snapshot: BusinessQuerySnapshot<BusinessApiName>
  ): void {
    for (const listener of Array.from(entry.listeners)) {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[data-arch/business] UI 订阅回调异常:', err);
      }
    }
  }

  dispose(): void {
    for (const entry of this.subscriptions.values()) {
      if (entry.evictTimer) {
        clearTimeout(entry.evictTimer);
        entry.evictTimer = null;
      }
    }
    this.subscriptions.clear();
    this.results.clear();
  }
}
