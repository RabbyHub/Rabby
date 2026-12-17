import {
  experimental_streamedQuery,
  queryOptions,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';

import { createQueryKey } from '@/ui/query';
import { wallet } from '@/ui/wallet';

import type {
  StakingPoolCurveMetric,
  StakingPoolDetailResponseApi,
  StakingPoolListResponseApi,
} from './types';
import {
  normalizeStakingFilterList,
  normalizeStakingPool,
  normalizeStakingPoolCurve,
} from './utils/normalize';

export const STAKING_PAGE_SIZE = 50;

export interface StakingListFilters {
  q: string;
  chainId?: string;
  protocolId?: string;
  holdingOnly: boolean;
}

const poolsOf = (page: StakingPoolListResponseApi) =>
  page.pools || page.list || [];

const selectPool = (response: StakingPoolDetailResponseApi) =>
  response?.pool ? normalizeStakingPool(response.pool) : undefined;

const selectPools = (pages: StakingPoolListResponseApi[]) =>
  pages.flatMap(poolsOf).map(normalizeStakingPool);

/**
 * All pools matching the filters, sorted by TVL. Yields the first page as soon
 * as it arrives, then the rest in order while they load concurrently. A failed
 * later page is skipped; a failed first page fails the query.
 */
export const stakingPoolsQueryOptions = (
  address: string | undefined,
  { q, chainId, protocolId, holdingOnly }: StakingListFilters
) => {
  const params = {
    q: q.trim() || undefined,
    chain_id: chainId,
    protocol_id: protocolId,
    user_addr: address,
    holding_only: holdingOnly && address ? true : undefined,
    order_by: 'tvl',
    order: 'desc',
  };
  const fetchPage = (start: number) =>
    wallet.openapi.getStakingPoolList({
      ...params,
      start,
      limit: STAKING_PAGE_SIZE,
    });
  return queryOptions({
    queryKey: createQueryKey('stakingPools', { address }, params),
    queryFn: experimental_streamedQuery({
      refetchMode: 'replace',
      streamFn: async function* () {
        const first = await fetchPage(0);
        yield first;
        const limit = first.page?.limit || STAKING_PAGE_SIZE;
        const total = first.page?.total ?? 0;
        if (poolsOf(first).length < limit) return;
        const rest: Promise<StakingPoolListResponseApi | null>[] = [];
        for (let start = limit; start < total; start += limit) {
          rest.push(fetchPage(start).catch(() => null));
        }
        for (const page of rest) {
          const result = await page;
          if (result) yield result;
        }
      },
    }),
    select: selectPools,
  });
};

export const stakingFiltersQueryOptions = (address: string | undefined) =>
  queryOptions({
    queryKey: createQueryKey('stakingFilters', { address }),
    queryFn: () =>
      wallet.openapi.getStakingFilterList(
        address ? { user_addr: address } : undefined
      ),
    select: normalizeStakingFilterList,
    staleTime: 60 * 1000,
  });

export const stakingPoolQueryOptions = (
  address: string | undefined,
  poolId: string | undefined
) =>
  queryOptions({
    queryKey: createQueryKey('stakingPool', { address }, { poolId }),
    queryFn: () =>
      wallet.openapi.getStakingPool({ pool_id: poolId!, user_addr: address }),
    select: selectPool,
    enabled: !!poolId,
  });

export const stakingCurveQueryOptions = (
  poolId: string | undefined,
  metric: StakingPoolCurveMetric
) =>
  queryOptions({
    queryKey: createQueryKey('stakingPoolCurve', {}, { poolId, metric }),
    queryFn: () =>
      wallet.openapi.getStakingPoolCurve({ pool_id: poolId!, metric }),
    select: normalizeStakingPoolCurve,
    enabled: !!poolId,
  });

/**
 * The pool as a cached list page has it, shown while its detail loads. A list
 * pool has no `actions` or `protocol.about`, so nothing may act on it.
 */
export const getListedStakingPool = (
  queryClient: QueryClient,
  address: string | undefined,
  poolId: string | undefined
): StakingPoolDetailResponseApi | undefined => {
  const lists = queryClient.getQueriesData<StakingPoolListResponseApi[]>({
    queryKey: createQueryKey('stakingPools', { address }),
  });
  for (const [, pages] of lists) {
    const pool = pages?.flatMap(poolsOf).find((item) => item.id === poolId);
    if (pool) {
      return { pool };
    }
  }
  return undefined;
};
