import type { TxHistoryItemRow } from '@/db/schema/history';
import type { AssetInvalidationScope, HistoryTriggerSummary } from '../types';
import { shouldRefreshProtocolForTx } from './protocolFilter';

const isSuspiciousOrUnverifiedToken = (transfer: {
  token?: { is_verified?: boolean | null; is_suspicious?: boolean | null };
}) => {
  const token = transfer.token;
  if (!token) {
    return false;
  }
  return token.is_verified === false || Boolean(token.is_suspicious);
};

const hasMeaningfulExternalTransfer = (item: TxHistoryItemRow): boolean => {
  const transfers = [...(item.receives || []), ...(item.sends || [])];
  if (!transfers.length) {
    return false;
  }
  return transfers.some(
    (transfer) =>
      Number(transfer.amount) > 0 && !isSuspiciousOrUnverifiedToken(transfer)
  );
};

/**
 * Pure Layer 2 parser: maps newly discovered history rows into a deduplicated,
 * minimal asset invalidation scope covering both self-sent transactions and
 * non-scam incoming receives (including legitimate <$0.1 and unpriced tokens).
 */
export const extractAssetChanges = (
  rows: TxHistoryItemRow[],
  ownerAddress: string
): AssetInvalidationScope => {
  const ownerLower = ownerAddress.toLowerCase();
  const chainSet = new Set<string>();
  const projectIdSet = new Set<string>();
  const sourceTxs: HistoryTriggerSummary[] = [];
  let ignoredCount = 0;
  let unclassifiedContractTxCount = 0;

  for (const item of rows) {
    if (!item || !item.chain) {
      ignoredCount += 1;
      continue;
    }

    const fromAddr = item.tx?.from_addr?.toLowerCase();
    const isSelfSent = Boolean(fromAddr && fromAddr === ownerLower);
    const isFailed = item.tx?.status === 0;

    if (!isSelfSent) {
      if (item.is_scam || isFailed) {
        ignoredCount += 1;
        continue;
      }
      const hasTransfer = hasMeaningfulExternalTransfer(item);
      const hasProject = Boolean(item.project_id);
      if (!hasTransfer && !hasProject) {
        ignoredCount += 1;
        continue;
      }
    }

    chainSet.add(item.chain);

    // Owner-sent reverted txs, non-portfolio categories (approve/send/receive/cancel/deploy),
    // pure token-for-token swaps, and known/cached non-portfolio projects never mutate
    // DeFi protocol positions, so skip `/v1/user/protocol` for them while still refreshing
    // chain tokens and balance.
    const projectId = shouldRefreshProtocolForTx(item)
      ? item.project_id!.trim()
      : undefined;
    if (projectId) {
      projectIdSet.add(projectId);
    }

    const isContractInteraction = Boolean(
      item.tx?.to_addr &&
        (item.cate_id === 'contract' ||
          (!item.cate_id && item.tx?.name && item.tx.name !== 'transfer'))
    );
    const unclassifiedContractTx =
      !isFailed && !item.project_id && isContractInteraction;
    if (unclassifiedContractTx) {
      unclassifiedContractTxCount += 1;
    }

    sourceTxs.push({
      _id: item._id,
      id: item.id,
      chain: item.chain,
      time_at: item.time_at,
      project_id: projectId,
      cate_id: item.cate_id,
      isSelfSent,
      unclassifiedContractTx,
    });
  }

  return {
    address: ownerLower,
    chains: Array.from(chainSet),
    projectIds: Array.from(projectIdSet),
    shouldRefreshBalance: sourceTxs.length > 0,
    ignoredCount,
    unclassifiedContractTxCount,
    sourceTxs,
  };
};
