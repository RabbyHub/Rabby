/**
 * 启动门卫：基于 Web Locks API (navigator.locks) 的多 Tab 单写入者选举。
 * 同一时间仅 1 个 Tab 获得 Leader 写入权；关闭、崩溃或 pagehide 时自动释锁交棒。
 */

export type WriterLeadershipRole = 'idle' | 'follower' | 'leader';

export interface LeaderElection {
  getRole(): WriterLeadershipRole;
  start(): void;
  stop(): void;
  subscribe(listener: (role: WriterLeadershipRole) => void): () => void;
}

const DEFAULT_LOCK_NAME = 'rabby:terminal:chaintable-sync-writer';

export class WebLocksLeaderElection implements LeaderElection {
  private readonly lockName: string;
  private readonly listeners = new Set<(role: WriterLeadershipRole) => void>();
  private role: WriterLeadershipRole = 'idle';
  private active = false;
  private runId = 0;
  private releaseLockFn: (() => void) | null = null;
  private abortController: AbortController | null = null;
  private pageHideAttached = false;

  constructor(lockName = DEFAULT_LOCK_NAME) {
    this.lockName = lockName;
  }

  private readonly handlePageHide = () => {
    // 页面进入 bfcache 或卸载时主动释锁，避免饿死其他活跃 Tab
    this.stop();
  };

  getRole(): WriterLeadershipRole {
    return this.role;
  }

  private setRole(next: WriterLeadershipRole): void {
    if (this.role === next) {
      return;
    }
    this.role = next;
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(next);
      } catch (err) {
        console.error('[data-arch/sync] Leader 角色回调异常:', err);
      }
    }
  }

  start(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    const myRun = ++this.runId;

    if (
      !this.pageHideAttached &&
      typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function'
    ) {
      window.addEventListener('pagehide', this.handlePageHide);
      this.pageHideAttached = true;
    }

    const locks =
      typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!locks || typeof locks.request !== 'function') {
      // 无 Web Locks 环境（如 Node 单测）直接作为单进程 Leader
      this.setRole('leader');
      return;
    }

    this.setRole('follower');
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    this.abortController = controller;

    const options: LockOptions = controller
      ? { mode: 'exclusive', signal: controller.signal }
      : { mode: 'exclusive' };

    void locks
      .request(this.lockName, options, async () => {
        if (!this.active || this.runId !== myRun) {
          return;
        }
        // 先绑定释锁句柄再切为 leader，防止监听器内同步调用 stop() 造成死锁
        const holdPromise = new Promise<void>((resolve) => {
          this.releaseLockFn = resolve;
        });
        this.setRole('leader');
        if (!this.active || this.runId !== myRun) {
          if (this.releaseLockFn) {
            const release = this.releaseLockFn;
            this.releaseLockFn = null;
            release();
          }
          return;
        }
        await holdPromise;
      })
      .catch((error: unknown) => {
        if (!this.active || this.runId !== myRun) {
          return;
        }
        const name =
          error && typeof error === 'object' && 'name' in error
            ? String((error as { name?: unknown }).name)
            : '';
        if (name === 'AbortError') {
          return;
        }
        this.setRole('leader');
      });
  }

  stop(): void {
    if (!this.active) {
      return;
    }
    this.active = false;
    this.runId += 1;

    if (
      this.pageHideAttached &&
      typeof window !== 'undefined' &&
      typeof window.removeEventListener === 'function'
    ) {
      window.removeEventListener('pagehide', this.handlePageHide);
      this.pageHideAttached = false;
    }

    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // 忽略中止异常
      }
      this.abortController = null;
    }

    if (this.releaseLockFn) {
      const release = this.releaseLockFn;
      this.releaseLockFn = null;
      release();
    }

    this.setRole('idle');
  }

  subscribe(listener: (role: WriterLeadershipRole) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

/** 确定性手工控制器（供单测与隔离内存模式使用） */
export class ManualLeaderElection implements LeaderElection {
  private readonly listeners = new Set<(role: WriterLeadershipRole) => void>();
  private role: WriterLeadershipRole;

  constructor(initialRole: WriterLeadershipRole = 'leader') {
    this.role = initialRole;
  }

  getRole(): WriterLeadershipRole {
    return this.role;
  }

  setRole(next: WriterLeadershipRole): void {
    if (this.role === next) {
      return;
    }
    this.role = next;
    for (const listener of Array.from(this.listeners)) {
      listener(next);
    }
  }

  start(): void {
    if (this.role === 'idle') {
      this.setRole('leader');
    }
  }

  stop(): void {
    this.setRole('idle');
  }

  subscribe(listener: (role: WriterLeadershipRole) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
