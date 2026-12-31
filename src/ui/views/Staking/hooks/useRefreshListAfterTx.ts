import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { createQueryKey } from '@/ui/query';

import { stakingPoolsQueryOptions } from '../queries';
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
  poolsQuery: UseQueryResult<StakingPool[]>,
  holdingOnly: boolean
) => {
  const queryClient = useQueryClient();
  // A pool missing from the holdings view is one the account does not hold.
  // Missing from any other view, it has no tag to update.
  const listedHolding = (poolId: string) =>
    poolsQuery.data?.find((pool) => pool.id === poolId)?.is_holding ??
    (holdingOnly ? false : undefined);
  const readWaiting = () =>
    readRecentStakingTxs(address).filter(
      (tx) => listedHolding(tx.poolId) === tx.wasHolding
    );
  const waiting = poolsQuery.isFetching ? [] : readWaiting();

  const { data: holdings } = useQuery({
    ...stakingPoolsQueryOptions(address, { q: '', holdingOnly: true }),
    enabled: waiting.length > 0,
    // With only My Holding on, the list is this same query, and each load turns
    // `enabled` off and on. Fresh data keeps that from fetching again at once.
    staleTime: POLL_INTERVAL,
    refetchInterval: () => (readWaiting().length ? POLL_INTERVAL : false),
  });
  const changedPoolIds = holdings
    ? waiting
        .filter(
          (tx) =>
            holdings.some((pool) => pool.id === tx.poolId) !== tx.wasHolding
        )
        .map((tx) => tx.poolId)
        .join()
    : '';

  useEffect(() => {
    if (!address || !changedPoolIds) {
      return;
    }
    forgetRecentStakingTxs(address, changedPoolIds.split(','));
    ['stakingPools', 'stakingFilters'].forEach((resource) => {
      void queryClient.invalidateQueries({
        queryKey: createQueryKey(resource, { address }),
      });
    });
  }, [address, changedPoolIds, queryClient]);
};
