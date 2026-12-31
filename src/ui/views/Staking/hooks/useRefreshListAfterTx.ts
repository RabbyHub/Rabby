import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { UseQueryResult } from '@tanstack/react-query';

import { createQueryKey } from '@/ui/query';

import { stakingHeldPoolIdsQueryOptions } from '../queries';
import type { StakingPool } from '../types';
import { readRecentStakingTxTime } from '../utils/lastTx';

const POLL_INTERVAL = 5000;

/**
 * Keeps the list's holding tags right for a few minutes after a tx. The list
 * loads when it opens, which can be before the tx lands or before the backend
 * counts it. This polls the account's holdings, one small request, and reloads
 * the list, one request per 50 pools, when they differ.
 *
 * It does not try to tell when the backend is done: after a deposit and a full
 * withdraw, the holdings can read "not held", "held" and "not held" again.
 */
export const useRefreshListAfterTx = (
  address: string | undefined,
  { data: pools, isFetching }: UseQueryResult<StakingPool[]>
) => {
  const queryClient = useQueryClient();
  const since = readRecentStakingTxTime(address);
  const { data: heldPoolIds } = useQuery({
    ...stakingHeldPoolIdsQueryOptions(address, since),
    enabled: !!since && !isFetching,
    refetchInterval: () =>
      readRecentStakingTxTime(address) ? POLL_INTERVAL : false,
  });
  // Query keeps the same array while the ids are the same, so this acts once
  // per change, even if a filtered list never shows some of the held pools.
  const handled = useRef<string[]>(undefined);

  useEffect(() => {
    if (!heldPoolIds || isFetching || handled.current === heldPoolIds) {
      return;
    }
    handled.current = heldPoolIds;
    // The protocol filter marks held protocols.
    void queryClient.invalidateQueries({
      queryKey: createQueryKey('stakingFilters', { address }),
    });
    const listed = new Set(
      pools?.filter((pool) => pool.is_holding).map((pool) => pool.id)
    );
    if (
      listed.size !== heldPoolIds.length ||
      heldPoolIds.some((id) => !listed.has(id))
    ) {
      void queryClient.invalidateQueries({
        queryKey: createQueryKey('stakingPools', { address }),
      });
    }
  }, [address, heldPoolIds, isFetching, pools, queryClient]);
};
