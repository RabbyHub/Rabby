import type { TxHistoryItemRow } from '@/db/schema/history';
import {
  compareHistoryNewestFirst,
  getHasNewTxStartTime,
  getHistoryRetentionStart,
  HISTORY_DELTA_CHANNEL_NAME,
  HISTORY_DELTA_SENDER_ID,
  historyDbService,
  MAX_INCREMENTAL_HISTORY_DELTA,
} from '@/db/services/historyDbService';
import type {
  HistoryDeltaBroadcastMessage,
  HistoryOpenapi,
} from '@/db/services/historyDbService';
import { transformToHistory } from '@/utils/history';
import type { AccountSessionKey, HistoryMemoryBacking } from '../types';

const MAX_CONSUMED_IDS_PER_SESSION = 2000;
const MAX_CONSUMED_SESSIONS = 5;
const MEMORY_PAGE_SIZE = 20;

export type DeltaSourceResult = {
  isInitialSync: boolean;
  requiresFullRefresh: boolean;
  unconsumedRows: TxHistoryItemRow[];
  syncedAt: number;
};

const isValidDeltaMessage = (
  value: unknown
): value is HistoryDeltaBroadcastMessage => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const msg = value as Partial<HistoryDeltaBroadcastMessage>;
  if (
    typeof msg.senderId !== 'string' ||
    typeof msg.address !== 'string' ||
    (msg.mode !== 'delta' && msg.mode !== 'full') ||
    !Array.isArray(msg.ids) ||
    typeof msg.syncedAt !== 'number'
  ) {
    return false;
  }
  return msg.ids.every((id) => typeof id === 'string');
};

/**
 * Layer 1 Delta Source:
 * - For DB-backed accounts: delegates to `historyDbService.syncWithDelta` and
 *   resolves cross-tab BroadcastChannel deltas by primary key `_id`.
 * - For memory-backed accounts (e.g. Watch): polls `hasNewTxFrom` +
 *   `listTxHistory` with retention-safe startTime and diffs `_id`s in memory.
 * - Maintains a bounded per-session `consumedTxIds` set so cold-start history
 *   and duplicate same-tab / cross-tab deliveries never double-trigger assets.
 */
export class HistoryDeltaSource {
  private readonly consumedBySession = new Map<
    AccountSessionKey,
    Set<string>
  >();

  constructor(private readonly memoryBacking: HistoryMemoryBacking) {}

  private getConsumedSet(sessionKey: AccountSessionKey): Set<string> {
    let set = this.consumedBySession.get(sessionKey);
    if (set) {
      // Refresh LRU recency.
      this.consumedBySession.delete(sessionKey);
      this.consumedBySession.set(sessionKey, set);
      return set;
    }
    set = new Set<string>();
    this.consumedBySession.set(sessionKey, set);
    while (this.consumedBySession.size > MAX_CONSUMED_SESSIONS) {
      const oldestKey = this.consumedBySession.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.consumedBySession.delete(oldestKey);
    }
    return set;
  }

  markConsumed(sessionKey: AccountSessionKey, ids: string[]) {
    if (!ids.length) {
      return;
    }
    const set = this.getConsumedSet(sessionKey);
    for (const id of ids) {
      if (set.has(id)) {
        set.delete(id);
      }
      set.add(id);
    }
    while (set.size > MAX_CONSUMED_IDS_PER_SESSION) {
      const oldest = set.values().next().value;
      if (oldest === undefined) {
        break;
      }
      set.delete(oldest);
    }
  }

  filterUnconsumed(
    sessionKey: AccountSessionKey,
    rows: TxHistoryItemRow[]
  ): TxHistoryItemRow[] {
    const set = this.getConsumedSet(sessionKey);
    const unconsumed: TxHistoryItemRow[] = [];
    for (const row of rows) {
      if (!set.has(row._id)) {
        unconsumed.push(row);
      }
    }
    if (unconsumed.length) {
      this.markConsumed(
        sessionKey,
        unconsumed.map((row) => row._id)
      );
    }
    return unconsumed;
  }

  async seedConsumedFromDb(
    sessionKey: AccountSessionKey,
    address: string,
    shouldCommit?: () => boolean
  ) {
    const existing = await historyDbService.queryRecent({
      address,
      limit: MAX_CONSUMED_IDS_PER_SESSION,
    });
    if (shouldCommit && !shouldCommit()) {
      return;
    }
    this.markConsumed(
      sessionKey,
      existing.map((row) => row._id)
    );
  }

  clearSession(sessionKey?: AccountSessionKey) {
    if (sessionKey) {
      this.consumedBySession.delete(sessionKey);
    } else {
      this.consumedBySession.clear();
    }
  }

  async syncHistory(params: {
    sessionKey: AccountSessionKey;
    address: string;
    historyInDb: boolean;
    openapi: HistoryOpenapi;
    isBootstrap?: boolean;
    shouldCommit?: () => boolean;
  }): Promise<DeltaSourceResult> {
    const {
      sessionKey,
      address,
      historyInDb,
      openapi,
      isBootstrap,
      shouldCommit,
    } = params;
    const canCommit = () => (shouldCommit ? shouldCommit() : true);

    if (historyInDb) {
      const delta = await historyDbService.syncWithDelta({ openapi, address });
      if (!canCommit()) {
        return {
          isInitialSync: delta.isInitialSync,
          requiresFullRefresh: false,
          unconsumedRows: [],
          syncedAt: delta.syncedAt,
        };
      }
      if (delta.isInitialSync || isBootstrap) {
        await this.seedConsumedFromDb(sessionKey, address, shouldCommit);
        if (canCommit() && delta.newRows.length) {
          this.markConsumed(
            sessionKey,
            delta.newRows.map((row) => row._id)
          );
        }
        return {
          isInitialSync: delta.isInitialSync,
          requiresFullRefresh: false,
          unconsumedRows: [],
          syncedAt: delta.syncedAt,
        };
      }

      if (delta.requiresFullRefresh) {
        await this.seedConsumedFromDb(sessionKey, address, shouldCommit);
        return {
          isInitialSync: false,
          requiresFullRefresh: true,
          unconsumedRows: [],
          syncedAt: delta.syncedAt,
        };
      }

      const unconsumedRows = this.filterUnconsumed(sessionKey, delta.newRows);
      return {
        isInitialSync: false,
        requiresFullRefresh: false,
        unconsumedRows,
        syncedAt: delta.syncedAt,
      };
    }

    return this.syncMemoryHistory({
      sessionKey,
      address,
      openapi,
      isBootstrap,
      shouldCommit,
    });
  }

  private async syncMemoryHistory(params: {
    sessionKey: AccountSessionKey;
    address: string;
    openapi: HistoryOpenapi;
    isBootstrap?: boolean;
    shouldCommit?: () => boolean;
  }): Promise<DeltaSourceResult> {
    const { sessionKey, address, openapi, isBootstrap, shouldCommit } = params;
    const canCommit = () => (shouldCommit ? shouldCommit() : true);
    const existingRows = this.memoryBacking.getHistory(sessionKey);
    const lastSyncedAt = this.memoryBacking.getHistoryUpdatedAt(sessionKey);
    const isInitialSync = lastSyncedAt === 0;
    const latestTime = existingRows[0]?.time_at ?? 0;

    if (!isInitialSync && latestTime > 0) {
      const probe = await openapi.hasNewTxFrom({
        address,
        startTime: getHasNewTxStartTime(latestTime),
      });
      if (!probe.has_new_tx) {
        const syncedAt = Date.now();
        if (canCommit()) {
          this.memoryBacking.setHistoryUpdatedAt(sessionKey, syncedAt);
        }
        return {
          isInitialSync: false,
          requiresFullRefresh: false,
          unconsumedRows: [],
          syncedAt,
        };
      }
    }

    if (!canCommit()) {
      return {
        isInitialSync,
        requiresFullRefresh: false,
        unconsumedRows: [],
        syncedAt: Date.now(),
      };
    }

    const res = await openapi.listTxHistory({
      id: address,
      start_time: 0,
      page_count: MEMORY_PAGE_SIZE,
    });
    const syncedAt = Date.now();
    if (!canCommit()) {
      return {
        isInitialSync,
        requiresFullRefresh: false,
        unconsumedRows: [],
        syncedAt,
      };
    }
    const retentionStart = getHistoryRetentionStart();
    const filteredList = (res.history_list || []).filter(
      (item) => item.time_at > retentionStart
    );
    const transformed = transformToHistory({
      data: { ...res, history_list: filteredList },
      address,
    }).sort(compareHistoryNewestFirst);

    const insertedRows = this.memoryBacking.upsertHistory(
      sessionKey,
      transformed
    );
    this.memoryBacking.setHistoryUpdatedAt(sessionKey, syncedAt);

    if (isInitialSync || isBootstrap) {
      this.markConsumed(
        sessionKey,
        transformed.map((row) => row._id)
      );
      return {
        isInitialSync,
        requiresFullRefresh: false,
        unconsumedRows: [],
        syncedAt,
      };
    }

    if (insertedRows.length > MAX_INCREMENTAL_HISTORY_DELTA) {
      this.markConsumed(
        sessionKey,
        insertedRows.map((row) => row._id)
      );
      return {
        isInitialSync: false,
        requiresFullRefresh: true,
        unconsumedRows: [],
        syncedAt,
      };
    }

    const unconsumedRows = this.filterUnconsumed(sessionKey, insertedRows);
    return {
      isInitialSync: false,
      requiresFullRefresh: false,
      unconsumedRows,
      syncedAt,
    };
  }

  async resolveCrossTabMessage(params: {
    sessionKey: AccountSessionKey;
    activeAddress: string;
    message: unknown;
    shouldCommit?: () => boolean;
  }): Promise<DeltaSourceResult | null> {
    const { sessionKey, activeAddress, message, shouldCommit } = params;
    const canCommit = () => (shouldCommit ? shouldCommit() : true);
    if (!isValidDeltaMessage(message)) {
      return null;
    }
    // Ignore same-tab echo emitted by this page's own historyDbService.
    if (message.senderId === HISTORY_DELTA_SENDER_ID) {
      return null;
    }
    if (message.address.toLowerCase() !== activeAddress.toLowerCase()) {
      return null;
    }

    if (
      message.mode === 'full' ||
      message.ids.length > MAX_INCREMENTAL_HISTORY_DELTA
    ) {
      await this.seedConsumedFromDb(sessionKey, activeAddress, shouldCommit);
      if (!canCommit()) {
        return null;
      }
      return {
        isInitialSync: false,
        requiresFullRefresh: true,
        unconsumedRows: [],
        syncedAt: message.syncedAt,
      };
    }

    const rows = await historyDbService.getRowsByIds(
      message.ids.slice(0, MAX_INCREMENTAL_HISTORY_DELTA)
    );
    if (!canCommit()) {
      return null;
    }
    const unconsumedRows = this.filterUnconsumed(sessionKey, rows);
    if (!unconsumedRows.length) {
      return null;
    }
    return {
      isInitialSync: false,
      requiresFullRefresh: false,
      unconsumedRows,
      syncedAt: message.syncedAt,
    };
  }

  subscribeCrossTab(onMessage: (message: unknown) => void): () => void {
    if (typeof BroadcastChannel === 'undefined') {
      return () => undefined;
    }
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(HISTORY_DELTA_CHANNEL_NAME);
      const listener = (event: MessageEvent) => {
        onMessage(event.data);
      };
      channel.addEventListener('message', listener);
      return () => {
        channel?.removeEventListener('message', listener);
        channel?.close();
        channel = null;
      };
    } catch {
      channel?.close();
      channel = null;
      return () => undefined;
    }
  }
}
