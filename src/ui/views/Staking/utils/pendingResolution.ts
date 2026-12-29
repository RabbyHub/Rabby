import type { StakingPool, StakingToken } from '../types';
import type {
  StakingPositionAsset,
  StakingPositionSummary,
} from '../hooks/useStakingPositionSummary';

/** What a pending action compares against. Stored in localStorage. */
export interface StakingPositionSnapshot {
  positionsCount: number;
  positionIds: string[];
  suppliedByToken: Record<string, string>;
  rewardsByToken: Record<string, string>;
  univ3Positions: Record<
    string,
    {
      liquidity: string;
      tokensOwed0: string;
      tokensOwed1: string;
    }
  >;
}

interface PendingActionLike {
  action: 'deposit' | 'withdraw' | 'claim';
  poolType: StakingPool['type'];
  positionId?: string;
  baseline: StakingPositionSnapshot;
}

const safeBigInt = (value?: string | number | bigint | null) => {
  try {
    return BigInt(value || 0);
  } catch {
    return 0n;
  }
};

export const getStakingAssetKey = (token: StakingToken) =>
  `${token.chain_id || ''}-${token.id}`.toLowerCase();

export const getPositiveAssets = (assets: StakingPositionAsset[]) =>
  assets.filter((asset) => safeBigInt(asset.rawAmount) > 0n);

const sumByToken = (assets: StakingPositionAsset[]) => {
  const record: Record<string, string> = {};
  assets.forEach((asset) => {
    const key = getStakingAssetKey(asset.token);
    record[key] = (
      safeBigInt(record[key]) + safeBigInt(asset.rawAmount)
    ).toString();
  });
  return record;
};

export const createStakingPositionSnapshot = (
  summary?: StakingPositionSummary
): StakingPositionSnapshot => {
  const univ3Positions: StakingPositionSnapshot['univ3Positions'] = {};
  summary?.positions.forEach((position) => {
    const raw = position.raw?.univ3;
    if (raw) {
      univ3Positions[position.id] = {
        liquidity: raw.liquidity,
        tokensOwed0: raw.claimable0,
        tokensOwed1: raw.claimable1,
      };
    }
  });

  return {
    positionsCount: summary?.positions.length || 0,
    positionIds: (summary?.positions || []).map((position) => position.id),
    suppliedByToken: sumByToken(summary?.supplied || []),
    rewardsByToken: sumByToken(summary?.rewards || []),
    univ3Positions,
  };
};

/** Whether some token's amount moved in `direction` (1 up, -1 down). */
const hasAnyMoved = (
  next: Record<string, string>,
  baseline: Record<string, string>,
  direction: 1 | -1
) =>
  [...Object.keys(next), ...Object.keys(baseline)].some((key) => {
    const delta = safeBigInt(next[key]) - safeBigInt(baseline[key]);
    return direction > 0 ? delta > 0n : delta < 0n;
  });

const getOwed = (position?: { tokensOwed0: string; tokensOwed1: string }) =>
  safeBigInt(position?.tokensOwed0) + safeBigInt(position?.tokensOwed1);

export const hasStakingPendingResolved = (
  pending: PendingActionLike,
  summary?: StakingPositionSummary
) => {
  const next = createStakingPositionSnapshot(summary);
  const { baseline, positionId } = pending;
  const baselinePosition = positionId
    ? baseline.univ3Positions[positionId]
    : undefined;
  const nextPosition = positionId ? next.univ3Positions[positionId] : undefined;

  if (pending.action === 'deposit') {
    if (pending.poolType === 'univ3' && positionId) {
      return (
        !!baselinePosition &&
        !!nextPosition &&
        safeBigInt(nextPosition.liquidity) >
          safeBigInt(baselinePosition.liquidity)
      );
    }

    const hasNewPosition =
      pending.poolType === 'univ3' &&
      next.positionIds.some(
        (id) =>
          !baseline.positionIds.includes(id) &&
          safeBigInt(next.univ3Positions[id]?.liquidity) > 0n
      );
    return (
      hasNewPosition ||
      hasAnyMoved(next.suppliedByToken, baseline.suppliedByToken, 1)
    );
  }

  if (pending.action === 'withdraw') {
    const shrank =
      next.positionsCount < baseline.positionsCount ||
      hasAnyMoved(next.suppliedByToken, baseline.suppliedByToken, -1);
    if (pending.poolType === 'univ3' && baselinePosition) {
      return (
        !nextPosition ||
        safeBigInt(nextPosition.liquidity) <
          safeBigInt(baselinePosition.liquidity) ||
        shrank
      );
    }
    return shrank;
  }

  if (!positionId) {
    return hasAnyMoved(next.rewardsByToken, baseline.rewardsByToken, -1);
  }
  // A claim resolves once the position's owed fees drop, or it is gone.
  return (
    !!baselinePosition &&
    (!nextPosition || getOwed(nextPosition) < getOwed(baselinePosition))
  );
};

/** The tokens a pending action's card shows, picked when it is added. */
export const getPendingActionDisplayTokens = ({
  action,
  pool,
  positionId,
  summary,
}: {
  action: PendingActionLike['action'];
  pool: StakingPool;
  positionId?: string;
  summary?: StakingPositionSummary;
}) => {
  const position = positionId
    ? summary?.positions.find((item) => item.id === positionId)
    : undefined;

  if (action === 'claim') {
    const rewardTokens = getPositiveAssets(
      positionId
        ? position?.rewards || []
        : (summary?.positions || []).flatMap((item) => item.rewards)
    ).map((asset) => asset.token);

    return rewardTokens.length
      ? rewardTokens
      : pool.tokens.rewards.length
        ? pool.tokens.rewards
        : pool.tokens.supplies;
  }

  if (action === 'withdraw') {
    const suppliedTokens = getPositiveAssets(
      position?.supplied || summary?.supplied || []
    ).map((asset) => asset.token);

    return suppliedTokens.length ? suppliedTokens : pool.tokens.supplies;
  }

  return pool.tokens.supplies;
};
