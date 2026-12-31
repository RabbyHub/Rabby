import { nowUnixSec } from './schema';
import type {
  DatabaseChangeEvent,
  LeaderHandshakeState,
  StorageTableName,
} from './schema';

export const STORAGE_BROADCAST_CHANNEL = 'rabby:terminal:chaintable-storage-v1';

type BroadcastEnvelope =
  | { kind: 'db_change'; sender: string; event: DatabaseChangeEvent }
  | { kind: 'leader_status'; sender: string; state: LeaderHandshakeState }
  | { kind: 'follower_hello'; sender: string };

/**
 * 存储变更总线 + 跨 Tab BroadcastChannel 同步。
 * 事务提交后才发变更事件；同时承载 Leader 握手状态，让 Follower 精准感知初始化状态。
 */
export class StorageChangeBus {
  private readonly changeListeners = new Set<
    (event: DatabaseChangeEvent) => void
  >();
  private readonly handshakeListeners = new Set<
    (state: LeaderHandshakeState) => void
  >();
  private readonly tabId = `${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  private channel: BroadcastChannel | null = null;
  private revision = 0;
  private latestLeaderState: LeaderHandshakeState | null = null;
  private isLocalLeaderPublisher = false;

  constructor(channelName?: string) {
    if (channelName && typeof BroadcastChannel !== 'undefined') {
      this.attachChannel(channelName);
    }
  }

  private attachChannel(channelName: string): void {
    try {
      this.channel = new BroadcastChannel(channelName);
      this.channel.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as BroadcastEnvelope | undefined;
        if (!msg || msg.sender === this.tabId) {
          return;
        }
        if (msg.kind === 'db_change' && msg.event) {
          this.dispatchChange({
            ...msg.event,
            revision: ++this.revision,
            source: 'cross_tab',
          });
        } else if (msg.kind === 'leader_status' && msg.state) {
          this.isLocalLeaderPublisher = false;
          this.latestLeaderState = msg.state;
          this.dispatchHandshake(msg.state);
        } else if (
          msg.kind === 'follower_hello' &&
          this.isLocalLeaderPublisher &&
          this.latestLeaderState
        ) {
          // 响应新打开 Follower Tab 的握手查询
          this.postMessage({
            kind: 'leader_status',
            sender: this.tabId,
            state: this.latestLeaderState,
          });
        }
      };
    } catch {
      this.channel = null;
    }
  }

  /** 降级到隔离内存库时禁用跨 Tab 频道，防止内存态 Leader 干扰其他 Dexie Tab */
  disableCrossTab(): void {
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // 忽略关闭异常
      }
      this.channel = null;
    }
  }

  private postMessage(msg: BroadcastEnvelope): void {
    try {
      this.channel?.postMessage(msg);
    } catch {
      // 页面卸载时忽略已关闭频道
    }
  }

  nextRevision(): number {
    this.revision += 1;
    return this.revision;
  }

  emitLocalChange(
    revision: number,
    tables: Set<StorageTableName>,
    affectedUsers: Set<string>,
    affectedChains: Set<string>,
    affectedTokenKeys: Set<string>
  ): void {
    if (tables.size === 0) {
      return;
    }
    const event: DatabaseChangeEvent = {
      revision,
      timestamp: nowUnixSec(),
      tables: Array.from(tables),
      affectedUsers: Array.from(affectedUsers),
      affectedChains: Array.from(affectedChains),
      affectedTokenKeys: Array.from(affectedTokenKeys),
      source: 'local',
    };
    this.dispatchChange(event);
    this.postMessage({ kind: 'db_change', sender: this.tabId, event });
  }

  publishLeaderHandshake(state: LeaderHandshakeState): void {
    this.isLocalLeaderPublisher = state.phase !== 'idle';
    this.latestLeaderState = state;
    this.dispatchHandshake(state);
    this.postMessage({ kind: 'leader_status', sender: this.tabId, state });
  }

  requestLeaderHandshake(): void {
    this.postMessage({ kind: 'follower_hello', sender: this.tabId });
  }

  /** 清空本端 Leader 发布标志与缓存握手态（防锁屏或退位后向其他 Tab 广播旧地址） */
  resetHandshakeState(): void {
    this.isLocalLeaderPublisher = false;
    this.latestLeaderState = null;
  }

  private dispatchChange(event: DatabaseChangeEvent): void {
    for (const listener of Array.from(this.changeListeners)) {
      try {
        listener(event);
      } catch (err) {
        console.error('[data-arch/storage] 变更订阅回调异常:', err);
      }
    }
  }

  private dispatchHandshake(state: LeaderHandshakeState): void {
    for (const listener of Array.from(this.handshakeListeners)) {
      try {
        listener(state);
      } catch (err) {
        console.error('[data-arch/storage] 握手订阅回调异常:', err);
      }
    }
  }

  subscribeChanges(listener: (event: DatabaseChangeEvent) => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  subscribeLeaderHandshake(
    listener: (state: LeaderHandshakeState) => void
  ): () => void {
    this.handshakeListeners.add(listener);
    if (this.latestLeaderState) {
      listener(this.latestLeaderState);
    }
    return () => {
      this.handshakeListeners.delete(listener);
    };
  }

  dispose(): void {
    this.changeListeners.clear();
    this.handshakeListeners.clear();
    this.disableCrossTab();
  }
}
