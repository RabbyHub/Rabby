import { create } from 'zustand';
import type {
  ComplexProtocol,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { BalanceCacheData } from '@/db/schema/balance';
import type { TxHistoryItemRow } from '@/db/schema/history';
import type { CurvePointCollection } from '@/background/service/preference';
import { compareHistoryNewestFirst } from '@/db/services/historyDbService';
import { MIN_POLL_INTERVAL_MS } from '../ingestion/adaptivePollScheduler';
import type {
  AccountSessionKey,
  ConsistencyEventRecord,
  MemorySessionData,
} from '../types';

const MAX_EVENT_RECORDS = 80;
const MAX_MEMORY_HISTORY_ROWS = 200;
const MAX_CACHED_SESSIONS = 5;
const MAX_TX_TRIGGER_ENTRIES = 120;

const upsertBoundedRecord = <T>(
  record: Record<string, T>,
  key: string,
  value: T,
  maxEntries: number
): Record<string, T> => {
  const next: Record<string, T> = {};
  for (const [k, v] of Object.entries(record)) {
    if (k !== key) {
      next[k] = v;
    }
  }
  next[key] = value;
  const keys = Object.keys(next);
  if (keys.length > maxEntries) {
    const overflow = keys.length - maxEntries;
    for (let i = 0; i < overflow; i += 1) {
      delete next[keys[i]];
    }
  }
  return next;
};

export const EMPTY_TOKENS: TokenItem[] = [];
export const EMPTY_PROTOCOLS: ComplexProtocol[] = [];
export const EMPTY_HISTORY: TxHistoryItemRow[] = [];
export const EMPTY_CURVE: CurvePointCollection = [];
export const EMPTY_EVENTS: ConsistencyEventRecord[] = [];
export const EMPTY_HIGHLIGHTS: Record<string, number> = {};
export const EMPTY_TX_TRIGGERS: Record<
  string,
  { chains: string[]; projectIds: string[]; balance: boolean }
> = {};

const createEmptyMemorySession = (): MemorySessionData => ({
  balance: null,
  balanceUpdatedAt: 0,
  tokens: [],
  tokensUpdatedAt: 0,
  protocols: [],
  protocolsUpdatedAt: 0,
  history: [],
  historyUpdatedAt: 0,
  curve: [],
  curveUpdatedAt: 0,
});

export type ConsistencyStoreState = {
  activeSessionKey: AccountSessionKey | null;
  pollingEnabled: boolean;
  showSyncHighlights: boolean;
  currentPollIntervalMs: number;
  isBootstrapping: boolean;
  isSyncingHistory: boolean;
  lastCheckedAt: number;
  events: ConsistencyEventRecord[];
  recentUpdatedChains: Record<string, number>;
  recentUpdatedProtocolIds: Record<string, number>;
  txTriggersById: Record<
    string,
    { chains: string[]; projectIds: string[]; balance: boolean }
  >;
  memorySessions: Record<string, MemorySessionData>;
  curvesBySession: Record<
    string,
    { data: CurvePointCollection; updatedAt: number }
  >;

  setActiveSession: (sessionKey: AccountSessionKey | null) => void;
  setPollingEnabled: (enabled: boolean) => void;
  setShowSyncHighlights: (enabled: boolean) => void;
  setCurrentPollIntervalMs: (intervalMs: number) => void;
  setBootstrapping: (loading: boolean) => void;
  setSyncingHistory: (syncing: boolean) => void;
  setLastCheckedAt: (timestamp: number) => void;
  recordEvent: (event: ConsistencyEventRecord) => void;
  markChainsUpdated: (chains: string[], timestamp?: number) => void;
  markProtocolsUpdated: (projectIds: string[], timestamp?: number) => void;
  setSessionCurve: (
    sessionKey: AccountSessionKey,
    data: CurvePointCollection,
    updatedAt?: number
  ) => void;

  // Memory-mode table mutations (for non-DB accounts like Watch / Gnosis tokens+defi)
  putMemoryBalance: (
    sessionKey: AccountSessionKey,
    balance: BalanceCacheData,
    updatedAt?: number
  ) => void;
  replaceMemoryTokens: (
    sessionKey: AccountSessionKey,
    tokens: TokenItem[],
    updatedAt?: number
  ) => void;
  replaceMemoryChainTokens: (
    sessionKey: AccountSessionKey,
    chain: string,
    tokens: TokenItem[]
  ) => void;
  replaceMemoryProtocols: (
    sessionKey: AccountSessionKey,
    protocols: ComplexProtocol[],
    updatedAt?: number
  ) => void;
  upsertMemoryProtocol: (
    sessionKey: AccountSessionKey,
    protocol: ComplexProtocol
  ) => void;
  removeMemoryProtocol: (
    sessionKey: AccountSessionKey,
    protocolId: string
  ) => void;
  upsertMemoryHistory: (
    sessionKey: AccountSessionKey,
    rows: TxHistoryItemRow[]
  ) => TxHistoryItemRow[];
  setMemoryHistoryUpdatedAt: (
    sessionKey: AccountSessionKey,
    updatedAt: number
  ) => void;

  clearSession: () => void;
};

export const useConsistencyStore = create<ConsistencyStoreState>(
  (set, get) => ({
    activeSessionKey: null,
    pollingEnabled: true,
    showSyncHighlights: false,
    currentPollIntervalMs: MIN_POLL_INTERVAL_MS,
    isBootstrapping: false,
    isSyncingHistory: false,
    lastCheckedAt: 0,
    events: EMPTY_EVENTS,
    recentUpdatedChains: EMPTY_HIGHLIGHTS,
    recentUpdatedProtocolIds: EMPTY_HIGHLIGHTS,
    txTriggersById: EMPTY_TX_TRIGGERS,
    memorySessions: {},
    curvesBySession: {},

    setActiveSession: (sessionKey) =>
      set((state) => {
        if (state.activeSessionKey === sessionKey) {
          return state;
        }
        return {
          activeSessionKey: sessionKey,
          currentPollIntervalMs: MIN_POLL_INTERVAL_MS,
          isBootstrapping: false,
          isSyncingHistory: false,
          lastCheckedAt: 0,
          events: EMPTY_EVENTS,
          recentUpdatedChains: EMPTY_HIGHLIGHTS,
          recentUpdatedProtocolIds: EMPTY_HIGHLIGHTS,
          txTriggersById: EMPTY_TX_TRIGGERS,
        };
      }),

    setPollingEnabled: (enabled) => set({ pollingEnabled: enabled }),
    setShowSyncHighlights: (enabled) => set({ showSyncHighlights: enabled }),
    setCurrentPollIntervalMs: (intervalMs) =>
      set((state) =>
        state.currentPollIntervalMs === intervalMs
          ? state
          : { currentPollIntervalMs: intervalMs }
      ),
    setBootstrapping: (loading) => set({ isBootstrapping: loading }),
    setSyncingHistory: (syncing) => set({ isSyncingHistory: syncing }),
    setLastCheckedAt: (timestamp) => set({ lastCheckedAt: timestamp }),

    recordEvent: (event) =>
      set((state) => {
        if (state.activeSessionKey !== event.sessionKey) {
          return state;
        }
        let nextTriggers = state.txTriggersById;
        if (event.mode === 'delta' && event.sourceTxs.length) {
          nextTriggers = { ...state.txTriggersById };
          for (const tx of event.sourceTxs) {
            delete nextTriggers[tx._id];
            nextTriggers[tx._id] = {
              chains: [tx.chain],
              projectIds: tx.project_id ? [tx.project_id] : [],
              balance: true,
            };
          }
          const triggerKeys = Object.keys(nextTriggers);
          if (triggerKeys.length > MAX_TX_TRIGGER_ENTRIES) {
            const overflow = triggerKeys.length - MAX_TX_TRIGGER_ENTRIES;
            for (let i = 0; i < overflow; i += 1) {
              delete nextTriggers[triggerKeys[i]];
            }
          }
        }
        return {
          events: [event, ...state.events].slice(0, MAX_EVENT_RECORDS),
          txTriggersById: nextTriggers,
        };
      }),

    markChainsUpdated: (chains, timestamp = Date.now()) =>
      set((state) => {
        if (!chains.length) {
          return state;
        }
        const next = { ...state.recentUpdatedChains };
        for (const chain of chains) {
          next[chain] = timestamp;
        }
        return { recentUpdatedChains: next };
      }),

    markProtocolsUpdated: (projectIds, timestamp = Date.now()) =>
      set((state) => {
        if (!projectIds.length) {
          return state;
        }
        const next = { ...state.recentUpdatedProtocolIds };
        for (const id of projectIds) {
          next[id.toLowerCase()] = timestamp;
        }
        return { recentUpdatedProtocolIds: next };
      }),

    setSessionCurve: (sessionKey, data, updatedAt = Date.now()) =>
      set((state) => ({
        curvesBySession: upsertBoundedRecord(
          state.curvesBySession,
          sessionKey,
          { data, updatedAt },
          MAX_CACHED_SESSIONS
        ),
      })),

    putMemoryBalance: (sessionKey, balance, updatedAt = Date.now()) =>
      set((state) => {
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              balance,
              balanceUpdatedAt: updatedAt,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    replaceMemoryTokens: (sessionKey, tokens, updatedAt = Date.now()) =>
      set((state) => {
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              tokens,
              tokensUpdatedAt: updatedAt,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    replaceMemoryChainTokens: (sessionKey, chain, tokens) =>
      set((state) => {
        if (!chain) {
          return state;
        }
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        const others = current.tokens.filter((item) => item.chain !== chain);
        const chainTokens = tokens.filter((item) => item.chain === chain);
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              tokens: [...others, ...chainTokens],
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    replaceMemoryProtocols: (sessionKey, protocols, updatedAt = Date.now()) =>
      set((state) => {
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              protocols,
              protocolsUpdatedAt: updatedAt,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    upsertMemoryProtocol: (sessionKey, protocol) =>
      set((state) => {
        if (
          !protocol?.id ||
          !protocol?.chain ||
          !Array.isArray(protocol.portfolio_item_list) ||
          !protocol.portfolio_item_list.length
        ) {
          return state;
        }
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        const targetId = protocol.id.toLowerCase();
        const nextProtocols = current.protocols.filter(
          (item) => item.id.toLowerCase() !== targetId
        );
        nextProtocols.push(protocol);
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              protocols: nextProtocols,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    removeMemoryProtocol: (sessionKey, protocolId) =>
      set((state) => {
        if (!protocolId) {
          return state;
        }
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        const targetId = protocolId.toLowerCase();
        const nextProtocols = current.protocols.filter(
          (item) => item.id.toLowerCase() !== targetId
        );
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              protocols: nextProtocols,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    upsertMemoryHistory: (sessionKey, rows) => {
      if (!rows.length) {
        return [];
      }
      const state = get();
      const current =
        state.memorySessions[sessionKey] || createEmptyMemorySession();
      const byId = new Map<string, TxHistoryItemRow>();
      for (const existing of current.history) {
        byId.set(existing._id, existing);
      }

      const inserted: TxHistoryItemRow[] = [];
      for (const row of rows) {
        if (!byId.has(row._id)) {
          inserted.push(row);
        }
        byId.set(row._id, row);
      }

      const merged = Array.from(byId.values())
        .sort(compareHistoryNewestFirst)
        .slice(0, MAX_MEMORY_HISTORY_ROWS);

      set((prev) => {
        const latest =
          prev.memorySessions[sessionKey] || createEmptyMemorySession();
        return {
          memorySessions: upsertBoundedRecord(
            prev.memorySessions,
            sessionKey,
            {
              ...latest,
              history: merged,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      });

      return inserted;
    },

    setMemoryHistoryUpdatedAt: (sessionKey, updatedAt) =>
      set((state) => {
        const current =
          state.memorySessions[sessionKey] || createEmptyMemorySession();
        return {
          memorySessions: upsertBoundedRecord(
            state.memorySessions,
            sessionKey,
            {
              ...current,
              historyUpdatedAt: updatedAt,
            },
            MAX_CACHED_SESSIONS
          ),
        };
      }),

    clearSession: () =>
      set({
        activeSessionKey: null,
        showSyncHighlights: false,
        currentPollIntervalMs: MIN_POLL_INTERVAL_MS,
        isBootstrapping: false,
        isSyncingHistory: false,
        lastCheckedAt: 0,
        events: EMPTY_EVENTS,
        recentUpdatedChains: EMPTY_HIGHLIGHTS,
        recentUpdatedProtocolIds: EMPTY_HIGHLIGHTS,
        txTriggersById: EMPTY_TX_TRIGGERS,
        memorySessions: {},
        curvesBySession: {},
      }),
  })
);
