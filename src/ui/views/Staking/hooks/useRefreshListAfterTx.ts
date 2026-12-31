import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { createQueryKey } from '@/ui/query';

import { stakingHeldPoolIdsQueryOptions } from '../queries';
import type { StakingPool } from '../types';
import {
  forgetRecentStakingTxs,
  readRecentStakingTxs,
} from '../utils/recentTxs';

const POLL_INTERVAL = 5000;

/**
 * Refreshes the pool list once the backend shows the effect of a recent tx.
 * The list loads when it opens, which can be before the tx lands or before the
 * backend counts it. Until then this polls the account's holdings, one small
 * request, and not the whole list, which takes one request per 50 pools.
 */
export const useRefreshListAfterTx = (
  address: string | undefined,
  { data: pools, isFetching }: UseQueryResult<StakingPool[]>
) => {
  const queryClient = useQueryClient();
  const txs = readRecentStakingTxs(address);
  const { data: heldPoolIds } = useQuery({
    ...stakingHeldPoolIdsQueryOptions(address, txs[0]?.submittedAt),
    enabled: txs.length > 0 && !isFetching,
    refetchInterval: () =>
      readRecentStakingTxs(address).length ? POLL_INTERVAL : false,
  });

  // Only the holdings read ends the wait. The list may skip a failed page.
  const changed =
    heldPoolIds && !isFetching
      ? txs.filter((tx) => heldPoolIds.includes(tx.poolId) !== tx.wasHolding)
      : [];
  const changedPoolIds = changed.map((tx) => tx.poolId).join();
  // A pool this view lacks may belong in it now, or be on a skipped page.
  const listOutdated = changed.some(
    (tx) =>
      pools?.find((pool) => pool.id === tx.poolId)?.is_holding !==
      !tx.wasHolding
  );

  useEffect(() => {
    if (!address || !changedPoolIds) {
      return;
    }
    forgetRecentStakingTxs(address, changedPoolIds.split(','));
    void queryClient.invalidateQueries({
      queryKey: createQueryKey('stakingFilters', { address }),
    });
    if (listOutdated) {
      void queryClient.invalidateQueries({
        queryKey: createQueryKey('stakingPools', { address }),
      });
    }
  }, [address, changedPoolIds, listOutdated, queryClient]);
};
