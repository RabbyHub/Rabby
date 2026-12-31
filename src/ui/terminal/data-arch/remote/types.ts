/**
 * Chaintable 远端 API 契约（唯一远端入口：Function 查询 + 两步式 SSE）。
 * 后续切真实后端时，只需删掉 remote/mock/ 并新增 httpClient.ts 实现本接口。
 */

/** Step 1 提交的订阅条件 */
export interface SubscribeFilter {
  block?: {
    addresses: string[];
    tables: Record<string, { address_fields: string[] }>;
  };
  time?: {
    tables: Record<string, { ids: string[] }>;
  };
}

/** 区块事件单行原始数据 */
export interface RemoteBlockTableRow {
  id: string;
  [key: string]: unknown;
}

/** 区块推送事件：一条链一个区块一批 */
export interface BlockEventPayload {
  chain_id: string;
  block_id: string;
  block_height: number;
  block_timestamp: number; // Unix 秒
  tables: Record<string, RemoteBlockTableRow[]>;
}

/** 定时事件单行数据（币价为浮点数） */
export interface RemoteTimeTableRow {
  id: string;
  time_at: number; // Unix 秒
  value: number;
}

/** 定时推送事件：定时一批 */
export interface TimeEventPayload {
  window_start: number; // Unix 秒
  window_end: number; // Unix 秒
  tables: Record<string, RemoteTimeTableRow[]>;
}

export interface RemoteTokenKey {
  chain_id: string;
  token_id: string;
}

export interface RemoteUserTokenBalance {
  user_id: string;
  chain_id: string;
  token_id: string;
  amount: number;
  raw_amount?: string;
  block_id: string;
  block_height: number;
  block_timestamp: number; // Unix 秒
}

export interface RemoteTokenPrice {
  chain_id: string;
  token_id: string;
  price: number;
  price_24h_ago?: number;
  time_at: number; // Unix 秒
}

export interface RemoteTokenProfile {
  chain_id: string;
  token_id: string;
  name: string;
  symbol: string;
  logo: string;
  decimals: number;
  is_core: boolean;
  is_verified: boolean;
  is_suspicious: boolean;
  protocol_id?: string;
}

export interface RemoteUserBlockEvent {
  user_id: string;
  chain_id: string;
  table_id: string;
  event_id: string;
  event_data: Record<string, unknown>;
  block_id: string;
  block_height: number;
  block_timestamp: number; // Unix 秒
}

export interface CreateSubscriptionResult {
  subscription_id: string;
}

export type ChaintableStreamState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface ChaintableStreamHandlers {
  onBlockEvent: (event: BlockEventPayload) => void;
  onTimeEvent: (event: TimeEventPayload) => void;
  onStateChange?: (state: ChaintableStreamState) => void;
  onDisconnect?: (reason?: string) => void;
  onError?: (error: Error) => void;
}

export interface ChaintableStreamHandle {
  subscriptionId: string;
  close: () => void;
}

export interface ChaintableFunctionMap {
  queryUserTokenBalances: {
    params: { address: string };
    result: RemoteUserTokenBalance[];
  };
  queryTokenProfiles: {
    params: { keys: RemoteTokenKey[] };
    result: RemoteTokenProfile[];
  };
  queryTokenPrices: {
    params: { keys: RemoteTokenKey[] };
    result: RemoteTokenPrice[];
  };
  queryUserBlockEvents: {
    params: { address: string; limit?: number };
    result: RemoteUserBlockEvent[];
  };
}

export type ChaintableFunctionName = keyof ChaintableFunctionMap;

/** Chaintable 客户端统一接口 */
export interface ChaintableClient {
  callFunction<K extends ChaintableFunctionName>(
    name: K,
    params: ChaintableFunctionMap[K]['params']
  ): Promise<ChaintableFunctionMap[K]['result']>;

  /** Step 1：提交订阅条件，换取 subscription_id */
  createSubscription(
    filter: SubscribeFilter
  ): Promise<CreateSubscriptionResult>;

  /** Step 2：凭 subscription_id 打开 SSE 事件流 */
  openEventStream(
    subscriptionId: string,
    handlers: ChaintableStreamHandlers
  ): ChaintableStreamHandle;
}

/** 构造带链后缀的远端表名，如 tx.eth、token_price.arb */
export const formatChainTableId = (
  tablePrefix: string,
  chainId: string
): string => `${tablePrefix}.${chainId.toLowerCase()}`;

/** 解析带链后缀的远端表名，拆分前缀与链 ID */
export const parseChainTableId = (
  tableId: string
): { prefix: string; chainId: string } | null => {
  const dot = tableId.lastIndexOf('.');
  if (dot <= 0 || dot === tableId.length - 1) {
    return null;
  }
  return {
    prefix: tableId.slice(0, dot),
    chainId: tableId.slice(dot + 1).toLowerCase(),
  };
};
