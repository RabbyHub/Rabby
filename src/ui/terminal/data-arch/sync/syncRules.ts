import { formatChainTableId, parseChainTableId } from '../remote/types';
import type {
  BlockEventPayload,
  RemoteTokenKey,
  RemoteUserBlockEvent,
  RemoteUserTokenBalance,
  SubscribeFilter,
  TimeEventPayload,
} from '../remote/types';
import { makeTokenKey, nowUnixSec } from '../storage/schema';
import type {
  StorageBatchWrite,
  TokenPriceRow,
  TokenProfileRow,
  UserBlockEventRow,
  UserTokenBalanceRow,
} from '../storage/schema';
import {
  buildFixedTopPriceTables,
  SUPPORTED_BLOCK_CHAINS,
  TOP_100_PRICE_TOKENS,
} from './subscriptionConfig';

/**
 * 纯规则说明书（固定同步规则，零副作用、与 UI 完全无关）：
 * 1. 构造单地址 block + 固定主流 Top-100 time 的订阅条件；
 * 2. 将一批 block_event / time_event 映射为本地 4 表写入结构，并识别缺失的新币资料清单。
 */

export const buildSubscribeFilter = (
  address: string,
  chains: readonly string[] = SUPPORTED_BLOCK_CHAINS,
  topPriceTokens: readonly RemoteTokenKey[] = TOP_100_PRICE_TOKENS
): SubscribeFilter => {
  const normalizedAddr = address.toLowerCase();
  const blockTables: Record<string, { address_fields: string[] }> = {};

  for (const rawChain of chains) {
    const chain = rawChain.toLowerCase();
    blockTables[formatChainTableId('tx', chain)] = {
      address_fields: ['from', 'to'],
    };
    blockTables[formatChainTableId('token_transfer', chain)] = {
      address_fields: ['from', 'to'],
    };
    blockTables[formatChainTableId('token_balance', chain)] = {
      address_fields: ['user_id'],
    };
  }

  return {
    block: {
      addresses: [normalizedAddr],
      tables: blockTables,
    },
    time: {
      tables: buildFixedTopPriceTables(topPriceTokens),
    },
  };
};

const asStr = (val: unknown, fallback = ''): string =>
  typeof val === 'string' ? val : fallback;

const asNum = (val: unknown, fallback = 0): number => {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
};

const collectTokenKeysFromEventData = (
  chainId: string,
  data: Record<string, unknown>,
  out: Map<string, RemoteTokenKey>
): void => {
  const push = (rawTokenId: unknown) => {
    if (typeof rawTokenId === 'string' && rawTokenId.trim()) {
      const tokenId = rawTokenId.trim().toLowerCase();
      out.set(makeTokenKey(chainId, tokenId), {
        chain_id: chainId,
        token_id: tokenId,
      });
    }
  };

  push(data.token_id);
  if (Array.isArray(data.sends)) {
    for (const leg of data.sends) {
      if (leg && typeof leg === 'object') {
        push((leg as { token_id?: unknown }).token_id);
      }
    }
  }
  if (Array.isArray(data.receives)) {
    for (const leg of data.receives) {
      if (leg && typeof leg === 'object') {
        push((leg as { token_id?: unknown }).token_id);
      }
    }
  }
  if (data.token_approve && typeof data.token_approve === 'object') {
    push((data.token_approve as { token_id?: unknown }).token_id);
  }
};

/** 收集初始化快照与事件涉及的全部币种键（供拉取 profile 与 price） */
export const collectReferencedTokenKeys = (
  balances: RemoteUserTokenBalance[],
  events: RemoteUserBlockEvent[],
  extraKeys: readonly RemoteTokenKey[] = []
): RemoteTokenKey[] => {
  const map = new Map<string, RemoteTokenKey>();
  for (const item of extraKeys) {
    const c = item.chain_id.toLowerCase();
    const t = item.token_id.toLowerCase();
    map.set(makeTokenKey(c, t), { chain_id: c, token_id: t });
  }
  for (const bal of balances) {
    const c = bal.chain_id.toLowerCase();
    const t = bal.token_id.toLowerCase();
    map.set(makeTokenKey(c, t), { chain_id: c, token_id: t });
  }
  for (const ev of events) {
    collectTokenKeysFromEventData(
      ev.chain_id.toLowerCase(),
      ev.event_data || {},
      map
    );
  }
  return Array.from(map.values());
};

/** 从单条事件行提取归属的 tx_id */
export const extractTxIdFromEventData = (
  eventData: Record<string, unknown>,
  fallbackEventId: string
): string => {
  const direct = asStr(eventData.tx_id) || asStr(eventData.tx_hash);
  if (direct) {
    return direct.toLowerCase();
  }
  const txObj = eventData.tx as { id?: unknown } | undefined;
  if (txObj && typeof txObj.id === 'string' && txObj.id) {
    return txObj.id.toLowerCase();
  }
  return fallbackEventId.toLowerCase();
};

export interface PlannedSseMutation {
  batch: StorageBatchWrite;
  referencedTokenKeys: RemoteTokenKey[];
  blockEventCount: number;
  timeEventCount: number;
}

/** 将微批合并后的多条 block_event 与 time_event 规划为单次原子写批次 */
export const planSseEventsBatch = (
  activeAddress: string,
  blockEvents: BlockEventPayload[],
  timeEvents: TimeEventPayload[],
  refreshedAt = nowUnixSec()
): PlannedSseMutation => {
  const owner = activeAddress.toLowerCase();
  const userTokenBalances: UserTokenBalanceRow[] = [];
  const userBlockEvents: UserBlockEventRow[] = [];
  const tokenPrices: TokenPriceRow[] = [];
  const referencedMap = new Map<string, RemoteTokenKey>();

  for (const ev of blockEvents) {
    const chainId = ev.chain_id.toLowerCase();

    for (const [tableId, rows] of Object.entries(ev.tables)) {
      const parsed = parseChainTableId(tableId);
      const prefix = parsed?.prefix ?? tableId;
      const rowChain = parsed?.chainId ?? chainId;

      if (prefix === 'token_balance') {
        for (const row of rows) {
          const userId = asStr(row.user_id, owner).toLowerCase();
          const tokenId = asStr(row.token_id).toLowerCase();
          const hasValidAmount =
            typeof row.amount === 'number' ||
            (typeof row.amount === 'string' && row.amount.trim() !== '');
          const parsedAmount = hasValidAmount ? Number(row.amount) : NaN;
          if (
            !userId ||
            !tokenId ||
            !Number.isFinite(parsedAmount) ||
            parsedAmount < 0
          ) {
            continue;
          }
          const balChain = asStr(row.chain_id, rowChain).toLowerCase();
          userTokenBalances.push({
            user_id: userId,
            chain_id: balChain,
            token_id: tokenId,
            amount: parsedAmount,
            raw_amount:
              typeof row.raw_amount === 'string' ? row.raw_amount : undefined,
            block_id: asStr(row.block_id, ev.block_id),
            block_height: asNum(row.block_height, ev.block_height),
            block_timestamp: asNum(row.block_timestamp, ev.block_timestamp),
            refreshed_at: refreshedAt,
          });
          referencedMap.set(makeTokenKey(balChain, tokenId), {
            chain_id: balChain,
            token_id: tokenId,
          });
        }
        continue;
      }

      // tx.<chain> / token_transfer.<chain> 等区块事件原样落入 user_block_event
      for (const row of rows) {
        const eventId = asStr(row.event_id, row.id);
        if (!eventId) {
          continue;
        }
        const eventData =
          row.event_data && typeof row.event_data === 'object'
            ? ({ ...(row.event_data as Record<string, unknown>) } as Record<
                string,
                unknown
              >)
            : ({ ...row } as Record<string, unknown>);
        const rowUser = asStr(row.user_id, owner).toLowerCase();
        const txId = extractTxIdFromEventData(eventData, eventId);

        userBlockEvents.push({
          user_id: rowUser,
          chain_id: rowChain,
          table_id: tableId,
          event_id: eventId,
          tx_id: txId,
          event_data: eventData,
          block_id: asStr(row.block_id, ev.block_id),
          block_height: asNum(row.block_height, ev.block_height),
          block_timestamp: asNum(row.block_timestamp, ev.block_timestamp),
          refreshed_at: refreshedAt,
        });
        collectTokenKeysFromEventData(rowChain, eventData, referencedMap);
      }
    }
  }

  for (const ev of timeEvents) {
    for (const [tableId, rows] of Object.entries(ev.tables)) {
      const parsed = parseChainTableId(tableId);
      if (!parsed || parsed.prefix !== 'token_price') {
        continue;
      }
      const chainId = parsed.chainId;
      for (const row of rows) {
        const tokenId = row.id?.trim().toLowerCase();
        if (!tokenId || !Number.isFinite(row.value) || row.value < 0) {
          continue;
        }
        tokenPrices.push({
          chain_id: chainId,
          token_id: tokenId,
          price: row.value,
          time_at: row.time_at,
          refreshed_at: refreshedAt,
        });
      }
    }
  }

  return {
    batch: {
      userTokenBalances,
      userBlockEvents,
      tokenPrices,
    },
    referencedTokenKeys: Array.from(referencedMap.values()),
    blockEventCount: blockEvents.length,
    timeEventCount: timeEvents.length,
  };
};

/** 筛出本地 token_profile / token_price 尚未收录的新币键 */
export const findMissingTokenKeys = (
  referencedKeys: RemoteTokenKey[],
  existingProfiles: Map<string, TokenProfileRow>,
  existingPrices: Map<string, TokenPriceRow>
): { missingProfiles: RemoteTokenKey[]; missingPrices: RemoteTokenKey[] } => {
  const missingProfiles: RemoteTokenKey[] = [];
  const missingPrices: RemoteTokenKey[] = [];
  for (const item of referencedKeys) {
    const key = makeTokenKey(item.chain_id, item.token_id);
    if (!existingProfiles.has(key)) {
      missingProfiles.push(item);
    }
    if (!existingPrices.has(key)) {
      missingPrices.push(item);
    }
  }
  return { missingProfiles, missingPrices };
};
