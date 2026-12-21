import PQueue from 'p-queue';
import type { ComplexProtocol } from '@rabby-wallet/rabby-api/dist/types';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import {
  isCachedUnsupportedProtocol,
  isKnownNonPortfolioProject,
  markProtocolUnsupported,
} from '../router/protocolFilter';
import type { ExecutorStepTrace } from '../types';
import { assetStorageAdapter } from '../state/assetStorageAdapter';
import type { AssetStorageContext } from '../state/assetStorageAdapter';

const PROTOCOL_CONCURRENCY = 6;

export type ProtocolExecutorWallet = Pick<WalletControllerType, 'openapi'>;

const isUnsupportedProtocolError = (error: unknown): boolean => {
  const err = error as {
    status?: number;
    statusCode?: number;
    message?: string;
    msg?: string;
    data?: { msg?: string; message?: string };
    response?: { status?: number; data?: { msg?: string; message?: string } };
  };
  const status = err?.status ?? err?.statusCode ?? err?.response?.status;
  if (status === 404 || status === 400) {
    return true;
  }
  const combinedMsg = [
    err?.message,
    err?.msg,
    err?.data?.msg,
    err?.data?.message,
    err?.response?.data?.msg,
    err?.response?.data?.message,
  ]
    .filter((s): s is string => typeof s === 'string' && s.length > 0)
    .join(' ')
    .toLowerCase();
  return (
    combinedMsg.includes('404') ||
    combinedMsg.includes('not found') ||
    combinedMsg.includes('not supported') ||
    combinedMsg.includes('not support')
  );
};

const applySingleProtocolResult = async (
  ctx: AssetStorageContext,
  protocolId: string,
  res: ComplexProtocol | null | undefined
): Promise<'upserted' | 'removed' | 'skipped'> => {
  if (!res || !Array.isArray(res.portfolio_item_list)) {
    return 'skipped';
  }
  if (res.portfolio_item_list.length > 0 && res.id && res.chain) {
    await assetStorageAdapter.upsertProtocol(ctx, res);
    return 'upserted';
  }
  if (res.portfolio_item_list.length === 0) {
    await assetStorageAdapter.removeProtocol(ctx, protocolId);
    return 'removed';
  }
  return 'skipped';
};

/**
 * Layer 3 Protocol Executor (incremental single/multi-protocol):
 * - Calls `getProtocol({ addr, id })` with bounded concurrency.
 * - Upserts when `portfolio_item_list.length > 0`.
 * - Removes ONLY when HTTP 200 explicitly returns `portfolio_item_list: []`.
 * - Treats 404 / non-portfolio project_ids (e.g. routers/bridges) as benign `skipped`.
 * - NEVER deletes healthy positions on 429/5xx/network errors.
 * - NEVER bumps global `DEFI_SYNC_SCENE`.
 */
export const runProtocolIdsExecutor = async (
  wallet: ProtocolExecutorWallet,
  ctx: AssetStorageContext,
  projectIds: string[],
  options: {
    shouldCommit: () => boolean;
    canWriteDb?: () => Promise<boolean>;
  }
): Promise<{ trace: ExecutorStepTrace; updatedProtocolIds: string[] }> => {
  const startedAt = Date.now();
  const uniqueIds = Array.from(
    new Set(projectIds.map((id) => id.trim()).filter(Boolean))
  );

  if (!uniqueIds.length) {
    return {
      trace: {
        status: 'skipped',
        durationMs: Date.now() - startedAt,
        targets: [],
        detail: 'no project_ids',
      },
      updatedProtocolIds: [],
    };
  }

  const queue = new PQueue({ concurrency: PROTOCOL_CONCURRENCY });
  const updatedProtocolIds: string[] = [];
  const skippedIds: string[] = [];
  const failedIds: string[] = [];

  const candidateIds: string[] = [];
  for (const id of uniqueIds) {
    if (isKnownNonPortfolioProject(id) || isCachedUnsupportedProtocol(id)) {
      skippedIds.push(id);
    } else {
      candidateIds.push(id);
    }
  }

  await Promise.all(
    candidateIds.map((id) =>
      queue.add(async () => {
        if (!options.shouldCommit()) {
          return;
        }
        try {
          const res = await wallet.openapi.getProtocol({
            addr: ctx.address,
            id,
          });
          if (!options.shouldCommit()) {
            return;
          }
          if (ctx.capabilities.defiInDb && options.canWriteDb) {
            const allowed = await options.canWriteDb();
            if (!allowed || !options.shouldCommit()) {
              return;
            }
          }
          const outcome = await applySingleProtocolResult(ctx, id, res);
          if (outcome === 'skipped') {
            skippedIds.push(id);
          } else {
            updatedProtocolIds.push(res?.id || id);
          }
        } catch (error) {
          if (isUnsupportedProtocolError(error)) {
            markProtocolUnsupported(id);
            skippedIds.push(id);
          } else {
            failedIds.push(id);
          }
        }
      })
    )
  );

  const status =
    failedIds.length > 0 && updatedProtocolIds.length === 0
      ? 'error'
      : updatedProtocolIds.length > 0
      ? 'success'
      : 'skipped';

  const parts: string[] = [];
  if (updatedProtocolIds.length) {
    parts.push(`updated: ${updatedProtocolIds.join(',')}`);
  }
  if (skippedIds.length) {
    parts.push(`skipped: ${skippedIds.join(',')}`);
  }
  if (failedIds.length) {
    parts.push(`failed: ${failedIds.join(',')}`);
  }

  return {
    trace: {
      status,
      durationMs: Date.now() - startedAt,
      targets: uniqueIds,
      detail: parts.join(' · ') || 'no changes',
      error: status === 'error' ? `failed: ${failedIds.join(',')}` : undefined,
    },
    updatedProtocolIds,
  };
};

/**
 * Layer 3 Protocol Executor (cold-start / full refresh):
 * 1) Fetches `getComplexProtocolList` snapshot and stores it immediately
 *    (without bumping `DEFI_SYNC_SCENE`).
 * 2) Calibrates protocols via bounded `getProtocol` calls, then writes the
 *    calibrated set and bumps `DEFI_SYNC_SCENE` when all calibrations succeed.
 */
export const runProtocolFullExecutor = async (
  wallet: ProtocolExecutorWallet,
  ctx: AssetStorageContext,
  options: {
    shouldCommit: () => boolean;
    canWriteDb?: () => Promise<boolean>;
  }
): Promise<ExecutorStepTrace> => {
  const startedAt = Date.now();
  try {
    const snapshot = await wallet.openapi.getComplexProtocolList(ctx.address);
    if (!options.shouldCommit()) {
      return {
        status: 'skipped',
        durationMs: Date.now() - startedAt,
        detail: 'aborted',
      };
    }

    const safeSnapshot = Array.isArray(snapshot) ? snapshot : [];
    if (ctx.capabilities.defiInDb && options.canWriteDb) {
      const allowed = await options.canWriteDb();
      if (!allowed || !options.shouldCommit()) {
        return {
          status: 'skipped',
          durationMs: Date.now() - startedAt,
          detail: 'aborted',
        };
      }
    }

    await assetStorageAdapter.replaceAllProtocols(ctx, safeSnapshot, {
      markSceneFresh: safeSnapshot.length === 0,
    });

    if (!safeSnapshot.length) {
      return {
        status: 'success',
        durationMs: Date.now() - startedAt,
        targets: [],
        detail: '0 protocols',
      };
    }

    const queue = new PQueue({ concurrency: PROTOCOL_CONCURRENCY });
    const calibratedById = new Map<string, ComplexProtocol>(
      safeSnapshot.map((p) => [p.id.toLowerCase(), p])
    );
    let failedCount = 0;

    await Promise.all(
      safeSnapshot.map((item) =>
        queue.add(async () => {
          if (!options.shouldCommit()) {
            return;
          }
          try {
            const fresh = await wallet.openapi.getProtocol({
              addr: ctx.address,
              id: item.id,
            });
            if (!options.shouldCommit()) {
              return;
            }
            if (Array.isArray(fresh?.portfolio_item_list)) {
              if (
                fresh.portfolio_item_list.length > 0 &&
                fresh.id &&
                fresh.chain
              ) {
                calibratedById.set(item.id.toLowerCase(), fresh);
              } else if (fresh.portfolio_item_list.length === 0) {
                calibratedById.delete(item.id.toLowerCase());
              }
            }
          } catch (error) {
            if (!isUnsupportedProtocolError(error)) {
              failedCount += 1;
            }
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

    if (ctx.capabilities.defiInDb && options.canWriteDb) {
      const allowed = await options.canWriteDb();
      if (!allowed || !options.shouldCommit()) {
        return {
          status: 'skipped',
          durationMs: Date.now() - startedAt,
          detail: 'aborted',
        };
      }
    }

    await assetStorageAdapter.replaceAllProtocols(
      ctx,
      Array.from(calibratedById.values()),
      { markSceneFresh: failedCount === 0 }
    );

    return {
      status: 'success',
      durationMs: Date.now() - startedAt,
      targets: safeSnapshot.map((p) => p.id),
      detail:
        failedCount > 0
          ? `${safeSnapshot.length - failedCount}/${
              safeSnapshot.length
            } calibrated`
          : `${calibratedById.size} protocols calibrated`,
    };
  } catch (error) {
    return {
      status: 'error',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
