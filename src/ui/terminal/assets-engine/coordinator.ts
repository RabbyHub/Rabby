import type { Account } from '@/background/service/preference';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { historyDbService } from '@/db/services/historyDbService';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import {
  refreshCurveOnly,
  runBalanceExecutor,
} from './executors/balanceExecutor';
import type { BalanceExecutorWallet } from './executors/balanceExecutor';
import {
  runProtocolFullExecutor,
  runProtocolIdsExecutor,
} from './executors/protocolExecutor';
import type { ProtocolExecutorWallet } from './executors/protocolExecutor';
import {
  runTokenChainsExecutor,
  runTokenFullExecutor,
} from './executors/tokenExecutor';
import type { TokenExecutorWallet } from './executors/tokenExecutor';
import { HistoryDeltaSource } from './ingestion/historyDeltaSource';
import type { DeltaSourceResult } from './ingestion/historyDeltaSource';
import { HistoryWatcher } from './ingestion/historyWatcher';
import { extractAssetChanges } from './router/extractAssetChanges';
import {
  AssetInvalidationQueue,
  DEFAULT_COALESCE_MS,
} from './router/invalidationQueue';
import {
  assetStorageAdapter,
  buildStorageContext,
} from './state/assetStorageAdapter';
import type { AssetStorageContext } from './state/assetStorageAdapter';
import { useConsistencyStore } from './state/consistencyStore';
import type {
  ConsistencyEventRecord,
  ExecutorStepTrace,
  HistoryTriggerSummary,
  SyncTriggerSource,
} from './types';

export type AssetsCoordinatorWallet = BalanceExecutorWallet &
  TokenExecutorWallet &
  ProtocolExecutorWallet &
  Partial<Pick<WalletControllerType, 'hasAddress'>>;

export type AssetsCoordinatorOptions = {
  wallet: AssetsCoordinatorWallet;
  isUnlocked: () => boolean;
  coalesceMs?: number;
};

type QueueContext = {
  runId: number;
  ctx: AssetStorageContext;
  trigger: SyncTriggerSource;
  sourceTxs: HistoryTriggerSummary[];
  historyTrace: ExecutorStepTrace;
  detectedTxCount: number;
  ignoredTxCount: number;
};

const IDLE_STEP: ExecutorStepTrace = {
  status: 'skipped',
  durationMs: 0,
};

let eventCounter = 0;
const nextEventId = () => `ev-${Date.now()}-${++eventCounter}`;

/**
 * Thin orchestrator connecting:
 * Layer 1 (`ingestion/`) -> Layer 2 (`router/`) -> Layer 3 (`executors/`) -> Layer 4 (`state/`).
 *
 * Session boundary invariants:
 * - Keyed by `(address.toLowerCase(), account.type)` (`AccountSessionKey`).
 * - Account switch or lock increments `activeRunId`, synchronously resets all 3
 *   domain queues, cancels watcher timers, and drops stale in-flight writes.
 * - Buffers live cross-tab messages arriving mid-bootstrap and replays only
 *   truly unconsumed `_id`s once bootstrap finishes.
 */
export class AssetsConsistencyCoordinator {
  private readonly wallet: AssetsCoordinatorWallet;
  private readonly isUnlocked: () => boolean;
  private readonly deltaSource: HistoryDeltaSource;
  private readonly watcher: HistoryWatcher;
  private readonly queue: AssetInvalidationQueue<QueueContext>;

  private activeRunId = 0;
  private activeCtx: AssetStorageContext | null = null;
  private bootstrapping = false;
  private bufferedCrossTabMessages: unknown[] = [];
  private checkInFlight: Promise<boolean> | null = null;

  constructor(options: AssetsCoordinatorOptions) {
    this.wallet = options.wallet;
    this.isUnlocked = options.isUnlocked;
    this.deltaSource = new HistoryDeltaSource(assetStorageAdapter);

    this.queue = new AssetInvalidationQueue<QueueContext>({
      coalesceMs: options.coalesceMs ?? DEFAULT_COALESCE_MS,
      onBalance: async (contexts) => {
        const latest = contexts[contexts.length - 1];
        if (!latest || !this.isRunActive(latest.runId)) {
          return;
        }
        const trace = await runBalanceExecutor(this.wallet, latest.ctx, {
          force: true,
          includeCurve: false,
          shouldCommit: () => this.isRunActive(latest.runId),
        });
        if (!this.isRunActive(latest.runId)) {
          return;
        }
        this.recordDomainBatchEvent(contexts, 'balance', trace);
      },
      onTokens: async (chains, contexts) => {
        const latest = contexts[contexts.length - 1];
        if (!latest || !this.isRunActive(latest.runId)) {
          return;
        }
        const { trace, updatedChains } = await runTokenChainsExecutor(
          this.wallet,
          latest.ctx,
          chains,
          {
            shouldCommit: () => this.isRunActive(latest.runId),
            canWriteDb: () => this.verifyAddressExists(latest.ctx.address),
          }
        );
        if (!this.isRunActive(latest.runId)) {
          return;
        }
        if (updatedChains.length) {
          useConsistencyStore.getState().markChainsUpdated(updatedChains);
        }
        this.recordDomainBatchEvent(contexts, 'tokens', trace, { chains });
      },
      onProtocols: async (projectIds, contexts) => {
        const latest = contexts[contexts.length - 1];
        if (!latest || !this.isRunActive(latest.runId)) {
          return;
        }
        const { trace, updatedProtocolIds } = await runProtocolIdsExecutor(
          this.wallet,
          latest.ctx,
          projectIds,
          {
            shouldCommit: () => this.isRunActive(latest.runId),
            canWriteDb: () => this.verifyAddressExists(latest.ctx.address),
          }
        );
        if (!this.isRunActive(latest.runId)) {
          return;
        }
        if (updatedProtocolIds.length) {
          useConsistencyStore
            .getState()
            .markProtocolsUpdated(updatedProtocolIds);
        }
        this.recordDomainBatchEvent(contexts, 'protocols', trace, {
          projectIds,
        });
      },
    });

    this.watcher = new HistoryWatcher({
      getActiveAddress: () => this.activeCtx?.address ?? null,
      isUnlocked: () => this.isUnlocked(),
      isPollingEnabled: () => useConsistencyStore.getState().pollingEnabled,
      onPollCheck: () => this.checkAndPropagate('poll'),
      onFocusCheck: () => this.checkAndPropagate('focus'),
      onTxCompletedCheck: () => this.checkAndPropagate('tx_completed'),
      onTxCompletedSignal: (delaysMs) => this.recordTxCompletedSignal(delaysMs),
      onPollIntervalChange: (baseIntervalMs) => {
        useConsistencyStore.getState().setCurrentPollIntervalMs(baseIntervalMs);
      },
      onCrossTabMessage: (message) => {
        void this.handleCrossTabMessage(message);
      },
      subscribeCrossTab: (handler) =>
        this.deltaSource.subscribeCrossTab(handler),
    });
  }

  private isRunActive(runId: number): boolean {
    return runId === this.activeRunId && this.isUnlocked() && !!this.activeCtx;
  }

  private async verifyAddressExists(address: string): Promise<boolean> {
    if (typeof this.wallet.hasAddress !== 'function') {
      return true;
    }
    try {
      return await this.wallet.hasAddress(address);
    } catch {
      return true;
    }
  }

  async start(account: Account): Promise<void> {
    if (!this.isUnlocked()) {
      return;
    }
    const nextCtx = buildStorageContext(account);
    if (this.activeCtx?.sessionKey === nextCtx.sessionKey) {
      return;
    }

    this.stop({ clearStore: false });
    this.activeRunId += 1;
    const runId = this.activeRunId;
    this.activeCtx = nextCtx;
    this.bufferedCrossTabMessages = [];
    useConsistencyStore.getState().setActiveSession(nextCtx.sessionKey);

    this.watcher.start();
    await this.bootstrap(nextCtx, runId);
  }

  stop(options?: { clearStore?: boolean; clearDeltaSource?: boolean }) {
    this.activeRunId += 1;
    this.activeCtx = null;
    this.bootstrapping = false;
    this.bufferedCrossTabMessages = [];
    this.checkInFlight = null;
    this.queue.reset();
    this.watcher.stop();
    if (options?.clearStore || options?.clearDeltaSource) {
      this.deltaSource.clearSession();
    }
    if (options?.clearStore) {
      useConsistencyStore.getState().clearSession();
    } else {
      const store = useConsistencyStore.getState();
      store.setBootstrapping(false);
      store.setSyncingHistory(false);
    }
  }

  setPollingEnabled(enabled: boolean) {
    useConsistencyStore.getState().setPollingEnabled(enabled);
    this.watcher.reschedulePoll();
  }

  async manualCheckHistory(): Promise<boolean> {
    this.watcher.notifyActivity();
    return this.checkAndPropagate('manual');
  }

  async manualFullRefresh(): Promise<void> {
    const ctx = this.activeCtx;
    const runId = this.activeRunId;
    if (!ctx || !this.isRunActive(runId)) {
      return;
    }
    this.watcher.notifyActivity();
    await this.runFullRefresh(ctx, runId, 'manual');
  }

  async refreshSingleProtocol(protocolId: string): Promise<void> {
    const ctx = this.activeCtx;
    const runId = this.activeRunId;
    if (!ctx || !protocolId || !this.isRunActive(runId)) {
      return;
    }
    const startedAt = Date.now();
    const { trace, updatedProtocolIds } = await runProtocolIdsExecutor(
      this.wallet,
      ctx,
      [protocolId],
      {
        shouldCommit: () => this.isRunActive(runId),
        canWriteDb: () => this.verifyAddressExists(ctx.address),
      }
    );
    if (!this.isRunActive(runId)) {
      return;
    }
    if (updatedProtocolIds.length) {
      useConsistencyStore.getState().markProtocolsUpdated(updatedProtocolIds);
    }
    useConsistencyStore.getState().recordEvent({
      id: nextEventId(),
      sessionKey: ctx.sessionKey,
      address: ctx.address,
      trigger: 'manual',
      mode: 'delta',
      startedAt,
      finishedAt: Date.now(),
      detectedTxCount: 0,
      ignoredTxCount: 0,
      scope: {
        chains: [],
        projectIds: [protocolId],
        shouldRefreshBalance: false,
      },
      sourceTxs: [],
      steps: {
        history: IDLE_STEP,
        balance: IDLE_STEP,
        tokens: IDLE_STEP,
        protocols: trace,
      },
    });
  }

  private async bootstrap(ctx: AssetStorageContext, runId: number) {
    this.bootstrapping = true;
    const startedAt = Date.now();
    const store = useConsistencyStore.getState();
    store.setBootstrapping(true);

    try {
      const [balanceFresh, tokensFresh, protocolsFresh] = await Promise.all([
        assetStorageAdapter.isBalanceFresh(ctx),
        assetStorageAdapter.isTokensFresh(ctx),
        assetStorageAdapter.isProtocolsFresh(ctx),
      ]);
      if (!this.isRunActive(runId)) {
        return;
      }

      const historyStart = Date.now();
      const [
        balanceTrace,
        tokensTrace,
        protocolsTrace,
        historyTrace,
      ] = await Promise.all([
        balanceFresh
          ? (async (): Promise<ExecutorStepTrace> => {
              // Ensure 24h curve is populated even when balance cache is warm.
              await refreshCurveOnly(this.wallet, ctx, {
                force: false,
                shouldCommit: () => this.isRunActive(runId),
              }).catch(() => undefined);
              return {
                status: 'skipped',
                durationMs: 0,
                detail: 'cache hit',
              };
            })()
          : runBalanceExecutor(this.wallet, ctx, {
              force: false,
              includeCurve: true,
              shouldCommit: () => this.isRunActive(runId),
            }),
        tokensFresh
          ? Promise.resolve<ExecutorStepTrace>({
              status: 'skipped',
              durationMs: 0,
              detail: 'cache hit',
            })
          : runTokenFullExecutor(this.wallet, ctx, {
              shouldCommit: () => this.isRunActive(runId),
              canWriteDb: () => this.verifyAddressExists(ctx.address),
            }),
        protocolsFresh
          ? Promise.resolve<ExecutorStepTrace>({
              status: 'skipped',
              durationMs: 0,
              detail: 'cache hit',
            })
          : runProtocolFullExecutor(this.wallet, ctx, {
              shouldCommit: () => this.isRunActive(runId),
              canWriteDb: () => this.verifyAddressExists(ctx.address),
            }),
        (async (): Promise<ExecutorStepTrace> => {
          try {
            const res = await this.deltaSource.syncHistory({
              sessionKey: ctx.sessionKey,
              address: ctx.address,
              historyInDb: ctx.capabilities.historyInDb,
              openapi: this.wallet.openapi,
              isBootstrap: true,
              shouldCommit: () => this.isRunActive(runId),
            });
            const latestTxTimeSec = await this.getLatestHistoryTimeSec(ctx);
            if (this.isRunActive(runId)) {
              this.watcher.seedFromLastTxTime(latestTxTimeSec);
            }
            return {
              status: 'success',
              durationMs: Date.now() - historyStart,
              detail: res.isInitialSync ? '首次历史同步完成' : '历史水位线就绪',
            };
          } catch (error) {
            return {
              status: 'error',
              durationMs: Date.now() - historyStart,
              error: error instanceof Error ? error.message : String(error),
            };
          }
        })(),
      ]);

      if (!this.isRunActive(runId)) {
        return;
      }

      const now = Date.now();
      store.setLastCheckedAt(now);
      store.recordEvent({
        id: nextEventId(),
        sessionKey: ctx.sessionKey,
        address: ctx.address,
        trigger: 'bootstrap',
        mode: 'bootstrap',
        startedAt,
        finishedAt: now,
        detectedTxCount: 0,
        ignoredTxCount: 0,
        scope: {
          chains: [],
          projectIds: [],
          shouldRefreshBalance: false,
        },
        sourceTxs: [],
        steps: {
          history: historyTrace,
          balance: balanceTrace,
          tokens: tokensTrace,
          protocols: protocolsTrace,
        },
      });
    } finally {
      if (this.isRunActive(runId)) {
        this.bootstrapping = false;
        useConsistencyStore.getState().setBootstrapping(false);
        // Replay any cross-tab delta messages buffered during bootstrap.
        const buffered = this.bufferedCrossTabMessages.splice(0);
        for (const message of buffered) {
          void this.handleCrossTabMessage(message);
        }
      }
    }
  }

  private async runFullRefresh(
    ctx: AssetStorageContext,
    runId: number,
    trigger: SyncTriggerSource
  ) {
    const startedAt = Date.now();
    const store = useConsistencyStore.getState();
    store.setSyncingHistory(true);

    try {
      const historyStart = Date.now();
      const [
        balanceTrace,
        tokensTrace,
        protocolsTrace,
        historyTrace,
      ] = await Promise.all([
        runBalanceExecutor(this.wallet, ctx, {
          force: true,
          includeCurve: true,
          shouldCommit: () => this.isRunActive(runId),
        }),
        runTokenFullExecutor(this.wallet, ctx, {
          shouldCommit: () => this.isRunActive(runId),
          canWriteDb: () => this.verifyAddressExists(ctx.address),
        }),
        runProtocolFullExecutor(this.wallet, ctx, {
          shouldCommit: () => this.isRunActive(runId),
          canWriteDb: () => this.verifyAddressExists(ctx.address),
        }),
        (async (): Promise<ExecutorStepTrace> => {
          try {
            await this.deltaSource.syncHistory({
              sessionKey: ctx.sessionKey,
              address: ctx.address,
              historyInDb: ctx.capabilities.historyInDb,
              openapi: this.wallet.openapi,
              isBootstrap: true,
              shouldCommit: () => this.isRunActive(runId),
            });
            return {
              status: 'success',
              durationMs: Date.now() - historyStart,
              detail: '全量历史同步完成',
            };
          } catch (error) {
            return {
              status: 'error',
              durationMs: Date.now() - historyStart,
              error: error instanceof Error ? error.message : String(error),
            };
          }
        })(),
      ]);

      if (!this.isRunActive(runId)) {
        return;
      }

      const now = Date.now();
      store.setLastCheckedAt(now);
      store.recordEvent({
        id: nextEventId(),
        sessionKey: ctx.sessionKey,
        address: ctx.address,
        trigger,
        mode: 'full_fallback',
        startedAt,
        finishedAt: now,
        detectedTxCount: 0,
        ignoredTxCount: 0,
        scope: {
          chains: [],
          projectIds: [],
          shouldRefreshBalance: true,
        },
        sourceTxs: [],
        steps: {
          history: historyTrace,
          balance: balanceTrace,
          tokens: tokensTrace,
          protocols: protocolsTrace,
        },
      });
    } finally {
      if (this.isRunActive(runId)) {
        useConsistencyStore.getState().setSyncingHistory(false);
      }
    }
  }

  private checkAndPropagate(trigger: SyncTriggerSource): Promise<boolean> {
    if (this.checkInFlight) {
      return this.checkInFlight;
    }
    const ctx = this.activeCtx;
    const runId = this.activeRunId;
    if (!ctx || this.bootstrapping || !this.isRunActive(runId)) {
      return Promise.resolve(false);
    }

    const clearInFlight = () => {
      if (this.checkInFlight === promise) {
        this.checkInFlight = null;
      }
    };

    const promise = (async () => {
      const startedAt = Date.now();
      const store = useConsistencyStore.getState();
      store.setSyncingHistory(true);

      try {
        const delta = await this.deltaSource.syncHistory({
          sessionKey: ctx.sessionKey,
          address: ctx.address,
          historyInDb: ctx.capabilities.historyInDb,
          openapi: this.wallet.openapi,
          isBootstrap: false,
          shouldCommit: () => this.isRunActive(runId),
        });
        if (!this.isRunActive(runId)) {
          return false;
        }
        store.setLastCheckedAt(delta.syncedAt);

        const historyTrace: ExecutorStepTrace = {
          status: 'success',
          durationMs: Date.now() - startedAt,
          detail: delta.requiresFullRefresh
            ? '大量历史补录 → 切换全量刷新'
            : delta.unconsumedRows.length
            ? `发现 +${delta.unconsumedRows.length} 笔新交易`
            : '无新交易',
        };

        return await this.dispatchDeltaResult({
          ctx,
          runId,
          trigger,
          delta,
          historyTrace,
          startedAt,
        });
      } catch (error) {
        if (this.isRunActive(runId)) {
          store.recordEvent({
            id: nextEventId(),
            sessionKey: ctx.sessionKey,
            address: ctx.address,
            trigger,
            mode: 'noop',
            startedAt,
            finishedAt: Date.now(),
            detectedTxCount: 0,
            ignoredTxCount: 0,
            scope: {
              chains: [],
              projectIds: [],
              shouldRefreshBalance: false,
            },
            sourceTxs: [],
            steps: {
              history: {
                status: 'error',
                durationMs: Date.now() - startedAt,
                error: error instanceof Error ? error.message : String(error),
              },
              balance: IDLE_STEP,
              tokens: IDLE_STEP,
              protocols: IDLE_STEP,
            },
          });
        }
        return false;
      } finally {
        if (this.isRunActive(runId)) {
          useConsistencyStore.getState().setSyncingHistory(false);
        }
        clearInFlight();
      }
    })();

    this.checkInFlight = promise;
    return promise;
  }

  private async handleCrossTabMessage(message: unknown) {
    const ctx = this.activeCtx;
    const runId = this.activeRunId;
    if (!ctx || !this.isRunActive(runId) || !ctx.capabilities.historyInDb) {
      return;
    }
    if (this.bootstrapping) {
      this.bufferedCrossTabMessages.push(message);
      return;
    }

    const startedAt = Date.now();
    const delta = await this.deltaSource.resolveCrossTabMessage({
      sessionKey: ctx.sessionKey,
      activeAddress: ctx.address,
      message,
      shouldCommit: () => this.isRunActive(runId),
    });
    if (!delta || !this.isRunActive(runId)) {
      return;
    }

    useConsistencyStore.getState().setLastCheckedAt(delta.syncedAt);
    const historyTrace: ExecutorStepTrace = {
      status: 'success',
      durationMs: Date.now() - startedAt,
      detail: delta.requiresFullRefresh
        ? '跨页大量补录 → 切换全量刷新'
        : `跨页同步发现 +${delta.unconsumedRows.length} 笔新交易`,
    };

    await this.dispatchDeltaResult({
      ctx,
      runId,
      trigger: 'cross_tab',
      delta,
      historyTrace,
      startedAt,
    });
  }

  private recordTxCompletedSignal(delaysMs: number[]) {
    const ctx = this.activeCtx;
    const runId = this.activeRunId;
    if (!ctx || !this.isRunActive(runId)) {
      return;
    }
    const now = Date.now();
    const scheduleLabel = delaysMs
      .map((ms) => `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}s`)
      .join(' / ');
    useConsistencyStore.getState().recordEvent({
      id: nextEventId(),
      sessionKey: ctx.sessionKey,
      address: ctx.address,
      trigger: 'tx_completed',
      mode: 'tx_check',
      startedAt: now,
      finishedAt: now,
      detectedTxCount: 0,
      ignoredTxCount: 0,
      scope: {
        chains: [],
        projectIds: [],
        shouldRefreshBalance: false,
      },
      sourceTxs: [],
      steps: {
        history: {
          status: 'running',
          durationMs: 0,
          detail: `收到交易上链事件 → 将在 ${scheduleLabel} 探测历史`,
        },
        balance: IDLE_STEP,
        tokens: IDLE_STEP,
        protocols: IDLE_STEP,
      },
    });
  }

  private async dispatchDeltaResult(params: {
    ctx: AssetStorageContext;
    runId: number;
    trigger: SyncTriggerSource;
    delta: DeltaSourceResult;
    historyTrace: ExecutorStepTrace;
    startedAt: number;
  }): Promise<boolean> {
    const { ctx, runId, trigger, delta, historyTrace, startedAt } = params;

    if (delta.requiresFullRefresh) {
      if (trigger !== 'poll') {
        this.watcher.notifyActivity();
      }
      await this.runFullRefresh(ctx, runId, trigger);
      return true;
    }

    if (!delta.unconsumedRows.length) {
      useConsistencyStore.getState().recordEvent({
        id: nextEventId(),
        sessionKey: ctx.sessionKey,
        address: ctx.address,
        trigger,
        mode: 'tx_check',
        startedAt,
        finishedAt: Date.now(),
        detectedTxCount: 0,
        ignoredTxCount: 0,
        scope: {
          chains: [],
          projectIds: [],
          shouldRefreshBalance: false,
        },
        sourceTxs: [],
        steps: {
          history: historyTrace,
          balance: IDLE_STEP,
          tokens: IDLE_STEP,
          protocols: IDLE_STEP,
        },
      });
      return false;
    }

    if (trigger !== 'poll') {
      this.watcher.notifyActivity();
    }

    return this.enqueueRows({
      ctx,
      runId,
      trigger,
      rows: delta.unconsumedRows,
      historyTrace,
      startedAt,
    });
  }

  private enqueueRows(params: {
    ctx: AssetStorageContext;
    runId: number;
    trigger: SyncTriggerSource;
    rows: TxHistoryItemRow[];
    historyTrace: ExecutorStepTrace;
    startedAt: number;
  }): boolean {
    const { ctx, runId, trigger, rows, historyTrace, startedAt } = params;
    const scope = extractAssetChanges(rows, ctx.address);

    if (!scope.shouldRefreshBalance) {
      useConsistencyStore.getState().recordEvent({
        id: nextEventId(),
        sessionKey: ctx.sessionKey,
        address: ctx.address,
        trigger,
        mode: 'noop',
        startedAt,
        finishedAt: Date.now(),
        detectedTxCount: rows.length,
        ignoredTxCount: scope.ignoredCount,
        scope: {
          chains: [],
          projectIds: [],
          shouldRefreshBalance: false,
        },
        sourceTxs: [],
        steps: {
          history: {
            ...historyTrace,
            detail: `忽略 ${rows.length} 笔无效交易（诈骗/零值/失败）`,
          },
          balance: IDLE_STEP,
          tokens: IDLE_STEP,
          protocols: IDLE_STEP,
        },
      });
      // Ignored scam/zero/failed txs did not produce a real asset update;
      // return false so TX_COMPLETED burst retries and idle backoff are not disrupted.
      return false;
    }

    const context: QueueContext = {
      runId,
      ctx,
      trigger,
      sourceTxs: scope.sourceTxs,
      historyTrace,
      detectedTxCount: rows.length,
      ignoredTxCount: scope.ignoredCount,
    };

    useConsistencyStore.getState().recordEvent({
      id: nextEventId(),
      sessionKey: ctx.sessionKey,
      address: ctx.address,
      trigger,
      mode: 'tx_check',
      startedAt,
      finishedAt: Date.now(),
      detectedTxCount: rows.length,
      ignoredTxCount: scope.ignoredCount,
      scope: {
        chains: scope.chains,
        projectIds: scope.projectIds,
        shouldRefreshBalance: scope.shouldRefreshBalance,
      },
      sourceTxs: scope.sourceTxs,
      steps: {
        history: {
          ...historyTrace,
          detail: `发现 +${rows.length} 笔新交易 → 已入队刷新资产`,
        },
        balance: IDLE_STEP,
        tokens: IDLE_STEP,
        protocols: IDLE_STEP,
      },
    });

    this.queue.enqueue({
      shouldRefreshBalance: scope.shouldRefreshBalance,
      chains: scope.chains,
      projectIds: scope.projectIds,
      context,
    });

    return true;
  }

  private recordDomainBatchEvent(
    contexts: QueueContext[],
    domain: 'balance' | 'tokens' | 'protocols',
    trace: ExecutorStepTrace,
    scopeOverride?: { chains?: string[]; projectIds?: string[] }
  ) {
    const latest = contexts[contexts.length - 1];
    if (!latest) {
      return;
    }
    const mergedTxs = new Map<string, HistoryTriggerSummary>();
    let detectedTxCount = 0;
    let ignoredTxCount = 0;
    for (const c of contexts) {
      detectedTxCount += c.detectedTxCount;
      ignoredTxCount += c.ignoredTxCount;
      for (const tx of c.sourceTxs) {
        mergedTxs.set(tx._id, tx);
      }
    }

    const now = Date.now();
    const record: ConsistencyEventRecord = {
      id: nextEventId(),
      sessionKey: latest.ctx.sessionKey,
      address: latest.ctx.address,
      trigger: latest.trigger,
      mode: 'delta',
      startedAt: now - trace.durationMs,
      finishedAt: now,
      detectedTxCount,
      ignoredTxCount,
      scope: {
        chains: scopeOverride?.chains ?? [],
        projectIds: scopeOverride?.projectIds ?? [],
        shouldRefreshBalance: domain === 'balance',
      },
      sourceTxs: Array.from(mergedTxs.values()),
      steps: {
        history: latest.historyTrace,
        balance: domain === 'balance' ? trace : IDLE_STEP,
        tokens: domain === 'tokens' ? trace : IDLE_STEP,
        protocols: domain === 'protocols' ? trace : IDLE_STEP,
      },
    };
    useConsistencyStore.getState().recordEvent(record);
  }

  private async getLatestHistoryTimeSec(
    ctx: AssetStorageContext
  ): Promise<number | null> {
    if (ctx.capabilities.historyInDb) {
      const latest = await historyDbService.getLatestItemTime(ctx.address);
      return latest ?? null;
    }
    const mem = assetStorageAdapter.getHistory(ctx.sessionKey);
    return mem[0]?.time_at ?? null;
  }
}

export const createAssetsCoordinator = (options: AssetsCoordinatorOptions) =>
  new AssetsConsistencyCoordinator(options);
