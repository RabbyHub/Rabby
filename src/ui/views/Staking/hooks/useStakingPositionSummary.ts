import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useMemoizedFn, useRequest } from 'ahooks';
import BigNumber from 'bignumber.js';
import { formatUnits } from 'ethers/lib/utils';

import type { Account } from '@/background/service/preference';
import { createQueryKey } from '@/ui/query';
import { tokenQueryOptions } from '@/ui/query/resources/token';
import { useWallet } from '@/ui/utils';

import {
  ERC4626_ABI,
  UNIV2_PAIR_ABI,
  UNIV3_NPM_ABI,
  UNIV3_POOL_ABI,
  getErc4626PoolEntry,
  quoteUniv3DecreaseLiquidity,
  resolveUniv2PoolEntryWithClient,
  resolveUniv3PoolEntryWithClient,
} from '@rabby-wallet/staking-sdk';
import type {
  StakingPool as SdkStakingPool,
  Univ2PoolKey,
  Univ3PoolKey,
  Univ3QuotePoolState,
} from '@rabby-wallet/staking-sdk';

import type { StakingPool, StakingToken } from '../types';
import type { StakingUniv3RangeBps } from './useStakingPendingActions';
import { normalizeStakingPoolToPoolKey } from '../utils/poolKey';
import {
  createStakingReadContractClient,
  readStakingContract,
} from '../utils/tx';

export interface StakingPositionAsset {
  token: StakingToken;
  amount: string;
  rawAmount: string;
  usdValue: number | null;
}

export interface StakingUniv2PositionRaw {
  pair: string;
  lpToken: string;
  token0: string;
  token1: string;
  reserve0: string;
  reserve1: string;
  totalSupply: string;
  lpBalance: string;
}

export interface StakingUniv3PositionRaw {
  tokenId: string;
  token0: string;
  token1: string;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  tokensOwed0: string;
  tokensOwed1: string;
  claimable0: string;
  claimable1: string;
  poolState: Univ3QuotePoolState;
}

export interface StakingPositionItem {
  id: string;
  type: 'erc4626' | 'univ2' | 'univ3';
  supplied: StakingPositionAsset[];
  rewards: StakingPositionAsset[];
  raw?: {
    univ2?: StakingUniv2PositionRaw;
    univ3?: StakingUniv3PositionRaw;
  };
}

export interface StakingPositionSummary {
  supplied: StakingPositionAsset[];
  rewards: StakingPositionAsset[];
  positions: StakingPositionItem[];
}

type Wallet = ReturnType<typeof useWallet>;
type ContractRead = Omit<
  Parameters<typeof readStakingContract>[0],
  'wallet' | 'chainServerId' | 'account'
>;

const MAX_UINT128 = 2n ** 128n - 1n;

const sameAddress = (left?: unknown, right?: string | null) =>
  !!left && !!right && String(left).toLowerCase() === right.toLowerCase();

const toBigInt = (value: unknown) =>
  typeof value === 'bigint' ? value : BigInt(String(value ?? 0));

const findToken = (
  pool: StakingPool,
  address: string | undefined,
  fallbackIndex: number
) =>
  pool.tokens.supplies.find((token) => sameAddress(token.id, address)) ||
  pool.tokens.supplies[fallbackIndex];

/**
 * Reads the account's positions in a pool from chain. Token prices and
 * decimals load alongside the chain reads; a pool's verified contract
 * addresses are resolved once per QueryClient, since they never change.
 */
export const readStakingPositionSummary = async ({
  wallet,
  queryClient,
  account,
  pool,
  extraTokenIds = [],
}: {
  wallet: Wallet;
  queryClient: QueryClient;
  account: Account;
  pool: StakingPool;
  extraTokenIds?: string[];
}): Promise<StakingPositionSummary> => {
  const call = (request: ContractRead) =>
    readStakingContract({
      wallet,
      chainServerId: pool.chain_id,
      account,
      ...request,
    });
  const client = createStakingReadContractClient({
    wallet,
    chainServerId: pool.chain_id,
    account,
  });
  const resolveEntry = <T>(resolve: () => Promise<T>) =>
    queryClient.fetchQuery({
      queryKey: createQueryKey(
        'stakingPoolEntry',
        { chainId: pool.chain_id },
        { poolId: pool.id }
      ),
      queryFn: resolve,
      staleTime: Infinity,
      gcTime: Infinity,
    });

  // Price and decimals of each supply token; the pool's copy on failure.
  const metas = Promise.all(
    pool.tokens.supplies.map(async (token) => {
      const apiToken = await queryClient
        .fetchQuery(
          tokenQueryOptions({
            address: account.address,
            chainServerId: token.chain_id || pool.chain_id,
            tokenId: token.id,
          })
        )
        .catch(() => undefined);
      return {
        ...token,
        logo_url: token.logo_url || apiToken?.logo_url,
        decimals: apiToken?.decimals ?? token.decimals,
        price: apiToken?.price ?? token.price,
      };
    })
  );
  const toAsset = async (
    token: StakingToken,
    rawAmount: bigint
  ): Promise<StakingPositionAsset> => {
    const meta = (await metas)[pool.tokens.supplies.indexOf(token)];
    const amount = formatUnits(rawAmount.toString(), meta.decimals ?? 18);
    const usdValue =
      meta.price === undefined || meta.price === null
        ? null
        : new BigNumber(amount).multipliedBy(meta.price).toNumber();
    return {
      token: meta,
      amount,
      rawAmount: rawAmount.toString(),
      usdValue: Number.isFinite(usdValue) ? usdValue : null,
    };
  };
  const toAssets = (
    amounts: Array<[StakingToken | undefined, bigint]>,
    includeZero = false
  ) =>
    Promise.all(
      amounts
        .filter(([token, raw]) => !!token && (includeZero || raw > 0n))
        .map(([token, raw]) => toAsset(token!, raw))
    );

  if (pool.type === 'erc4626') {
    const entry = getErc4626PoolEntry((pool as unknown) as SdkStakingPool);
    const token = findToken(pool, entry.asset, 0);
    if (!token) {
      return { supplied: [], rewards: [], positions: [] };
    }
    const shares = toBigInt(
      await call({
        address: entry.vault,
        abi: ERC4626_ABI,
        functionName: 'balanceOf',
        args: [account.address],
      })
    );
    const assets =
      shares > 0n
        ? toBigInt(
            await call({
              address: entry.vault,
              abi: ERC4626_ABI,
              functionName: 'convertToAssets',
              args: [shares],
            })
          )
        : 0n;
    const supplied = [await toAsset(token, assets)];
    return {
      supplied,
      rewards: [],
      positions:
        shares > 0n
          ? [{ id: 'erc4626', type: 'erc4626', supplied, rewards: [] }]
          : [],
    };
  }

  if (pool.type === 'univ2') {
    const entry = await resolveEntry(() =>
      resolveUniv2PoolEntryWithClient({
        key: normalizeStakingPoolToPoolKey(pool) as Univ2PoolKey,
        client,
      })
    );
    const [reserves, totalSupply, lpBalance] = await Promise.all([
      call({
        address: entry.pair,
        abi: UNIV2_PAIR_ABI,
        functionName: 'getReserves',
      }) as Promise<readonly unknown[]>,
      call({
        address: entry.pair,
        abi: UNIV2_PAIR_ABI,
        functionName: 'totalSupply',
      }).then(toBigInt),
      call({
        address: entry.lpToken,
        abi: UNIV2_PAIR_ABI,
        functionName: 'balanceOf',
        args: [account.address],
      }).then(toBigInt),
    ]);
    const token0 = findToken(pool, entry.token0, 0);
    const token1 = findToken(pool, entry.token1, 1);
    if (lpBalance <= 0n || totalSupply <= 0n) {
      return {
        supplied: await toAssets(
          [
            [token0, 0n],
            [token1, 0n],
          ],
          true
        ),
        rewards: [],
        positions: [],
      };
    }

    const [reserve0, reserve1] = reserves.map(toBigInt);
    const supplied = await toAssets([
      [token0, (lpBalance * reserve0) / totalSupply],
      [token1, (lpBalance * reserve1) / totalSupply],
    ]);
    return {
      supplied,
      rewards: [],
      positions: [
        {
          id: entry.lpToken,
          type: 'univ2',
          supplied,
          rewards: [],
          raw: {
            univ2: {
              pair: entry.pair,
              lpToken: entry.lpToken,
              token0: entry.token0,
              token1: entry.token1,
              reserve0: reserve0.toString(),
              reserve1: reserve1.toString(),
              totalSupply: totalSupply.toString(),
              lpBalance: lpBalance.toString(),
            },
          },
        },
      ],
    };
  }

  const tokenIds = Array.from(
    new Set([...(pool.userPositionIndexes || []), ...extraTokenIds])
  ).filter(Boolean);
  if (!tokenIds.length) {
    return { supplied: [], rewards: [], positions: [] };
  }

  const entry = await resolveEntry(() =>
    resolveUniv3PoolEntryWithClient({
      key: normalizeStakingPoolToPoolKey(pool) as Univ3PoolKey,
      client,
    })
  );
  const token0 = findToken(pool, entry.token0, 0);
  const token1 = findToken(pool, entry.token1, 1);
  const npm = (functionName: string, args: readonly unknown[]) =>
    call({
      address: entry.nonfungiblePositionManager,
      abi: UNIV3_NPM_ABI,
      functionName,
      args,
    });

  // The position's on-chain state, or null when it is not the account's or
  // not this pool's.
  const readPosition = async (tokenId: string) => {
    const id = BigInt(tokenId);
    const [owner, position] = (await Promise.all([
      npm('ownerOf', [id]),
      npm('positions', [id]),
    ])) as [unknown, readonly unknown[]];
    if (
      !sameAddress(owner, account.address) ||
      !sameAddress(position[2], entry.token0) ||
      !sameAddress(position[3], entry.token1) ||
      Number(position[4]) !== entry.fee
    ) {
      return null;
    }
    const tokensOwed0 = toBigInt(position[10]);
    const tokensOwed1 = toBigInt(position[11]);
    // A static collect returns the fees owed now; tokensOwed lags behind.
    const claimable = await call({
      from: account.address as `0x${string}`,
      address: entry.nonfungiblePositionManager,
      abi: UNIV3_NPM_ABI,
      functionName: 'collect',
      args: [
        {
          tokenId: id,
          recipient: account.address,
          amount0Max: MAX_UINT128,
          amount1Max: MAX_UINT128,
        },
      ],
    }).then(
      (result) => (result as readonly unknown[]).slice(0, 2).map(toBigInt),
      () => [tokensOwed0, tokensOwed1]
    );
    return {
      tokenId,
      token0: entry.token0,
      token1: entry.token1,
      fee: entry.fee,
      tickLower: Number(position[5]),
      tickUpper: Number(position[6]),
      liquidity: toBigInt(position[7]),
      tokensOwed0,
      tokensOwed1,
      claimable,
    };
  };

  const [poolState, chainPositions] = await Promise.all([
    call({
      address: entry.pool,
      abi: UNIV3_POOL_ABI,
      functionName: 'slot0',
    }).then(
      (slot0): Univ3QuotePoolState => ({
        sqrtPriceX96: String((slot0 as readonly unknown[])[0]),
        tickCurrent: Number((slot0 as readonly unknown[])[1]),
        tickSpacing: entry.tickSpacing,
        token0: entry.token0,
        token1: entry.token1,
        fee: entry.fee,
      })
    ),
    Promise.all(tokenIds.map((id) => readPosition(id).catch(() => null))),
  ]);

  const toPosition = async ({
    liquidity,
    claimable,
    ...raw
  }: NonNullable<
    typeof chainPositions[number]
  >): Promise<StakingPositionItem> => {
    const quote =
      liquidity > 0n
        ? quoteUniv3DecreaseLiquidity({
            poolState,
            tickLower: raw.tickLower,
            tickUpper: raw.tickUpper,
            liquidity,
            slippageBps: 0,
            tokensOwed0: raw.tokensOwed0,
            tokensOwed1: raw.tokensOwed1,
          })
        : undefined;
    const [supplied, rewards] = await Promise.all([
      quote
        ? toAssets(
            [
              [token0, quote.amount0],
              [token1, quote.amount1],
            ],
            true
          )
        : [],
      toAssets([
        [token0, claimable[0]],
        [token1, claimable[1]],
      ]),
    ]);
    return {
      id: raw.tokenId,
      type: 'univ3',
      supplied,
      rewards,
      raw: {
        univ3: {
          ...raw,
          liquidity: liquidity.toString(),
          tokensOwed0: raw.tokensOwed0.toString(),
          tokensOwed1: raw.tokensOwed1.toString(),
          claimable0: claimable[0].toString(),
          claimable1: claimable[1].toString(),
          poolState,
        },
      },
    };
  };
  // A position whose state is unreadable or unquotable is left out.
  const positions = (
    await Promise.all(
      chainPositions.map((item) => item && toPosition(item).catch(() => null))
    )
  ).filter((item): item is StakingPositionItem => !!item);

  // The pool totals add up the positions' amounts per token.
  const total = (pick: (item: StakingPositionItem) => StakingPositionAsset[]) =>
    toAssets(
      [token0, token1].map((token) => [
        token,
        positions
          .flatMap(pick)
          .filter((asset) => sameAddress(asset.token.id, token?.id))
          .reduce((sum, asset) => sum + BigInt(asset.rawAmount), 0n),
      ])
    );
  const [supplied, rewards] = await Promise.all([
    total((item) => item.supplied),
    total((item) => item.rewards),
  ]);
  return { supplied, rewards, positions };
};

/**
 * The account's positions in the pool, including V3 positions minted on this
 * page that the backend may not list yet, with the range each deposit chose.
 */
export const useStakingPositionSummary = (
  pool: StakingPool | undefined,
  account: Account | null | undefined
) => {
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const key = `${account?.address}:${pool?.id}`;
  const [minted, setMinted] = useState({
    key,
    ranges: {} as Record<string, StakingUniv3RangeBps | undefined>,
  });
  if (minted.key !== key) {
    setMinted({ key, ranges: {} });
  }
  const univ3Ranges = minted.key === key ? minted.ranges : {};
  const extraTokenIds = Object.keys(univ3Ranges);
  const addMintedPosition = useMemoizedFn(
    (tokenId: string, range?: StakingUniv3RangeBps) =>
      setMinted((prev) => ({
        ...prev,
        ranges: { ...prev.ranges, [tokenId]: range ?? prev.ranges[tokenId] },
      }))
  );
  const request = useRequest(
    async () =>
      pool && account
        ? readStakingPositionSummary({
            wallet,
            queryClient,
            account,
            pool,
            extraTokenIds,
          })
        : undefined,
    {
      ready: !!pool && !!account,
      refreshDeps: [
        account?.address,
        pool?.chain_id,
        pool?.id,
        pool?.type,
        pool?.userPositionIndexes?.join(','),
        extraTokenIds.join(','),
      ],
    }
  );

  return {
    ...request,
    // ahooks starts the first read in an effect, a render after the pool
    // arrives; that render has no summary and must not show an empty one.
    loading:
      request.loading ||
      (!!pool && !!account && !request.data && !request.error),
    extraTokenIds,
    univ3Ranges,
    addMintedPosition,
  };
};
