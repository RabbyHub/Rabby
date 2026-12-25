import type {
  ComplexProtocol,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { BalanceCacheData } from '@/db/schema/balance';
import type { TxHistoryItemRow } from '@/db/schema/history';
import type { CurvePointCollection } from '@/background/service/preference';

export type AccountSessionKey = `${string}:${string}`;

export const buildAccountSessionKey = (
  address: string,
  accountType: string
): AccountSessionKey => `${address.toLowerCase()}:${accountType}`;

export type SyncTriggerSource =
  | 'bootstrap'
  | 'tx_completed'
  | 'focus'
  | 'poll'
  | 'cross_tab'
  | 'manual';

export type StorageCapabilities = {
  historyInDb: boolean;
  tokenInDb: boolean;
  defiInDb: boolean;
  balanceInDb: boolean;
};

export type HistoryTriggerSummary = {
  _id: string;
  id: string;
  chain: string;
  time_at: number;
  project_id?: string | null;
  cate_id?: string | null;
  isSelfSent: boolean;
  unclassifiedContractTx: boolean;
};

export type AssetInvalidationScope = {
  address: string;
  chains: string[];
  projectIds: string[];
  shouldRefreshBalance: boolean;
  ignoredCount: number;
  unclassifiedContractTxCount: number;
  sourceTxs: HistoryTriggerSummary[];
};

export type ExecutorStepStatus =
  | 'idle'
  | 'running'
  | 'success'
  | 'skipped'
  | 'error';

export type ExecutorStepTrace = {
  status: ExecutorStepStatus;
  durationMs: number;
  targets?: string[];
  detail?: string;
  error?: string;
};

export type ConsistencyEventRecord = {
  id: string;
  sessionKey: AccountSessionKey;
  address: string;
  trigger: SyncTriggerSource;
  mode: 'bootstrap' | 'tx_check' | 'delta' | 'full_fallback' | 'noop';
  startedAt: number;
  finishedAt: number;
  detectedTxCount: number;
  ignoredTxCount: number;
  scope: {
    chains: string[];
    projectIds: string[];
    shouldRefreshBalance: boolean;
  };
  sourceTxs: HistoryTriggerSummary[];
  steps: {
    history: ExecutorStepTrace;
    balance: ExecutorStepTrace;
    tokens: ExecutorStepTrace;
    protocols: ExecutorStepTrace;
  };
};

export type MemorySessionData = {
  balance: BalanceCacheData | null;
  balanceUpdatedAt: number;
  tokens: TokenItem[];
  tokensUpdatedAt: number;
  protocols: ComplexProtocol[];
  protocolsUpdatedAt: number;
  history: TxHistoryItemRow[];
  historyUpdatedAt: number;
  curve: CurvePointCollection;
  curveUpdatedAt: number;
};

export type HistoryMemoryBacking = {
  getHistory(sessionKey: AccountSessionKey): TxHistoryItemRow[];
  upsertHistory(
    sessionKey: AccountSessionKey,
    rows: TxHistoryItemRow[]
  ): TxHistoryItemRow[];
  getHistoryUpdatedAt(sessionKey: AccountSessionKey): number;
  setHistoryUpdatedAt(sessionKey: AccountSessionKey, updatedAt: number): void;
};
