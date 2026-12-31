import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLatest, useMemoizedFn } from 'ahooks';
import { UNIV3_NPM_ABI } from '@rabby-wallet/staking-sdk';

import type { Account } from '@/background/service/preference';
import { createQueryKey } from '@/ui/query';
import { useWallet } from '@/ui/utils';

import { stakingPoolQueryOptions } from '../queries';
import type { StakingPool, StakingToken } from '../types';
import {
  readStakingPositionSummary,
  useStakingPositionSummary,
} from './useStakingPositionSummary';
import { readStakingContract, waitForStakingTxReceipt } from '../utils/tx';
import type { StakingTxReceipt } from '../utils/tx';
import {
  createStakingPositionSnapshot,
  getPendingActionDisplayTokens,
  hasStakingPendingResolved,
} from '../utils/pendingResolution';
import type { StakingPositionSnapshot } from '../utils/pendingResolution';
import { addRecentStakingTx } from '../utils/recentTxs';
import {
  getBurnedUniv3TokenId,
  getMintedUniv3TokenId,
  isUniv3OwnerQueryForNonexistentTokenError,
} from '../utils/univ3NftReceipt';

export type StakingPendingActionKind = 'deposit' | 'withdraw' | 'claim';
export type StakingPendingActionStatus = 'pending' | 'succeed' | 'failed';

export interface StakingUniv3RangeBps {
  lowerBps: number;
  upperBps: number;
}

export interface StakingPendingAction {
  id: string;
  hash: string;
  action: StakingPendingActionKind;
  status: StakingPendingActionStatus;
  poolId: string;
  poolType: StakingPool['type'];
  positionId?: string;
  expectedBurnTokenId?: string;
  univ3Range?: StakingUniv3RangeBps;
  displayTokens?: StakingToken[];
  submittedAt: number;
  baseline: StakingPositionSnapshot;
}

export interface AddStakingPendingActionPayload {
  hash: string;
  action: StakingPendingActionKind;
  positionId?: string;
  expectedBurnTokenId?: string;
  univ3Range?: StakingUniv3RangeBps;
}

const POLL_INTERVAL = 3000;
const STORAGE_PREFIX = 'rabby-staking-pending-actions';

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const isStoredAction = (
  value: unknown,
  pool: StakingPool
): value is StakingPendingAction =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.hash === 'string' &&
  ['deposit', 'withdraw', 'claim'].includes(value.action as string) &&
  value.status === 'pending' &&
  value.poolId === pool.id &&
  value.poolType === pool.type &&
  typeof value.submittedAt === 'number' &&
  isRecord(value.baseline) &&
  typeof value.baseline.positionsCount === 'number' &&
  Array.isArray(value.baseline.positionIds) &&
  isRecord(value.baseline.suppliedByToken) &&
  isRecord(value.baseline.rewardsByToken) &&
  isRecord(value.baseline.univ3Positions);

/** The account's still-pending actions in a pool, kept across reloads. */
const readStoredActions = (key: string, pool?: StakingPool) => {
  if (!key || !pool) {
    return [];
  }
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || '[]');
    if (!Array.isArray(parsed)) {
      window.localStorage.removeItem(key);
      return [];
    }
    return parsed.filter((item) => isStoredAction(item, pool));
  } catch {
    return [];
  }
};

const writeStoredActions = (key: string, actions: StakingPendingAction[]) => {
  const pending = actions.filter((item) => item.status === 'pending');
  try {
    if (pending.length) {
      window.localStorage.setItem(key, JSON.stringify(pending));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Quota or security errors: the in-memory cards still work.
  }
};

const getReceiptToAddress = (receipt: StakingTxReceipt) =>
  typeof receipt.to === 'string' && /^0x[0-9a-fA-F]{40}$/.test(receipt.to)
    ? (receipt.to as `0x${string}`)
    : undefined;

/**
 * Tracks submitted staking txs until the chain shows their effect. One loop
 * polls every pending action each 3s: it fetches missing receipts, follows
 * a V3 mint to its new position, resolves a full V3 withdraw from its burn,
 * and reads the position once for the rest.
 */
export const useStakingPendingActions = ({
  pool,
  account,
  positions,
}: {
  pool?: StakingPool;
  account?: Account | null;
  positions: ReturnType<typeof useStakingPositionSummary>;
}) => {
  const wallet = useWallet();
  const queryClient = useQueryClient();
  const key =
    account?.address && pool
      ? [
          STORAGE_PREFIX,
          account.address.toLowerCase(),
          pool.chain_id,
          pool.id,
        ].join(':')
      : '';
  const [state, setState] = useState(() => ({
    key,
    actions: readStoredActions(key, pool),
  }));
  if (state.key !== key) {
    setState({ key, actions: readStoredActions(key, pool) });
  }
  const pendingActions = state.key === key ? state.actions : [];
  const hasPending = pendingActions.some((item) => item.status === 'pending');
  const receipts = useRef(new Map<string, StakingTxReceipt>());
  const latest = useLatest({ pool, account, pendingActions, positions });

  useEffect(() => {
    if (state.key) {
      writeStoredActions(state.key, state.actions);
    }
  }, [state]);

  const addPendingAction = useMemoizedFn(
    (payload: AddStakingPendingActionPayload) => {
      if (!pool || !payload.hash) {
        return;
      }
      const action: StakingPendingAction = {
        id: `${payload.hash}-${Date.now()}`,
        hash: payload.hash,
        action: payload.action,
        status: 'pending',
        poolId: pool.id,
        poolType: pool.type,
        positionId: payload.positionId,
        expectedBurnTokenId: payload.expectedBurnTokenId,
        univ3Range: payload.univ3Range,
        displayTokens: getPendingActionDisplayTokens({
          action: payload.action,
          pool,
          positionId: payload.positionId,
          summary: positions.data,
        }),
        submittedAt: Date.now(),
        baseline: createStakingPositionSnapshot(positions.data),
      };
      // A claim, or a deposit into a held pool, leaves the holding tag as is.
      if (
        account &&
        (payload.action === 'withdraw' ||
          (payload.action === 'deposit' && !pool.is_holding))
      ) {
        addRecentStakingTx(account.address, {
          poolId: pool.id,
          wasHolding: !!pool.is_holding,
          submittedAt: action.submittedAt,
        });
      }
      setState((prev) =>
        prev.actions.some((item) => item.hash === payload.hash)
          ? prev
          : { ...prev, actions: [action, ...prev.actions] }
      );
    }
  );

  const poll = useMemoizedFn(async (stopped: () => boolean) => {
    const { pool, account, positions } = latest.current;
    if (!pool || !account) {
      return;
    }
    const chainServerId = pool.chain_id;
    const pending = latest.current.pendingActions.filter(
      (item) => item.status === 'pending'
    );
    const results = new Map<string, StakingPendingActionStatus>();
    const fetched = new Map<string, StakingTxReceipt>();

    await Promise.all(
      pending
        .filter((item) => !receipts.current.has(item.id))
        .map(async (item) => {
          try {
            // Throws on a reverted tx.
            const receipt = await waitForStakingTxReceipt({
              wallet,
              chainServerId,
              account,
              hash: item.hash,
              attempts: 1,
              interval: 0,
            });
            if (receipt) {
              fetched.set(item.id, receipt);
            }
          } catch (error) {
            console.error('staking pending action error', error);
            results.set(item.id, 'failed');
          }
        })
    );
    // A poll stopped by an account or pool switch must not touch the new
    // scope's receipts or minted positions.
    if (stopped()) {
      return;
    }
    const minted: string[] = [];
    pending.forEach((item) => {
      const receipt = fetched.get(item.id);
      if (!receipt) {
        return;
      }
      receipts.current.set(item.id, receipt);
      const mintedId =
        item.action === 'deposit' &&
        item.poolType === 'univ3' &&
        !item.positionId
          ? getMintedUniv3TokenId(receipt, account.address)
          : '';
      if (mintedId) {
        minted.push(mintedId);
        positions.addMintedPosition(mintedId, item.univ3Range);
      }
    });

    const landed = pending.filter(
      (item) => receipts.current.has(item.id) && !results.has(item.id)
    );
    const isBurn = (item: StakingPendingAction) =>
      item.action === 'withdraw' &&
      item.poolType === 'univ3' &&
      !!item.expectedBurnTokenId;

    // A full V3 withdraw is done once its NFT is burned.
    await Promise.all(
      landed.filter(isBurn).map(async (item) => {
        const receipt = receipts.current.get(item.id)!;
        if (
          getBurnedUniv3TokenId({
            receipt,
            accountAddress: account.address,
            tokenId: item.expectedBurnTokenId,
          })
        ) {
          results.set(item.id, 'succeed');
          return;
        }
        const manager = getReceiptToAddress(receipt);
        try {
          if (manager) {
            await readStakingContract({
              wallet,
              chainServerId,
              account,
              address: manager,
              abi: UNIV3_NPM_ABI,
              functionName: 'ownerOf',
              args: [BigInt(item.expectedBurnTokenId!)],
            });
          }
        } catch (error) {
          if (isUniv3OwnerQueryForNonexistentTokenError(error)) {
            results.set(item.id, 'succeed');
          }
        }
      })
    );

    // The rest are done once the position shows the change.
    const polled = landed.filter((item) => !isBurn(item));
    const burned = Array.from(results.values()).includes('succeed');
    // One read serves every polled action, and drops a burned position.
    if (polled.length || burned) {
      const summary = await readStakingPositionSummary({
        wallet,
        queryClient,
        account,
        pool,
        extraTokenIds: [...positions.extraTokenIds, ...minted],
      }).catch(() => undefined);
      if (stopped()) {
        return;
      }
      if (summary) {
        positions.mutate(summary);
      }
      polled.forEach((item) => {
        if (hasStakingPendingResolved(item, summary || positions.data)) {
          results.set(item.id, 'succeed');
        }
      });
    }
    if (stopped()) {
      return;
    }

    const succeeded = Array.from(results.values()).includes('succeed');
    if (polled.length || succeeded) {
      void queryClient.invalidateQueries({
        queryKey: stakingPoolQueryOptions(account.address, pool.id).queryKey,
      });
    }
    if (succeeded) {
      void queryClient.invalidateQueries({
        queryKey: createQueryKey('stakingPoolCurve', {}, { poolId: pool.id }),
      });
    }
    if (results.size) {
      results.forEach((_, id) => receipts.current.delete(id));
      setState((prev) => ({
        ...prev,
        actions: prev.actions.map((item) =>
          results.has(item.id) && item.status === 'pending'
            ? { ...item, status: results.get(item.id)! }
            : item
        ),
      }));
    }
  });

  useEffect(() => {
    if (!hasPending || !key) {
      return;
    }
    // Receipts are cached per account and pool. The position summary forgets
    // its minted V3 positions when either changes, so a restored scope reads
    // its receipts again and replays their mint logs.
    receipts.current = new Map();
    let stopped = false;
    (async () => {
      while (!stopped) {
        await poll(() => stopped);
        await wait(POLL_INTERVAL);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [hasPending, key, poll]);

  return { pendingActions, addPendingAction };
};
