import type { CurvePointCollection } from '@/background/service/preference';
import {
  extractValidAppChainBalance,
  extractValidEvmBalance,
  isMissingChainError,
  mergeBalanceWithFallback,
} from '@/background/controller/walletUtils/balanceFallback';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type { ExecutorStepTrace } from '../types';
import { assetStorageAdapter } from '../state/assetStorageAdapter';
import type { AssetStorageContext } from '../state/assetStorageAdapter';

const CURVE_STALE_MS = 10 * 60 * 1000;

export type BalanceExecutorWallet = Pick<
  WalletControllerType,
  | 'forceExpireInMemoryAddressBalance'
  | 'getInMemoryAddressBalance'
  | 'getAddressCacheBalance'
  | 'getInMemoryNetCurve'
  | 'openapi'
>;

export type BalanceRunOptions = {
  force: boolean;
  includeCurve?: boolean;
  shouldCommit: () => boolean;
};

const isCurveStale = (ctx: AssetStorageContext): boolean => {
  const cached = assetStorageAdapter.getCurve(ctx);
  if (!cached || !cached.data.length) {
    return true;
  }
  const lastPoint = cached.data[cached.data.length - 1];
  const lastPointMs = (lastPoint?.timestamp || 0) * 1000;
  return Date.now() - Math.max(cached.updatedAt, lastPointMs) > CURVE_STALE_MS;
};

/**
 * Layer 3 Balance Executor (zero UI store dependencies):
 * - Always lowercases address before `forceExpireInMemoryAddressBalance`
 *   (the controller cache deletes by exact key).
 * - DB accounts delegate persistence to `getInMemoryAddressBalance` (single write,
 *   no duplicate `putBalance`) and recover via cache on `isMissingChainError`.
 * - Non-DB accounts (Watch, etc.) call openapi directly into memory storage.
 */
export const runBalanceExecutor = async (
  wallet: BalanceExecutorWallet,
  ctx: AssetStorageContext,
  options: BalanceRunOptions
): Promise<ExecutorStepTrace> => {
  const startedAt = Date.now();
  const addrLower = ctx.address;

  try {
    if (ctx.capabilities.balanceInDb) {
      if (options.force) {
        await wallet.forceExpireInMemoryAddressBalance(addrLower);
      }
      try {
        await wallet.getInMemoryAddressBalance(addrLower, options.force);
      } catch (error) {
        if (isMissingChainError(error)) {
          // AppChain may already have updated cache; recover silently.
          await wallet.getAddressCacheBalance(addrLower).catch(() => null);
        } else {
          throw error;
        }
      }
    } else {
      const previous = await assetStorageAdapter.getBalance(ctx);
      const [evmResult, appChainResult] = await Promise.allSettled([
        wallet.openapi.getTotalBalance(addrLower, false),
        wallet.openapi.getAppChainList(addrLower),
      ]);
      const evm = extractValidEvmBalance(evmResult);
      const appChain = extractValidAppChainBalance(appChainResult);
      const evmError =
        evmResult.status === 'rejected' ? evmResult.reason : undefined;
      const { data } = mergeBalanceWithFallback({
        evm,
        appChain,
        previous,
        evmError,
      });
      if (options.shouldCommit()) {
        assetStorageAdapter.putMemoryBalance(ctx, data);
      }
    }

    const shouldRefreshCurve =
      Boolean(options.includeCurve) || isCurveStale(ctx);
    if (shouldRefreshCurve && options.shouldCommit()) {
      await refreshCurveOnly(wallet, ctx, {
        force: options.force,
        shouldCommit: options.shouldCommit,
      }).catch(() => undefined);
    }

    return {
      status: 'success',
      durationMs: Date.now() - startedAt,
      targets: [addrLower],
      detail: ctx.capabilities.balanceInDb ? 'api->db.balance' : 'api->memory',
    };
  } catch (error) {
    return {
      status: 'error',
      durationMs: Date.now() - startedAt,
      targets: [addrLower],
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

export const refreshCurveOnly = async (
  wallet: BalanceExecutorWallet,
  ctx: AssetStorageContext,
  options: { force: boolean; shouldCommit: () => boolean }
): Promise<CurvePointCollection | null> => {
  const addrLower = ctx.address;
  const curve = ctx.capabilities.balanceInDb
    ? await wallet.getInMemoryNetCurve(addrLower, options.force)
    : await wallet.openapi.getNetCurve(addrLower);

  if (!options.shouldCommit()) {
    return null;
  }
  const safeCurve = Array.isArray(curve) ? curve : [];
  assetStorageAdapter.setCurve(ctx, safeCurve);
  return safeCurve;
};
