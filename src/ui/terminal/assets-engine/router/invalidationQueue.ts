export type CoalescedRunMeta = {
  coalescedCount: number;
};

/**
 * Generic single-flight + micro-batch queue for one asset domain.
 * - Coalesces bursts arriving within `coalesceMs` (default 300ms) into one batch.
 * - Guarantees at most one in-flight execution per domain.
 * - Merges new targets arriving while in-flight into `pending` and replays once
 *   the current execution settles, so the last transaction is never lost.
 */
class DomainSingleFlightQueue<TPayload> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private pending: TPayload | null = null;
  private coalescedCount = 0;
  private generation = 0;

  constructor(
    private readonly coalesceMs: number,
    private readonly merge: (a: TPayload, b: TPayload) => TPayload,
    private readonly execute: (
      payload: TPayload,
      meta: CoalescedRunMeta
    ) => Promise<void>
  ) {}

  enqueue(payload: TPayload) {
    this.pending =
      this.pending === null ? payload : this.merge(this.pending, payload);
    this.coalescedCount += 1;

    if (this.inFlight) {
      return;
    }
    this.scheduleFlush();
  }

  reset() {
    this.generation += 1;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
    this.coalescedCount = 0;
    this.inFlight = false;
  }

  isBusy() {
    return this.inFlight || this.pending !== null || this.timer !== null;
  }

  private scheduleFlush() {
    if (this.timer) {
      return;
    }
    if (this.coalesceMs <= 0) {
      void this.flush();
      return;
    }
    const gen = this.generation;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (gen !== this.generation) {
        return;
      }
      void this.flush();
    }, this.coalesceMs);
  }

  private async flush() {
    if (this.inFlight || this.pending === null) {
      return;
    }
    const gen = this.generation;
    const batch = this.pending;
    const count = this.coalescedCount;
    this.pending = null;
    this.coalescedCount = 0;
    this.inFlight = true;

    try {
      await this.execute(batch, { coalescedCount: count });
    } finally {
      if (gen === this.generation) {
        this.inFlight = false;
        if (this.pending !== null) {
          this.scheduleFlush();
        }
      }
    }
  }
}

export type InvalidationQueueHandlers<TContext = unknown> = {
  coalesceMs?: number;
  onBalance: (contexts: TContext[], meta: CoalescedRunMeta) => Promise<void>;
  onTokens: (
    chains: string[],
    contexts: TContext[],
    meta: CoalescedRunMeta
  ) => Promise<void>;
  onProtocols: (
    projectIds: string[],
    contexts: TContext[],
    meta: CoalescedRunMeta
  ) => Promise<void>;
};

type BalancePayload<TContext> = { contexts: TContext[] };
type TokenPayload<TContext> = { chains: Set<string>; contexts: TContext[] };
type ProtocolPayload<TContext> = {
  projectIds: Set<string>;
  contexts: TContext[];
};

/**
 * Three independent per-domain single-flight queues (Balance / Token / Protocol)
 * so a slow `getProtocol` never head-of-line blocks fast `listToken` refreshes.
 */
export class AssetInvalidationQueue<TContext = unknown> {
  private readonly balanceQueue: DomainSingleFlightQueue<
    BalancePayload<TContext>
  >;
  private readonly tokenQueue: DomainSingleFlightQueue<TokenPayload<TContext>>;
  private readonly protocolQueue: DomainSingleFlightQueue<
    ProtocolPayload<TContext>
  >;

  constructor(handlers: InvalidationQueueHandlers<TContext>) {
    const coalesceMs = handlers.coalesceMs ?? 300;

    this.balanceQueue = new DomainSingleFlightQueue<BalancePayload<TContext>>(
      coalesceMs,
      (a, b) => ({ contexts: [...a.contexts, ...b.contexts] }),
      (payload, meta) => handlers.onBalance(payload.contexts, meta)
    );

    this.tokenQueue = new DomainSingleFlightQueue<TokenPayload<TContext>>(
      coalesceMs,
      (a, b) => ({
        chains: new Set([...a.chains, ...b.chains]),
        contexts: [...a.contexts, ...b.contexts],
      }),
      (payload, meta) =>
        handlers.onTokens(Array.from(payload.chains), payload.contexts, meta)
    );

    this.protocolQueue = new DomainSingleFlightQueue<ProtocolPayload<TContext>>(
      coalesceMs,
      (a, b) => ({
        projectIds: new Set([...a.projectIds, ...b.projectIds]),
        contexts: [...a.contexts, ...b.contexts],
      }),
      (payload, meta) =>
        handlers.onProtocols(
          Array.from(payload.projectIds),
          payload.contexts,
          meta
        )
    );
  }

  enqueue(input: {
    shouldRefreshBalance: boolean;
    chains: string[];
    projectIds: string[];
    context: TContext;
  }) {
    if (input.shouldRefreshBalance) {
      this.balanceQueue.enqueue({ contexts: [input.context] });
    }
    if (input.chains.length) {
      this.tokenQueue.enqueue({
        chains: new Set(input.chains),
        contexts: [input.context],
      });
    }
    if (input.projectIds.length) {
      this.protocolQueue.enqueue({
        projectIds: new Set(input.projectIds),
        contexts: [input.context],
      });
    }
  }

  reset() {
    this.balanceQueue.reset();
    this.tokenQueue.reset();
    this.protocolQueue.reset();
  }

  isAnyBusy() {
    return (
      this.balanceQueue.isBusy() ||
      this.tokenQueue.isBusy() ||
      this.protocolQueue.isBusy()
    );
  }
}
