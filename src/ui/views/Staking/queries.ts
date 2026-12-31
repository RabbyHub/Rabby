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

/** Where each page after the first starts. */
const laterPageStarts = (first: StakingPoolListResponseApi) => {
  const limit = first.page?.limit || STAKING_PAGE_SIZE;
  const total = first.page?.total ?? 0;
  const starts: number[] = [];
  if (poolsOf(first).length >= limit) {
    for (let start = limit; start < total; start += limit) {
      starts.push(start);
    }
  }
  return starts;
};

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
        const rest = laterPageStarts(first).map((start) =>
          fetchPage(start).catch(() => null)
        );
        for (const page of rest) {
          const result = await page;
          if (result) yield result;
        }
      },
    }),
    select: selectPools,
  });
};

/**
 * Ids of every pool the account holds, read after a tx submitted at `since`.
 * A pool missing here has to mean "not held": `since` is in the key so that no
 * result from before the tx can answer, and a failed page fails the read.
 */
export const stakingHeldPoolIdsQueryOptions = (
  address: string | undefined,
  since: number | undefined
) =>
  queryOptions({
    queryKey: createQueryKey('stakingHeldPoolIds', { address }, { since }),
    queryFn: async () => {
      const fetchPage = (start: number) =>
        wallet.openapi.getStakingPoolList({
          user_addr: address,
          holding_only: true,
          order_by: 'tvl',
          order: 'desc',
          start,
          limit: STAKING_PAGE_SIZE,
        });
      const first = await fetchPage(0);
      const rest = await Promise.all(laterPageStarts(first).map(fetchPage));
      return [first, ...rest].flatMap(poolsOf).map((pool) => pool.id);
    },
  });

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
