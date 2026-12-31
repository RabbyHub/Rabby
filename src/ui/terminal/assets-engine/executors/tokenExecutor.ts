import PQueue from 'p-queue';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { commonTokenFilter } from '@/ui/utils/portfolio/lpToken';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import { findChain, waitForLocalMainnetList } from '@/utils/chain';
import type { ExecutorStepTrace } from '../types';
import { assetStorageAdapter } from '../state/assetStorageAdapter';
import type { AssetStorageContext } from '../state/assetStorageAdapter';

const TOKEN_CONCURRENCY = 8;

export type TokenExecutorWallet = Pick<WalletControllerType, 'openapi'>;

const isEligibleMainnetChain = (serverId: string): boolean => {
  const trimmed = serverId?.trim();
  if (!trimmed) {
    return false;
  }
  const chain = findChain({ serverId: trimmed });
  // Only reject explicitly known testnets; keep dynamically-synced mainnets
  // even before `waitForLocalMainnetList()` finishes so shared `db.token`
  // matches Popup/Desktop `batchQueryTokens` (display filtering runs via
  // `filterValidChainTokens`).
  return chain?.isTestnet !== true;
};

/**
 * Layer 3 Token Executor (incremental chain-scoped):
 * Fetches `listToken(addr, chain, true)` only for affected non-testnet chains
 * via a bounded queue, stores `commonTokenFilter`-filtered rows per chain,
 * and NEVER bumps global `TOKEN_SYNC_SCENE`.
 */
export const runTokenChainsExecutor = async (
  wallet: TokenExecutorWallet,
  ctx: AssetStorageContext,
  chains: string[],
  options: {
    shouldCommit: () => boolean;
    canWriteDb?: () => Promise<boolean>;
  }
): Promise<{ trace: ExecutorStepTrace; updatedChains: string[] }> => {
  const startedAt = Date.now();
  if (typeof waitForLocalMainnetList === 'function') {
    await waitForLocalMainnetList().catch(() => undefined);
  }
  const validChains = Array.from(new Set(chains)).filter(
    isEligibleMainnetChain
  );

  if (!validChains.length) {
    return {
      trace: {
        status: 'skipped',
        durationMs: Date.now() - startedAt,
        targets: [],
        detail: 'no eligible chains',
      },
      updatedChains: [],
    };
  }

  const queue = new PQueue({ concurrency: TOKEN_CONCURRENCY });
  const updatedChains: string[] = [];
  const failedChains: string[] = [];

  await Promise.all(
    validChains.map((chain) =>
      queue.add(async () => {
        if (!options.shouldCommit()) {
          return;
        }
        try {
          const list = await wallet.openapi.listToken(ctx.address, chain, true);
          if (!options.shouldCommit()) {
            return;
          }
          if (ctx.capabilities.tokenInDb && options.canWriteDb) {
            const allowed = await options.canWriteDb();
            if (!allowed || !options.shouldCommit()) {
              return;
            }
          }
          const safeList = Array.isArray(list)
            ? list.filter(commonTokenFilter)
            : [];
          await assetStorageAdapter.replaceChainTokens(ctx, chain, safeList);
          updatedChains.push(chain);
        } catch {
          failedChains.push(chain);
        }
      })
    )
  );

  const status =
    failedChains.length === 0
      ? 'success'
      : updatedChains.length > 0
      ? 'success'
      : 'error';

  return {
    trace: {
      status,
      durationMs: Date.now() - startedAt,
      targets: validChains,
      detail:
        failedChains.length > 0
          ? `updated ${updatedChains.length}/${
              validChains.length
            } (failed: ${failedChains.join(',')})`
          : `updated ${updatedChains.join(',')}`,
      error:
        status === 'error'
          ? `failed chains: ${failedChains.join(',')}`
          : undefined,
    },
    updatedChains,
  };
};

/**
 * Layer 3 Token Executor (cold-start / full refresh):
 * Fetches `usedChainList` and refreshes each chain with bounded concurrency.
 * Writes each succeeded chain incrementally; only replaces the full address set
 * and stamps `TOKEN_SYNC_SCENE` when every chain succeeded (no partial wipe).
 */
export const runTokenFullExecutor = async (
  wallet: TokenExecutorWallet,
  ctx: AssetStorageContext,
  options: {
    shouldCommit: () => boolean;
    canWriteDb?: () => Promise<boolean>;
  }
): Promise<ExecutorStepTrace> => {
  const startedAt = Date.now();
  try {
    if (typeof waitForLocalMainnetList === 'function') {
      await waitForLocalMainnetList().catch(() => undefined);
    }
    const usedChains = await wallet.openapi.usedChainList(ctx.address);
    if (!options.shouldCommit()) {
      return {
        status: 'skipped',
        durationMs: Date.now() - startedAt,
        detail: 'aborted',
      };
    }

    const chainIds = Array.from(
      new Set(
        (usedChains || []).map((item) => item.id).filter(isEligibleMainnetChain)
      )
    );

    if (!chainIds.length) {
      if (ctx.capabilities.tokenInDb && options.canWriteDb) {
        const allowed = await options.canWriteDb();
        if (!allowed || !options.shouldCommit()) {
          return {
            status: 'skipped',
            durationMs: Date.now() - startedAt,
            detail: 'aborted',
          };
        }
      }
      await assetStorageAdapter.replaceAllTokens(ctx, []);
      return {
        status: 'success',
        durationMs: Date.now() - startedAt,
        targets: [],
        detail: '0 used chains',
      };
    }

    const queue = new PQueue({ concurrency: TOKEN_CONCURRENCY });
    const allTokens: TokenItem[] = [];
    let failedCount = 0;

    await Promise.all(
      chainIds.map((chain) =>
        queue.add(async () => {
          if (!options.shouldCommit()) {
            return;
          }
          try {
            const list = await wallet.openapi.listToken(
              ctx.address,
              chain,
              true
            );
            if (!options.shouldCommit()) {
              return;
            }
            const safeList = Array.isArray(list)
              ? list.filter(commonTokenFilter)
              : [];
            allTokens.push(...safeList);
            if (ctx.capabilities.tokenInDb && options.canWriteDb) {
              const allowed = await options.canWriteDb();
              if (!allowed || !options.shouldCommit()) {
                return;
              }
            }
            await assetStorageAdapter.replaceChainTokens(ctx, chain, safeList);
          } catch {
            failedCount += 1;
          }
        })
      )
    );

    if (!options.shouldCommit()) {
      return {
        status: 'skipped',
        durationMs: Date.now() - startedAt,
        detail: 'aborted',
      };
    }

    if (failedCount === 0) {
      if (ctx.capabilities.tokenInDb && options.canWriteDb) {
        const allowed = await options.canWriteDb();
        if (!allowed || !options.shouldCommit()) {
          return {
            status: 'skipped',
            durationMs: Date.now() - startedAt,
            detail: 'aborted',
          };
        }
      }
      await assetStorageAdapter.replaceAllTokens(ctx, allTokens);
    }

    return {
      status: failedCount === chainIds.length ? 'error' : 'success',
      durationMs: Date.now() - startedAt,
      targets: chainIds,
      detail:
        failedCount > 0
          ? `${chainIds.length - failedCount}/${chainIds.length} chains synced`
          : `${chainIds.length} chains synced`,
      error: failedCount === chainIds.length ? 'all chains failed' : undefined,
    };
  } catch (error) {
    return {
      status: 'error',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
