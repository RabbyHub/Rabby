import type {
  TokenPriceRow,
  TokenProfileRow,
  UserBlockEventRow,
  UserTokenBalanceRow,
} from './schema';

/**
 * Dexie 与内存库共用的纯合并、规范化、时间戳校验与留存裁剪规则。
 */

/** Unix 秒上限阈值（1e11 秒约公元 5138 年，用来拦截误传毫秒时间戳） */
export const MAX_UNIX_SEC = 1e11;

/** 单用户区块事件默认留存窗口：90 天（Unix 秒） */
export const EVENT_RETENTION_SECONDS = 90 * 24 * 60 * 60;

/** 单用户区块事件最大留存条数 */
export const MAX_EVENTS_PER_USER = 2_000;

/** 校验并兜底转为 Unix 秒（若传入毫秒则自动降精度并告警） */
export const ensureUnixSec = (value: number, fieldName: string): number => {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  if (value >= MAX_UNIX_SEC) {
    console.warn(
      `[data-arch/storage] 检测到疑似毫秒时间戳 (${fieldName}=${value})，已自动转为 Unix 秒`
    );
    return Math.floor(value / 1000);
  }
  return Math.floor(value);
};

export const normalizeProfileRow = (row: TokenProfileRow): TokenProfileRow => ({
  ...row,
  chain_id: row.chain_id.toLowerCase(),
  token_id: row.token_id.toLowerCase(),
  refreshed_at: ensureUnixSec(row.refreshed_at, 'token_profile.refreshed_at'),
});

export const normalizePriceRow = (row: TokenPriceRow): TokenPriceRow => ({
  ...row,
  chain_id: row.chain_id.toLowerCase(),
  token_id: row.token_id.toLowerCase(),
  time_at: ensureUnixSec(row.time_at, 'token_price.time_at'),
  refreshed_at: ensureUnixSec(row.refreshed_at, 'token_price.refreshed_at'),
});

export const normalizeBalanceRow = (
  row: UserTokenBalanceRow
): UserTokenBalanceRow => ({
  ...row,
  user_id: row.user_id.toLowerCase(),
  chain_id: row.chain_id.toLowerCase(),
  token_id: row.token_id.toLowerCase(),
  amount: Number.isFinite(row.amount) && row.amount > 0 ? row.amount : 0,
  block_timestamp: ensureUnixSec(
    row.block_timestamp,
    'user_token_balance.block_timestamp'
  ),
  refreshed_at: ensureUnixSec(
    row.refreshed_at,
    'user_token_balance.refreshed_at'
  ),
});

export const normalizeEventRow = (
  row: UserBlockEventRow
): UserBlockEventRow => ({
  ...row,
  user_id: row.user_id.toLowerCase(),
  chain_id: row.chain_id.toLowerCase(),
  tx_id: row.tx_id.toLowerCase(),
  event_data: { ...row.event_data },
  block_timestamp: ensureUnixSec(
    row.block_timestamp,
    'user_block_event.block_timestamp'
  ),
  refreshed_at: ensureUnixSec(
    row.refreshed_at,
    'user_block_event.refreshed_at'
  ),
});

/** 余额写入守卫：仅允许同块或更高块高覆盖（防乱序回写） */
export const shouldAcceptBalance = (
  existing: UserTokenBalanceRow | undefined,
  next: UserTokenBalanceRow
): boolean => {
  if (!existing) {
    return true;
  }
  return next.block_height >= existing.block_height;
};

/** 币价合并规则：拦截旧时间戳，并自动保留已有 price_24h_ago 基准 */
export const mergePriceRow = (
  existing: TokenPriceRow | undefined,
  next: TokenPriceRow
): TokenPriceRow | null => {
  if (existing && next.time_at < existing.time_at) {
    return null;
  }
  return {
    ...next,
    price_24h_ago:
      next.price_24h_ago !== undefined
        ? next.price_24h_ago
        : existing?.price_24h_ago,
  };
};

/** 按区块时间、块高、同块序号倒序排列事件 */
export const sortBlockEventsDesc = (
  rows: UserBlockEventRow[]
): UserBlockEventRow[] =>
  [...rows].sort((a, b) => {
    if (b.block_timestamp !== a.block_timestamp) {
      return b.block_timestamp - a.block_timestamp;
    }
    if (b.block_height !== a.block_height) {
      return b.block_height - a.block_height;
    }
    const idxA = Number(a.event_data?.tx_index) || 0;
    const idxB = Number(b.event_data?.tx_index) || 0;
    if (idxB !== idxA) {
      return idxB - idxA;
    }
    return b.event_id.localeCompare(a.event_id);
  });

/**
 * 筛选出超出 90 天或超过单地址 2000 条上限的过期事件（返回待淘汰行）。
 */
export const selectExpiredUserEvents = (
  rows: UserBlockEventRow[],
  nowSec: number,
  retentionSec = EVENT_RETENTION_SECONDS,
  maxRows = MAX_EVENTS_PER_USER
): UserBlockEventRow[] => {
  if (!rows.length) {
    return [];
  }
  const cutoff = Math.max(0, nowSec - retentionSec);
  const sorted = sortBlockEventsDesc(rows);
  const toDelete: UserBlockEventRow[] = [];
  let kept = 0;

  for (const row of sorted) {
    const expiredByTime =
      row.block_timestamp > 0 && row.block_timestamp < cutoff;
    if (expiredByTime || kept >= maxRows) {
      toDelete.push(row);
    } else {
      kept += 1;
    }
  }
  return toDelete;
};
