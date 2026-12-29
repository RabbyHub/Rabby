import type {
  BlockEventPayload,
  ChaintableClient,
  ChaintableStreamHandle,
  ChaintableStreamState,
  RemoteTokenKey,
  TimeEventPayload,
} from '../remote/types';
import { nowUnixSec } from '../storage/schema';
import type {
  LeaderHandshakeState,
  LeaderSyncPhase,
  StorageDatabase,
  TokenPriceRow,
  TokenProfileRow,
  UserBlockEventRow,
  UserTokenBalanceRow,
} from '../storage/schema';
import { SseEventBatcher, TokenBackfillBatcher } from './eventBatcher';
import { WebLocksLeaderElection } from './leaderElection';
import type { LeaderElection, WriterLeadershipRole } from './leaderElection';
import { ReconnectBackoff } from './reconnectBackoff';
import {
  SUPPORTED_BLOCK_CHAINS,
  TOP_100_PRICE_TOKENS,
} from './subscriptionConfig';
import {
  buildSubscribeFilter,
  collectReferencedTokenKeys,
  extractTxIdFromEventData,
  findMissingTokenKeys,
  planSseEventsBatch,
} from './syncRules';

export interface SyncLogEntry {
  id: number;
  timestamp: number; // Unix 秒
  kind:
    | 'init'
    | 'sse_batch'
    | 'backfill'
    | 'reconnect'
    | 'ttl_price'
    | 'lock'
    | 'role';
  detail: string;
}

export interface SyncEngineStatus {
  activeAddress: string | null;
  role: WriterLeadershipRole;
  phase: LeaderSyncPhase;
  streamState: ChaintableStreamState;
  isInitializing: boolean;
  fixedPriceTokenCount: number;
  lastSyncedAt: number; // Unix 秒
  logs: SyncLogEntry[];
}

export interface SyncEngineOptions {
  client: ChaintableClient;
  database: StorageDatabase;
  leaderElection?: LeaderElection;
  /** 外部锁屏三态校验函数，默认始终解锁（生产环境由 runtime 注入） */
  isSessionUnlocked?: () => boolean;
  /** 支持链列表，默认 SUPPORTED_BLOCK_CHAINS */
  chains?: readonly string[];
  /** 固定主流 Top-100 币价订阅清单 */
  topPriceTokens?: readonly RemoteTokenKey[];
  /** SSE 微批窗口（毫秒），默认 150ms */
  sseBatchWindowMs?: number;
  /** 缺币补查攒批窗口（毫秒），默认 100ms */
  backfillWindowMs?: number;
  /** 断线重连退避阶梯（毫秒） */
  reconnectBackoffStepsMs?: readonly number[];
  /** 低频币价 TTL 周期（毫秒），默认 45 分钟；传 0 关闭定时 */
  priceTtlRefreshMs?: number;
  maxLogs?: number;
}

const DEFAULT_PRICE_TTL_REFRESH_MS = 45 * 60 * 1000;

/**
 * 核心同步引擎（Sync 层唯一写入调度器，与 business/ 和 UI 零耦合）。
 * 负责零漏块初始化（先建 SSE 缓冲 -> 快照整批替换 -> 回放缓冲）、
 * 微批落库、异步去重补查、退避重连以及 sessionEpoch 锁屏熔断。
 */
export class DataSyncEngine {
  private readonly client: ChaintableClient;
  private readonly db: StorageDatabase;
  private readonly leaderElection: LeaderElection;
  private readonly isSessionUnlocked: () => boolean;
  private readonly chains: readonly string[];
  private readonly topPriceTokens: readonly RemoteTokenKey[];
  private readonly priceTtlRefreshMs: number;
  private readonly maxLogs: number;

  private readonly sseBatcher: SseEventBatcher;
  private readonly backfillBatcher: TokenBackfillBatcher;
  private readonly reconnectBackoff: ReconnectBackoff;

  private readonly statusListeners = new Set<
    (status: SyncEngineStatus) => void
  >();
  private unsubscribeLeader: (() => void) | null = null;
  private unsubscribeHandshake: (() => void) | null = null;
  private unsubscribeDegrade: (() => void) | null = null;
  private streamHandle: ChaintableStreamHandle | null = null;
  private priceTtlTimer: ReturnType<typeof setInterval> | null = null;

  private activeAddress: string | null = null;
  private role: WriterLeadershipRole = 'idle';
  private phase: LeaderSyncPhase = 'idle';
  private streamState: ChaintableStreamState = 'disconnected';
  private lastSyncedAt = 0;
  private logs: SyncLogEntry[] = [];
  private nextLogId = 1;
  private sessionEpoch = 0;
  private suppressLeaderCallback = false;
  private cachedStatus!: SyncEngineStatus;

  // 零漏块初始化期间的内存缓冲队列
  private isBuffering = false;
  private bufferedBlockEvents: BlockEventPayload[] = [];
  private bufferedTimeEvents: TimeEventPayload[] = [];

  private workQueue: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor(options: SyncEngineOptions) {
    this.client = options.client;
    this.db = options.database;
    this.leaderElection =
      options.leaderElection ?? new WebLocksLeaderElection();
    this.isSessionUnlocked = options.isSessionUnlocked ?? (() => true);
    this.chains = options.chains ?? SUPPORTED_BLOCK_CHAINS;
    this.topPriceTokens = options.topPriceTokens ?? TOP_100_PRICE_TOKENS;
    this.priceTtlRefreshMs =
      options.priceTtlRefreshMs ?? DEFAULT_PRICE_TTL_REFRESH_MS;
    this.maxLogs = options.maxLogs ?? 40;

    this.reconnectBackoff = new ReconnectBackoff({
      stepsMs: options.reconnectBackoffStepsMs,
    });

    this.sseBatcher = new SseEventBatcher({
      windowMs: options.sseBatchWindowMs ?? 150,
      onFlush: ({ blockEvents, timeEvents }) => {
        const addr = this.activeAddress;
        const epoch = this.sessionEpoch;
        if (!addr || !this.isEpochValid(epoch, addr)) {
          return;
        }
        void this.enqueueWork(() =>
          this.commitSseBatch(addr, epoch, blockEvents, timeEvents)
        );
      },
    });

    this.backfillBatcher = new TokenBackfillBatcher({
      windowMs: options.backfillWindowMs ?? 100,
      onFlush: async ({ profileKeys, priceKeys }) => {
        const addr = this.activeAddress;
        const epoch = this.sessionEpoch;
        if (!addr || !this.isEpochValid(epoch, addr)) {
          return;
        }
        await this.runAsyncTokenBackfill(addr, epoch, profileKeys, priceKeys);
      },
    });

    this.role = this.leaderElection.getRole();
    this.unsubscribeLeader = this.leaderElection.subscribe((nextRole) => {
      this.handleRoleChange(nextRole);
    });

    // Follower 监听跨 Tab Leader 握手状态，精准感知初始化完成时机
    this.unsubscribeHandshake = this.db.subscribeLeaderHandshake(
      (handshake) => {
        this.handleLeaderHandshake(handshake);
      }
    );

    // 监听 Dexie 运行时懒降级事件，立即退出跨 Tab 选举并自建单机同步
    this.unsubscribeDegrade = this.db.subscribeDegrade(() => {
      this.handleStorageDegrade();
    });

    this.cachedStatus = this.buildStatusSnapshot();
  }

  private buildStatusSnapshot(): SyncEngineStatus {
    return Object.freeze({
      activeAddress: this.activeAddress,
      role: this.role,
      phase: this.phase,
      streamState: this.streamState,
      isInitializing: this.phase === 'initializing',
      fixedPriceTokenCount: this.topPriceTokens.length,
      lastSyncedAt: this.lastSyncedAt,
      logs: Object.freeze([...this.logs]) as SyncLogEntry[],
    });
  }

  getStatus(): SyncEngineStatus {
    return this.cachedStatus;
  }

  subscribeStatus(listener: (status: SyncEngineStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(): void {
    this.cachedStatus = this.buildStatusSnapshot();
    const snap = this.cachedStatus;
    for (const listener of Array.from(this.statusListeners)) {
      try {
        listener(snap);
      } catch (err) {
        console.error('[data-arch/sync] 状态回调异常:', err);
      }
    }
  }

  private appendLog(kind: SyncLogEntry['kind'], detail: string): void {
    const entry: SyncLogEntry = {
      id: this.nextLogId++,
      timestamp: nowUnixSec(),
      kind,
      detail,
    };
    this.logs = [entry, ...this.logs].slice(0, this.maxLogs);
    this.emitStatus();
  }

  private setPhase(next: LeaderSyncPhase, broadcast = false): void {
    this.phase = next;
    if (broadcast && this.role === 'leader') {
      this.db.publishLeaderHandshake({
        address: this.activeAddress,
        phase: next,
        epoch: this.sessionEpoch,
        updatedAt: nowUnixSec(),
      });
    }
    this.emitStatus();
  }

  private enqueueWork(task: () => Promise<void>): Promise<void> {
    this.workQueue = this.workQueue.then(task).catch((err) => {
      console.error('[data-arch/sync] 同步任务异常:', err);
    });
    return this.workQueue;
  }

  private isEpochValid(epoch: number, address: string): boolean {
    return (
      !this.disposed &&
      this.sessionEpoch === epoch &&
      this.activeAddress === address &&
      this.role === 'leader' &&
      this.isSessionUnlocked()
    );
  }

  /** 入口 1：会话激活（冷启动 / 解锁 / 切地址） */
  async setActiveAddress(address: string | null): Promise<void> {
    if (this.disposed) {
      return;
    }
    const normalized = address ? address.toLowerCase() : null;
    if (!normalized || !this.isSessionUnlocked()) {
      this.lock();
      return;
    }

    if (
      this.activeAddress === normalized &&
      this.role !== 'idle' &&
      this.phase !== 'idle'
    ) {
      return;
    }

    // 先推进代际再清理旧流，防止旧流回调在拆流间隙误判当前代际有效
    this.sessionEpoch += 1;
    const epoch = this.sessionEpoch;
    this.teardownStreamAndTimers();
    this.reconnectBackoff.reset();
    this.activeAddress = normalized;

    // Dexie 若已降级到隔离内存库，退出跨 Tab 选举防裂脑
    if (this.db.isDegradedToMemory()) {
      this.role = 'leader';
      this.emitStatus();
      await this.runZeroGapInitialize(normalized, epoch, '冷启动');
      return;
    }

    // 屏蔽 start() 内同步触发的 handleRoleChange，避免与下方冷启动重复初始化
    this.suppressLeaderCallback = true;
    try {
      this.leaderElection.start();
      this.role = this.leaderElection.getRole();
    } finally {
      this.suppressLeaderCallback = false;
    }

    if (this.role === 'leader') {
      await this.runZeroGapInitialize(normalized, epoch, '冷启动');
    } else {
      this.setPhase('initializing', false);
      this.db.requestLeaderHandshake();
    }
  }

  /** 入口 5：手动全量重同步（复用零漏块初始化） */
  async resync(): Promise<void> {
    const addr = this.activeAddress;
    if (!addr || this.role !== 'leader' || !this.isSessionUnlocked()) {
      return;
    }
    this.sessionEpoch += 1;
    const epoch = this.sessionEpoch;
    this.teardownStreamAndTimers();
    this.reconnectBackoff.reset();
    await this.runZeroGapInitialize(addr, epoch, '手动重同步');
  }

  /** 入口 5b：按 TTL 低频刷新币价（保持 price_24h_ago 与长尾币价新鲜，不断 SSE） */
  async refreshPricesByTtl(): Promise<void> {
    const addr = this.activeAddress;
    const epoch = this.sessionEpoch;
    if (!addr || !this.isEpochValid(epoch, addr)) {
      return;
    }
    await this.enqueueWork(async () => {
      if (!this.isEpochValid(epoch, addr)) {
        return;
      }
      const balances = await this.db.queryUserTokenBalances(addr);
      const keys = collectReferencedTokenKeys(
        balances.map((b) => ({
          user_id: b.user_id,
          chain_id: b.chain_id,
          token_id: b.token_id,
          amount: b.amount,
          block_id: b.block_id,
          block_height: b.block_height,
          block_timestamp: b.block_timestamp,
        })),
        [],
        this.topPriceTokens
      );
      if (!keys.length) {
        return;
      }
      const prices = await this.client.callFunction('queryTokenPrices', {
        keys,
      });
      if (!this.isEpochValid(epoch, addr) || !prices.length) {
        return;
      }
      const now = nowUnixSec();
      const rows: TokenPriceRow[] = prices.map((p) => ({
        chain_id: p.chain_id.toLowerCase(),
        token_id: p.token_id.toLowerCase(),
        price: p.price,
        price_24h_ago: p.price_24h_ago,
        time_at: p.time_at,
        refreshed_at: now,
      }));
      await this.db.applyBatch({ tokenPrices: rows });
      this.lastSyncedAt = now;
      this.appendLog(
        'ttl_price',
        `低频刷新 ${rows.length} 个币价与 24h 涨跌基准`
      );
    });
  }

  /** 入口 6：安全熔断（0ms 立即断流、作废在途任务、释放 Web Lock） */
  lock(): void {
    const wasLeader = this.role === 'leader';
    this.sessionEpoch += 1;
    this.activeAddress = null;
    this.teardownStreamAndTimers();
    this.reconnectBackoff.reset();
    this.suppressLeaderCallback = true;
    try {
      this.leaderElection.stop();
    } finally {
      this.suppressLeaderCallback = false;
    }
    this.role = this.leaderElection.getRole();
    this.phase = 'idle';
    if (wasLeader) {
      this.db.publishLeaderHandshake({
        address: null,
        phase: 'idle',
        epoch: this.sessionEpoch,
        updatedAt: nowUnixSec(),
      });
    }
    this.appendLog('lock', '会话锁定/重置，已 0ms 断开 SSE 并释放写入锁');
  }

  /** 等待所有待刷微批、异步补查与写库任务完成（供单测精确断言） */
  async flush(): Promise<void> {
    this.sseBatcher.flushNow();
    await this.workQueue;
    this.backfillBatcher.flushNow();
    await this.backfillBatcher.waitForInFlight();
    await this.workQueue;
  }

  /** Dexie 运行时降级到隔离内存库时退出跨 Tab 选举并立即单机重建同步 */
  private handleStorageDegrade(): void {
    if (this.disposed) {
      return;
    }
    this.suppressLeaderCallback = true;
    try {
      this.leaderElection.stop();
    } finally {
      this.suppressLeaderCallback = false;
    }
    if (!this.activeAddress || !this.isSessionUnlocked()) {
      this.role = 'idle';
      this.emitStatus();
      return;
    }
    this.role = 'leader';
    this.sessionEpoch += 1;
    const epoch = this.sessionEpoch;
    const addr = this.activeAddress;
    this.teardownStreamAndTimers();
    this.reconnectBackoff.reset();
    this.appendLog('role', '本地库降级为内存模式，切为单机 Leader 并重建同步');
    void this.runZeroGapInitialize(addr, epoch, 'Dexie 降级单机重建');
  }

  /** 入口 4：多 Tab 角色变更处理 */
  private handleRoleChange(nextRole: WriterLeadershipRole): void {
    if (this.suppressLeaderCallback) {
      this.role = nextRole;
      return;
    }
    const prevRole = this.role;
    this.role = nextRole;
    this.appendLog(
      'role',
      nextRole === 'leader'
        ? '获得唯一写入权 (Leader)'
        : nextRole === 'follower'
        ? '进入只读跟随模式 (Follower)'
        : '释放写入权 (Idle)'
    );

    if (
      nextRole === 'leader' &&
      this.activeAddress &&
      !this.disposed &&
      this.isSessionUnlocked()
    ) {
      this.sessionEpoch += 1;
      const epoch = this.sessionEpoch;
      this.teardownStreamAndTimers();
      this.reconnectBackoff.reset();
      void this.runZeroGapInitialize(this.activeAddress, epoch, 'Leader 接班');
    } else if (nextRole !== 'leader') {
      this.sessionEpoch += 1;
      this.teardownStreamAndTimers();
      if (prevRole === 'leader') {
        this.db.publishLeaderHandshake({
          address: null,
          phase: 'idle',
          epoch: this.sessionEpoch,
          updatedAt: nowUnixSec(),
        });
      }
      if (nextRole === 'follower' && this.activeAddress) {
        this.setPhase('initializing', false);
        this.db.requestLeaderHandshake();
      } else {
        this.setPhase('idle', false);
      }
    }
  }

  private handleLeaderHandshake(handshake: LeaderHandshakeState): void {
    if (this.role !== 'follower' || !this.activeAddress) {
      return;
    }
    if (
      handshake.address &&
      handshake.address.toLowerCase() === this.activeAddress
    ) {
      this.phase = handshake.phase;
      this.emitStatus();
    }
  }

  /**
   * 零漏块初始化核心流程：
   * 1) Step 1 & 2 先建立两步式 SSE 并开启内存缓冲；
   * 2) 调 Function 拉最新快照，在单事务内按当前地址整批替换 4 表；
   * 3) 合并回放缓冲队列并切入实时态；
   * 4) 广播 Leader phase=ready 并启动低频 TTL 价刷定时器。
   */
  private async runZeroGapInitialize(
    address: string,
    epoch: number,
    reason: string
  ): Promise<void> {
    await this.enqueueWork(async () => {
      if (!this.isEpochValid(epoch, address)) {
        return;
      }

      this.setPhase('initializing', true);
      this.isBuffering = true;
      this.bufferedBlockEvents = [];
      this.bufferedTimeEvents = [];
      let localStream: ChaintableStreamHandle | null = null;

      const closeLocalStream = () => {
        if (!localStream) {
          return;
        }
        const handle = localStream;
        localStream = null;
        if (this.streamHandle === handle) {
          this.streamHandle = null;
        }
        try {
          handle.close();
        } catch {
          // 忽略关闭异常
        }
      };

      try {
        // 第一步：先建两步式 SSE，缓冲初始化期间到达的所有实时事件
        const filter = buildSubscribeFilter(
          address,
          this.chains,
          this.topPriceTokens
        );
        const { subscription_id: subId } = await this.client.createSubscription(
          filter
        );
        if (!this.isEpochValid(epoch, address)) {
          return;
        }

        localStream = this.client.openEventStream(subId, {
          onBlockEvent: (payload) =>
            this.handleIncomingBlockEvent(epoch, payload),
          onTimeEvent: (payload) =>
            this.handleIncomingTimeEvent(epoch, payload),
          onStateChange: (nextState) => {
            if (!this.isEpochValid(epoch, address)) {
              return;
            }
            this.streamState = nextState;
            this.emitStatus();
          },
          onDisconnect: (disconnectReason) => {
            this.handleStreamDisconnect(address, epoch, disconnectReason);
          },
          onError: (err) => {
            console.error('[data-arch/sync] SSE 推流异常:', err);
          },
        });
        this.streamHandle = localStream;
        if (!this.isEpochValid(epoch, address)) {
          closeLocalStream();
          return;
        }

        // 第二步：并行拉取快照并收集全部引用币种的资料与初始币价
        const [remoteBalances, remoteEvents] = await Promise.all([
          this.client.callFunction('queryUserTokenBalances', { address }),
          this.client.callFunction('queryUserBlockEvents', {
            address,
            limit: 200,
          }),
        ]);
        if (!this.isEpochValid(epoch, address)) {
          closeLocalStream();
          return;
        }

        const tokenKeys = collectReferencedTokenKeys(
          remoteBalances,
          remoteEvents,
          this.topPriceTokens
        );
        const [remoteProfiles, remotePrices] =
          tokenKeys.length > 0
            ? await Promise.all([
                this.client.callFunction('queryTokenProfiles', {
                  keys: tokenKeys,
                }),
                this.client.callFunction('queryTokenPrices', {
                  keys: tokenKeys,
                }),
              ])
            : [[], []];
        if (!this.isEpochValid(epoch, address)) {
          closeLocalStream();
          return;
        }

        const now = nowUnixSec();
        const profiles: TokenProfileRow[] = remoteProfiles.map((p) => ({
          ...p,
          chain_id: p.chain_id.toLowerCase(),
          token_id: p.token_id.toLowerCase(),
          refreshed_at: now,
        }));
        const prices: TokenPriceRow[] = remotePrices.map((p) => ({
          ...p,
          chain_id: p.chain_id.toLowerCase(),
          token_id: p.token_id.toLowerCase(),
          refreshed_at: now,
        }));
        const balances: UserTokenBalanceRow[] = remoteBalances.map((b) => ({
          ...b,
          user_id: b.user_id.toLowerCase(),
          chain_id: b.chain_id.toLowerCase(),
          token_id: b.token_id.toLowerCase(),
          refreshed_at: now,
        }));
        const events: UserBlockEventRow[] = remoteEvents.map((e) => ({
          user_id: e.user_id.toLowerCase(),
          chain_id: e.chain_id.toLowerCase(),
          table_id: e.table_id,
          event_id: e.event_id,
          tx_id: extractTxIdFromEventData(e.event_data || {}, e.event_id),
          event_data: { ...e.event_data },
          block_id: e.block_id,
          block_height: e.block_height,
          block_timestamp: e.block_timestamp,
          refreshed_at: now,
        }));

        // 单事务按当前地址整批替换旧余额与旧事件，根治离线卖空僵尸币
        await this.db.applyBatch({
          replaceUserSnapshotFor: address,
          tokenProfiles: profiles,
          tokenPrices: prices,
          userTokenBalances: balances,
          userBlockEvents: events,
        });

        if (!this.isEpochValid(epoch, address)) {
          closeLocalStream();
          return;
        }

        // 第三步：合并回放初始化期间缓冲的实时事件，再切入实时稳态
        const replayBlocks = this.bufferedBlockEvents;
        const replayTimes = this.bufferedTimeEvents;
        this.bufferedBlockEvents = [];
        this.bufferedTimeEvents = [];
        this.isBuffering = false;

        if (replayBlocks.length > 0 || replayTimes.length > 0) {
          await this.commitSseBatch(address, epoch, replayBlocks, replayTimes);
        }

        if (!this.isEpochValid(epoch, address)) {
          closeLocalStream();
          return;
        }

        this.reconnectBackoff.reset();
        this.lastSyncedAt = nowUnixSec();
        this.startPriceTtlTimer();
        this.setPhase('ready', true);
        this.appendLog(
          'init',
          `${reason}完成（先 SSE 缓冲再整批替换）：余额 ${balances.length} / 事件 ${events.length} / 币价 ${prices.length}`
        );
      } catch (err) {
        closeLocalStream();
        this.isBuffering = false;
        this.bufferedBlockEvents = [];
        this.bufferedTimeEvents = [];
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error('[data-arch/sync] 初始化失败，转入退避重连:', err);
        if (this.isEpochValid(epoch, address)) {
          this.handleStreamDisconnect(address, epoch, `初始化失败: ${errMsg}`);
        }
      }
    });
  }

  /** 入口 2a：SSE block_event 推流 */
  private handleIncomingBlockEvent(
    epoch: number,
    payload: BlockEventPayload
  ): void {
    if (!this.activeAddress || !this.isEpochValid(epoch, this.activeAddress)) {
      return;
    }
    if (this.isBuffering) {
      this.bufferedBlockEvents.push(payload);
      return;
    }
    this.sseBatcher.pushBlockEvent(payload);
  }

  /** 入口 2b：SSE time_event 推流 */
  private handleIncomingTimeEvent(
    epoch: number,
    payload: TimeEventPayload
  ): void {
    if (!this.activeAddress || !this.isEpochValid(epoch, this.activeAddress)) {
      return;
    }
    if (this.isBuffering) {
      this.bufferedTimeEvents.push(payload);
      return;
    }
    this.sseBatcher.pushTimeEvent(payload);
  }

  /** 合并后的一次性单事务落库 + 不阻塞异步新币补查 */
  private async commitSseBatch(
    address: string,
    epoch: number,
    blockEvents: BlockEventPayload[],
    timeEvents: TimeEventPayload[]
  ): Promise<void> {
    if (!this.isEpochValid(epoch, address)) {
      return;
    }

    const plan = planSseEventsBatch(address, blockEvents, timeEvents);
    const applied = await this.db.applyBatch(plan.batch);
    if (!this.isEpochValid(epoch, address)) {
      return;
    }

    this.lastSyncedAt = nowUnixSec();
    this.appendLog(
      'sse_batch',
      `微批落库（${plan.blockEventCount} 区块 / ${plan.timeEventCount} 币价）：+${applied.writtenCounts.user_token_balance} 余额 / +${applied.writtenCounts.user_block_event} 事件 / +${applied.writtenCounts.token_price} 币价` +
        (applied.ignoredStaleBalances > 0
          ? `（拦截 ${applied.ignoredStaleBalances} 条旧块高）`
          : '')
    );

    // 异步检查缺资料新币，丢给 100ms 去重攒批器，绝不阻塞主落库
    if (plan.referencedTokenKeys.length > 0) {
      const [profiles, prices] = await Promise.all([
        this.db.queryTokenProfiles(plan.referencedTokenKeys),
        this.db.queryTokenPrices(plan.referencedTokenKeys),
      ]);
      if (!this.isEpochValid(epoch, address)) {
        return;
      }
      const { missingProfiles, missingPrices } = findMissingTokenKeys(
        plan.referencedTokenKeys,
        profiles,
        prices
      );
      if (missingProfiles.length > 0 || missingPrices.length > 0) {
        this.backfillBatcher.enqueue(missingProfiles, missingPrices);
      }
    }
  }

  private async runAsyncTokenBackfill(
    address: string,
    epoch: number,
    profileKeys: RemoteTokenKey[],
    priceKeys: RemoteTokenKey[]
  ): Promise<void> {
    const [fetchedProfiles, fetchedPrices] = await Promise.all([
      profileKeys.length > 0
        ? this.client.callFunction('queryTokenProfiles', { keys: profileKeys })
        : Promise.resolve([]),
      priceKeys.length > 0
        ? this.client.callFunction('queryTokenPrices', { keys: priceKeys })
        : Promise.resolve([]),
    ]);
    if (!this.isEpochValid(epoch, address)) {
      return;
    }
    if (!fetchedProfiles.length && !fetchedPrices.length) {
      return;
    }

    const now = nowUnixSec();
    await this.db.applyBatch({
      tokenProfiles: fetchedProfiles.map((p) => ({
        ...p,
        chain_id: p.chain_id.toLowerCase(),
        token_id: p.token_id.toLowerCase(),
        refreshed_at: now,
      })),
      tokenPrices: fetchedPrices.map((p) => ({
        ...p,
        chain_id: p.chain_id.toLowerCase(),
        token_id: p.token_id.toLowerCase(),
        refreshed_at: now,
      })),
    });
    this.appendLog(
      'backfill',
      `异步攒批补查新币资料 ${fetchedProfiles.length} 条 / 币价 ${fetchedPrices.length} 条`
    );
  }

  /** 入口 3：SSE 断线退避重连（±20% 抖动后重新执行零漏块初始化） */
  private handleStreamDisconnect(
    address: string,
    epoch: number,
    reason?: string
  ): void {
    if (!this.isEpochValid(epoch, address)) {
      return;
    }
    // 立即推进代际并拆流，确保初始化中途断线时旧任务不会把状态改回 ready
    this.sessionEpoch += 1;
    const reconnectEpoch = this.sessionEpoch;
    this.teardownStreamAndTimers();
    this.streamState = 'reconnecting';
    this.setPhase('reconnecting', true);

    const delayMs = this.reconnectBackoff.schedule(() => {
      if (!this.isEpochValid(reconnectEpoch, address)) {
        return;
      }
      this.sessionEpoch += 1;
      void this.runZeroGapInitialize(
        address,
        this.sessionEpoch,
        '断线重连重新初始化'
      );
    });

    this.appendLog(
      'reconnect',
      `SSE 断开（${
        reason || '连接关闭'
      }），${delayMs}ms 后退避重连并整批重初始化`
    );
  }

  private startPriceTtlTimer(): void {
    this.stopPriceTtlTimer();
    if (this.priceTtlRefreshMs <= 0) {
      return;
    }
    this.priceTtlTimer = setInterval(() => {
      void this.refreshPricesByTtl();
    }, this.priceTtlRefreshMs);
  }

  private stopPriceTtlTimer(): void {
    if (this.priceTtlTimer) {
      clearInterval(this.priceTtlTimer);
      this.priceTtlTimer = null;
    }
  }

  private teardownStreamAndTimers(): void {
    this.isBuffering = false;
    this.bufferedBlockEvents = [];
    this.bufferedTimeEvents = [];
    this.sseBatcher.clear();
    this.backfillBatcher.clear();
    this.reconnectBackoff.cancel();
    this.stopPriceTtlTimer();

    if (this.streamHandle) {
      const handle = this.streamHandle;
      this.streamHandle = null;
      handle.close();
    }
    this.streamState = 'disconnected';
  }

  dispose(): void {
    this.disposed = true;
    this.lock();
    this.unsubscribeLeader?.();
    this.unsubscribeLeader = null;
    this.unsubscribeHandshake?.();
    this.unsubscribeHandshake = null;
    this.unsubscribeDegrade?.();
    this.unsubscribeDegrade = null;
    this.statusListeners.clear();
  }
}
