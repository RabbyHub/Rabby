import type {
  ComplexProtocol,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { TxHistoryItemRow } from '@/db/schema/history';

/**
 * Matches DeBankCore `/v1/user/total_balance` token formula (`is_all=False`):
 * only counts tokens with `is_core === true` and `is_verified !== false`.
 */
export const computeCoreTokenUsdTotal = (tokens: TokenItem[]): number => {
  let total = 0;
  for (const token of tokens) {
    if (token.is_core !== true || token.is_verified === false) {
      continue;
    }
    const usd = (Number(token.price) || 0) * (Number(token.amount) || 0);
    if (Number.isFinite(usd) && usd > 0) {
      total += usd;
    }
  }
  return total;
};

/**
 * Matches DeBankCore `/v1/user/total_balance` DeFi formula (`position.py`):
 * clamps negative net_usd_value to 0 per individual portfolio position (not per project).
 */
export const computePositionClampedProtocolUsdTotal = (
  protocols: ComplexProtocol[]
): number => {
  let total = 0;
  for (const protocol of protocols) {
    const items = protocol?.portfolio_item_list;
    if (!Array.isArray(items)) {
      continue;
    }
    for (const item of items) {
      const net = Number(item?.stats?.net_usd_value) || 0;
      if (Number.isFinite(net) && net > 0) {
        total += net;
      }
    }
  }
  return total;
};

/**
 * Matches a single token against a transaction row (sends, receives, or approve),
 * mirroring `historyDbService.queryRecent`'s `tokenId` filter for memory-backed accounts.
 */
export const matchesHistoryToken = (
  item: Pick<TxHistoryItemRow, 'sends' | 'receives' | 'token_approve'>,
  tokenId?: string
): boolean => {
  if (!tokenId) {
    return true;
  }
  const normalized = tokenId.toLowerCase();
  return (
    Boolean(
      item.sends?.some((t) => t.token_id?.toLowerCase() === normalized)
    ) ||
    Boolean(
      item.receives?.some((t) => t.token_id?.toLowerCase() === normalized)
    ) ||
    item.token_approve?.token_id?.toLowerCase() === normalized
  );
};
