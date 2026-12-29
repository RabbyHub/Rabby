/**
 * 断线重连指数退避计时器（含 ±20% 随机抖动防惊群，单生命周期严格仅 1 个定时器）。
 */

export const DEFAULT_BACKOFF_STEPS_MS = [2_000, 5_000, 15_000, 30_000] as const;

export interface ReconnectBackoffOptions {
  stepsMs?: readonly number[];
  /** 随机抖动比例，默认 0.2（±20%） */
  jitterRatio?: number;
  /** 可注入随机源（便于单测稳定断言） */
  random?: () => number;
}

export class ReconnectBackoff {
  private readonly stepsMs: readonly number[];
  private readonly jitterRatio: number;
  private readonly random: () => number;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: ReconnectBackoffOptions = {}) {
    this.stepsMs = options.stepsMs ?? DEFAULT_BACKOFF_STEPS_MS;
    this.jitterRatio = options.jitterRatio ?? 0.2;
    this.random = options.random ?? Math.random;
  }

  /** 计算下一次带 ±jitterRatio 抖动的等待时间（毫秒） */
  computeNextDelayMs(): number {
    const idx = Math.min(this.attempt, this.stepsMs.length - 1);
    const base = this.stepsMs[idx] ?? 2_000;
    if (base <= 0) {
      return 0;
    }
    const factor = 1 + (this.random() * 2 - 1) * this.jitterRatio;
    return Math.max(0, Math.round(base * factor));
  }

  /** 调度一次重连（若已有待执行定时器则先覆盖，保证单生命周期仅 1 个） */
  schedule(callback: () => void): number {
    this.cancel();
    const delayMs = this.computeNextDelayMs();
    this.attempt += 1;
    if (delayMs <= 0) {
      callback();
      return 0;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      callback();
    }, delayMs);
    return delayMs;
  }

  /** 连接稳定后重置退避阶梯 */
  reset(): void {
    this.cancel();
    this.attempt = 0;
  }

  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  getAttemptCount(): number {
    return this.attempt;
  }
}
