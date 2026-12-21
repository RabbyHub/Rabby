import { EVENTS } from '@/constant/events';
import eventBus from '@/eventBus';

const FOCUS_DEBOUNCE_MS = 3_000;
const TX_COMPLETED_BURST_DELAYS_MS = [2_500, 6_000, 12_000];
export const DEFAULT_POLL_INTERVAL_MS = 20_000;
export const ZERO_TX_POLL_INTERVAL_MS = 45_000;

export type HistoryWatcherCallbacks = {
  getActiveAddress: () => string | null;
  isUnlocked: () => boolean;
  isPollingEnabled: () => boolean;
  hasZeroHistory: () => boolean;
  onPollCheck: () => Promise<boolean>;
  onFocusCheck: () => Promise<boolean>;
  onTxCompletedCheck: () => Promise<boolean>;
  onTxCompletedSignal?: (delaysMs: number[]) => void;
  onCrossTabMessage: (message: unknown) => void;
  subscribeCrossTab: (handler: (message: unknown) => void) => () => void;
};

const isDocumentVisible = () =>
  typeof document === 'undefined' || document.visibilityState === 'visible';

/**
 * Layer 1 Watcher:
 * Coordinates the 3 live triggers + cross-tab channel without touching assets:
 * 1) `EVENTS.TX_COMPLETED` (filtered to active address) -> 2.5s/6s/12s burst
 *    stopping immediately once a new tx is observed.
 * 2) `window focus` / `visibilitychange` (visible) -> 3s debounced check.
 * 3) Visible-only polling -> 20s (backs off to 45s for 0-tx addresses).
 * 4) Cross-tab BroadcastChannel wakeups.
 */
export class HistoryWatcher {
  private started = false;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollGeneration = 0;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private burstTimers: Array<ReturnType<typeof setTimeout>> = [];
  private burstGeneration = 0;
  private unsubCrossTab: (() => void) | null = null;

  constructor(private readonly callbacks: HistoryWatcherCallbacks) {}

  start() {
    if (this.started) {
      return;
    }
    this.started = true;

    eventBus.addEventListener(EVENTS.TX_COMPLETED, this.handleTxCompleted);
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', this.handleFocusOrVisible);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleFocusOrVisible);
    }
    this.unsubCrossTab = this.callbacks.subscribeCrossTab((message) => {
      if (!this.started || !this.callbacks.isUnlocked()) {
        return;
      }
      this.callbacks.onCrossTabMessage(message);
    });

    this.scheduleNextPoll();
  }

  stop() {
    if (!this.started) {
      return;
    }
    this.started = false;
    eventBus.removeEventListener(EVENTS.TX_COMPLETED, this.handleTxCompleted);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', this.handleFocusOrVisible);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener(
        'visibilitychange',
        this.handleFocusOrVisible
      );
    }
    this.unsubCrossTab?.();
    this.unsubCrossTab = null;

    this.clearTimers();
  }

  reschedulePoll() {
    if (!this.started) {
      return;
    }
    this.pollGeneration += 1;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.scheduleNextPoll();
  }

  cancelBurst() {
    this.burstGeneration += 1;
    for (const timer of this.burstTimers) {
      clearTimeout(timer);
    }
    this.burstTimers = [];
  }

  private clearTimers() {
    this.pollGeneration += 1;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    this.cancelBurst();
  }

  private scheduleNextPoll() {
    if (!this.started || !this.callbacks.isPollingEnabled()) {
      return;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    const gen = ++this.pollGeneration;
    const delayMs = this.callbacks.hasZeroHistory()
      ? ZERO_TX_POLL_INTERVAL_MS
      : DEFAULT_POLL_INTERVAL_MS;

    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      if (!this.started || gen !== this.pollGeneration) {
        return;
      }
      if (
        this.callbacks.isUnlocked() &&
        this.callbacks.isPollingEnabled() &&
        isDocumentVisible()
      ) {
        try {
          await this.callbacks.onPollCheck();
        } catch {
          // Coordinator records error trace; keep polling loop alive.
        }
      }
      if (!this.started || gen !== this.pollGeneration) {
        return;
      }
      this.scheduleNextPoll();
    }, delayMs);
  }

  private handleFocusOrVisible = () => {
    if (!this.started || !this.callbacks.isUnlocked() || !isDocumentVisible()) {
      return;
    }
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
    }
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null;
      if (
        !this.started ||
        !this.callbacks.isUnlocked() ||
        !isDocumentVisible()
      ) {
        return;
      }
      void this.callbacks.onFocusCheck().catch(() => undefined);
    }, FOCUS_DEBOUNCE_MS);
  };

  private handleTxCompleted = (payload?: { address?: string }) => {
    if (!this.started || !this.callbacks.isUnlocked()) {
      return;
    }
    const activeAddress = this.callbacks.getActiveAddress();
    const txAddress = payload?.address;
    if (
      !activeAddress ||
      !txAddress ||
      activeAddress.toLowerCase() !== txAddress.toLowerCase()
    ) {
      return;
    }

    this.cancelBurst();
    const burstGen = this.burstGeneration;
    this.callbacks.onTxCompletedSignal?.(TX_COMPLETED_BURST_DELAYS_MS);

    TX_COMPLETED_BURST_DELAYS_MS.forEach((delayMs) => {
      const timer = setTimeout(async () => {
        if (
          !this.started ||
          burstGen !== this.burstGeneration ||
          !this.callbacks.isUnlocked()
        ) {
          return;
        }
        try {
          const foundNew = await this.callbacks.onTxCompletedCheck();
          if (foundNew && burstGen === this.burstGeneration) {
            this.cancelBurst();
          }
        } catch {
          // Allow remaining burst attempts to retry on transient error.
        }
      }, delayMs);
      this.burstTimers.push(timer);
    });
  };
}
