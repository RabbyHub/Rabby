export const MIN_POLL_INTERVAL_MS = 15_000;
export const MAX_POLL_INTERVAL_MS = 180_000;
export const DEFAULT_BACKOFF_FACTOR = 1.5;
export const DEFAULT_JITTER_RATIO = 0.1;

const HOT_ADDRESS_WINDOW_SEC = 60 * 60; // <= 1h since last tx -> start at min (15s)
const WARM_ADDRESS_WINDOW_SEC = 7 * 24 * 60 * 60; // <= 7d since last tx -> start at 45s
const WARM_START_INTERVAL_MS = 45_000;
const COLD_START_INTERVAL_MS = 90_000;

export type AdaptivePollSchedulerOptions = {
  minIntervalMs?: number;
  maxIntervalMs?: number;
  backoffFactor?: number;
  jitterRatio?: number;
  /** Optional deterministic RNG in [0, 1) for tests; defaults to Math.random. */
  random?: () => number;
};

export type AdaptivePollSnapshot = {
  currentBaseMs: number;
  minIntervalMs: number;
  maxIntervalMs: number;
  consecutiveIdleCount: number;
};

/**
 * Pure standalone adaptive exponential-backoff poll scheduler (MIN=15s, MAX=180s):
 * - Seeds starting interval from address recency (hot <=1h: 15s, warm <=7d: 45s,
 *   cold >7d or 0-tx: 90s).
 * - Backs off by `backoffFactor` (1.5x) on every idle poll (`no new tx`) up to `maxIntervalMs`.
 * - Snaps immediately back to `minIntervalMs` (15s) on any activity signal
 *   (new tx detected, TX_COMPLETED, window focus/visible, cross-tab delta, manual refresh).
 * - Applies bounded +/-10% jitter to actual timer delays to avoid synchronized spikes.
 */
export class AdaptivePollScheduler {
  readonly minIntervalMs: number;
  readonly maxIntervalMs: number;
  readonly backoffFactor: number;
  readonly jitterRatio: number;
  private readonly random: () => number;

  private currentBaseMs: number;
  private consecutiveIdleCount = 0;

  constructor(options: AdaptivePollSchedulerOptions = {}) {
    const min = Math.max(1_000, options.minIntervalMs ?? MIN_POLL_INTERVAL_MS);
    const max = Math.max(min, options.maxIntervalMs ?? MAX_POLL_INTERVAL_MS);
    this.minIntervalMs = min;
    this.maxIntervalMs = max;
    this.backoffFactor = Math.max(
      1,
      options.backoffFactor ?? DEFAULT_BACKOFF_FACTOR
    );
    this.jitterRatio = Math.max(
      0,
      Math.min(0.5, options.jitterRatio ?? DEFAULT_JITTER_RATIO)
    );
    this.random = options.random ?? Math.random;
    this.currentBaseMs = this.minIntervalMs;
  }

  private clamp(ms: number): number {
    return Math.max(
      this.minIntervalMs,
      Math.min(this.maxIntervalMs, Math.round(ms))
    );
  }

  /**
   * Initialize base interval from the address's latest known tx timestamp (seconds).
   * Missing/zero timestamp indicates a 0-tx address and starts in cold tier.
   */
  seedFromLastTxTime(
    lastTxTimeSec?: number | null,
    nowMs = Date.now()
  ): number {
    this.consecutiveIdleCount = 0;
    if (
      typeof lastTxTimeSec !== 'number' ||
      !Number.isFinite(lastTxTimeSec) ||
      lastTxTimeSec <= 0
    ) {
      this.currentBaseMs = this.clamp(COLD_START_INTERVAL_MS);
      return this.currentBaseMs;
    }

    const ageSec = Math.max(0, Math.floor(nowMs / 1000) - lastTxTimeSec);
    if (ageSec <= HOT_ADDRESS_WINDOW_SEC) {
      this.currentBaseMs = this.minIntervalMs;
    } else if (ageSec <= WARM_ADDRESS_WINDOW_SEC) {
      this.currentBaseMs = this.clamp(WARM_START_INTERVAL_MS);
    } else {
      this.currentBaseMs = this.clamp(COLD_START_INTERVAL_MS);
    }
    return this.currentBaseMs;
  }

  /**
   * Call after an idle poll that found no new transactions.
   */
  recordNoNewTx(): number {
    this.consecutiveIdleCount += 1;
    this.currentBaseMs = this.clamp(this.currentBaseMs * this.backoffFactor);
    return this.currentBaseMs;
  }

  /**
   * Call on any activity signal (new tx, TX_COMPLETED, focus, manual check).
   * Immediately snaps back to the shortest interval (`minIntervalMs`).
   */
  recordActivity(): number {
    this.consecutiveIdleCount = 0;
    this.currentBaseMs = this.minIntervalMs;
    return this.currentBaseMs;
  }

  reset(): number {
    this.consecutiveIdleCount = 0;
    this.currentBaseMs = this.minIntervalMs;
    return this.currentBaseMs;
  }

  getCurrentBaseIntervalMs(): number {
    return this.currentBaseMs;
  }

  /**
   * Compute actual timer delay with +/- jitter clamped strictly to [min, max].
   */
  getNextDelayMs(): number {
    if (this.jitterRatio <= 0) {
      return this.currentBaseMs;
    }
    const offset = (this.random() * 2 - 1) * this.jitterRatio;
    return this.clamp(this.currentBaseMs * (1 + offset));
  }

  getSnapshot(): AdaptivePollSnapshot {
    return {
      currentBaseMs: this.currentBaseMs,
      minIntervalMs: this.minIntervalMs,
      maxIntervalMs: this.maxIntervalMs,
      consecutiveIdleCount: this.consecutiveIdleCount,
    };
  }
}
