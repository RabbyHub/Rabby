import type {
  BlockEventPayload,
  RemoteTokenKey,
  TimeEventPayload,
} from '../remote/types';
import { makeTokenKey } from '../storage/schema';

/**
 * 中间微批漏斗：
 * 1. SseEventBatcher：SSE 推送 150ms 短时微批（或累计满 50 条提前 flush），合并成 1 次事务落库；
 * 2. TokenBackfillBatcher：缺新币资料 100ms 去重攒批，合并成 1 次异步 Function 补查。
 */

export interface SseEventBatcherOptions {
  /** 微批聚合窗口（毫秒），默认 150ms */
  windowMs?: number;
  /** 单批最大条数，达到即提前 flush，默认 50 */
  maxBatchSize?: number;
  onFlush: (batch: {
    blockEvents: BlockEventPayload[];
    timeEvents: TimeEventPayload[];
  }) => void;
}

export class SseEventBatcher {
  private readonly windowMs: number;
  private readonly maxBatchSize: number;
  private readonly onFlush: SseEventBatcherOptions['onFlush'];
  private blockQueue: BlockEventPayload[] = [];
  private timeQueue: TimeEventPayload[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: SseEventBatcherOptions) {
    this.windowMs = options.windowMs ?? 150;
    this.maxBatchSize = options.maxBatchSize ?? 50;
    this.onFlush = options.onFlush;
  }

  pushBlockEvent(event: BlockEventPayload): void {
    this.blockQueue.push(event);
    this.scheduleOrFlush();
  }

  pushTimeEvent(event: TimeEventPayload): void {
    this.timeQueue.push(event);
    this.scheduleOrFlush();
  }

  private get pendingCount(): number {
    return this.blockQueue.length + this.timeQueue.length;
  }

  private scheduleOrFlush(): void {
    if (this.pendingCount >= this.maxBatchSize || this.windowMs <= 0) {
      this.flushNow();
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flushNow();
      }, this.windowMs);
    }
  }

  flushNow(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pendingCount === 0) {
      return;
    }
    const blockEvents = this.blockQueue;
    const timeEvents = this.timeQueue;
    this.blockQueue = [];
    this.timeQueue = [];
    this.onFlush({ blockEvents, timeEvents });
  }

  /** 锁屏/切号时立刻丢弃待刷队列并清定时器 */
  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.blockQueue = [];
    this.timeQueue = [];
  }
}

export interface TokenBackfillBatcherOptions {
  /** 缺币收集窗口（毫秒），默认 100ms */
  windowMs?: number;
  onFlush: (keys: {
    profileKeys: RemoteTokenKey[];
    priceKeys: RemoteTokenKey[];
  }) => Promise<void>;
}

/** 缺新币资料异步去重攒批器（不阻塞主落库，且防止同币并发重复请求） */
export class TokenBackfillBatcher {
  private readonly windowMs: number;
  private readonly onFlush: TokenBackfillBatcherOptions['onFlush'];
  private readonly pendingProfiles = new Map<string, RemoteTokenKey>();
  private readonly pendingPrices = new Map<string, RemoteTokenKey>();
  private readonly inFlightProfiles = new Set<string>();
  private readonly inFlightPrices = new Set<string>();
  private readonly inFlightPromises = new Set<Promise<void>>();
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TokenBackfillBatcherOptions) {
    this.windowMs = options.windowMs ?? 100;
    this.onFlush = options.onFlush;
  }

  enqueue(profileKeys: RemoteTokenKey[], priceKeys: RemoteTokenKey[]): void {
    let added = false;
    for (const item of profileKeys) {
      const k = makeTokenKey(item.chain_id, item.token_id);
      if (!this.inFlightProfiles.has(k) && !this.pendingProfiles.has(k)) {
        this.pendingProfiles.set(k, item);
        added = true;
      }
    }
    for (const item of priceKeys) {
      const k = makeTokenKey(item.chain_id, item.token_id);
      if (!this.inFlightPrices.has(k) && !this.pendingPrices.has(k)) {
        this.pendingPrices.set(k, item);
        added = true;
      }
    }
    if (!added) {
      return;
    }
    if (this.windowMs <= 0) {
      this.flushNow();
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flushNow();
      }, this.windowMs);
    }
  }

  flushNow(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pendingProfiles.size === 0 && this.pendingPrices.size === 0) {
      return;
    }

    const profileEntries = Array.from(this.pendingProfiles.entries());
    const priceEntries = Array.from(this.pendingPrices.entries());
    this.pendingProfiles.clear();
    this.pendingPrices.clear();

    for (const [k] of profileEntries) {
      this.inFlightProfiles.add(k);
    }
    for (const [k] of priceEntries) {
      this.inFlightPrices.add(k);
    }

    const gen = this.generation;
    const task = this.onFlush({
      profileKeys: profileEntries.map(([, v]) => v),
      priceKeys: priceEntries.map(([, v]) => v),
    })
      .catch((err) => {
        console.error('[data-arch/sync] 缺币异步补查异常:', err);
      })
      .finally(() => {
        this.inFlightPromises.delete(task);
        // 仅清理同一代际的 inFlight 标记，避免 clear() 后的旧任务误删新请求标记
        if (gen !== this.generation) {
          return;
        }
        for (const [k] of profileEntries) {
          this.inFlightProfiles.delete(k);
        }
        for (const [k] of priceEntries) {
          this.inFlightPrices.delete(k);
        }
      });
    this.inFlightPromises.add(task);
  }

  /** 等待所有在途异步补查任务落盘（供 flush 与单测使用） */
  async waitForInFlight(): Promise<void> {
    while (this.inFlightPromises.size > 0) {
      await Promise.all(Array.from(this.inFlightPromises));
    }
  }

  clear(): void {
    this.generation += 1;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingProfiles.clear();
    this.pendingPrices.clear();
    this.inFlightProfiles.clear();
    this.inFlightPrices.clear();
  }
}
