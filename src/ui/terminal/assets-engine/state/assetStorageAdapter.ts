import type {
  ComplexProtocol,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { Account } from '@/background/service/preference';
import type { CurvePointCollection } from '@/background/service/preference';
import {
  BALANCE_SYNC_SCENE,
  CACHE_VALID_DURATION,
  DEFI_SYNC_SCENE,
  TOKEN_SYNC_SCENE,
} from '@/db/constants';
import type { BalanceCacheData } from '@/db/schema/balance';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { balanceDbService } from '@/db/services/balanceDbService';
import { defiDbService } from '@/db/services/defiDbService';
import { syncDbService } from '@/db/services/syncDbService';
import { tokenDbService } from '@/db/services/tokenDbService';
import { isFullVersionAccountType, isSupportDBAccount } from '@/utils/account';
import { buildAccountSessionKey } from '../types';
import type {
  AccountSessionKey,
  HistoryMemoryBacking,
  StorageCapabilities,
} from '../types';
import { useConsistencyStore } from './consistencyStore';

/**
 * Per-domain persistence capabilities matching Rabby's cross-page contract:
 * - `history` & `balance`: Dexie iff `isSupportDBAccount(account)`
 * - `token` & `defi`: Dexie iff `isFullVersionAccountType(account)`
 *   (excludes Gnosis/Watch/WalletConnect/CoboArgus/Coinbase so Popup/Desktop
 *    never fight Terminal with `deleteForAddress`).
 */
export const resolveStorageCapabilities = (
  account?: Account | null
): StorageCapabilities => {
  if (!account) {
    return {
      historyInDb: false,
      tokenInDb: false,
      defiInDb: false,
      balanceInDb: false,
    };
  }
  const supportDb = isSupportDBAccount(account);
  const fullVersion = isFullVersionAccountType(account);
  return {
    historyInDb: supportDb,
    balanceInDb: supportDb,
    tokenInDb: fullVersion,
    defiInDb: fullVersion,
  };
};

export type AssetStorageContext = {
  account: Account;
  address: string;
  sessionKey: AccountSessionKey;
  capabilities: StorageCapabilities;
};

export const buildStorageContext = (account: Account): AssetStorageContext => {
  const address = account.address.toLowerCase();
  return {
    account,
    address,
    sessionKey: buildAccountSessionKey(address, account.type),
    capabilities: resolveStorageCapabilities(account),
  };
};

class AssetStorageAdapter implements HistoryMemoryBacking {
  // --- Balance ---
  async getBalance(ctx: AssetStorageContext): Promise<BalanceCacheData | null> {
    if (ctx.capabilities.balanceInDb) {
      return balanceDbService.queryBalance(ctx.address);
    }
    return (
      useConsistencyStore.getState().memorySessions[ctx.sessionKey]?.balance ??
      null
    );
  }

  async isBalanceFresh(ctx: AssetStorageContext): Promise<boolean> {
    const now = Date.now();
    if (ctx.capabilities.balanceInDb) {
      const updatedAt =
        (await syncDbService.getUpdatedAt({
          address: ctx.address,
          scene: BALANCE_SYNC_SCENE,
        })) || 0;
      const existing = await balanceDbService.queryBalance(ctx.address);
      return Boolean(existing) && now - updatedAt < CACHE_VALID_DURATION;
    }
    const mem = useConsistencyStore.getState().memorySessions[ctx.sessionKey];
    return (
      Boolean(mem?.balance) &&
      now - (mem?.balanceUpdatedAt || 0) < CACHE_VALID_DURATION
    );
  }

  putMemoryBalance(ctx: AssetStorageContext, balance: BalanceCacheData) {
    useConsistencyStore.getState().putMemoryBalance(ctx.sessionKey, balance);
  }

  // --- Curve ---
  getCurve(
    ctx: AssetStorageContext
  ): {
    data: CurvePointCollection;
    updatedAt: number;
  } | null {
    return (
      useConsistencyStore.getState().curvesBySession[ctx.sessionKey] ?? null
    );
  }

  setCurve(ctx: AssetStorageContext, data: CurvePointCollection) {
    useConsistencyStore.getState().setSessionCurve(ctx.sessionKey, data);
  }

  // --- Tokens ---
  async isTokensFresh(ctx: AssetStorageContext): Promise<boolean> {
    const now = Date.now();
    if (ctx.capabilities.tokenInDb) {
      const [tokens, updatedAt] = await Promise.all([
        tokenDbService.queryTokens(ctx.address),
        syncDbService.getUpdatedAt({
          address: ctx.address,
          scene: TOKEN_SYNC_SCENE,
        }),
      ]);
      return tokens.length > 0 && now - (updatedAt || 0) < CACHE_VALID_DURATION;
    }
    const mem = useConsistencyStore.getState().memorySessions[ctx.sessionKey];
    return (
      Boolean(mem?.tokens.length) &&
      now - (mem?.tokensUpdatedAt || 0) < CACHE_VALID_DURATION
    );
  }

  async replaceAllTokens(ctx: AssetStorageContext, tokens: TokenItem[]) {
    if (ctx.capabilities.tokenInDb) {
      await tokenDbService.replaceAddressTokens(ctx.address, tokens);
      await syncDbService.setUpdatedAt({
        address: ctx.address,
        scene: TOKEN_SYNC_SCENE,
        updatedAt: Date.now(),
      });
      return;
    }
    useConsistencyStore.getState().replaceMemoryTokens(ctx.sessionKey, tokens);
  }

  /**
   * Partial chain-scoped write. Deliberately does NOT touch `TOKEN_SYNC_SCENE`
   * so Popup/Desktop never mistake unrefreshed chains for fresh cache.
   */
  async replaceChainTokens(
    ctx: AssetStorageContext,
    chain: string,
    tokens: TokenItem[]
  ) {
    if (!chain) {
      return;
    }
    if (ctx.capabilities.tokenInDb) {
      await tokenDbService.replaceChainTokens(ctx.address, chain, tokens);
      return;
    }
    useConsistencyStore
      .getState()
      .replaceMemoryChainTokens(ctx.sessionKey, chain, tokens);
  }

  // --- Protocols (DeFi) ---
  async isProtocolsFresh(ctx: AssetStorageContext): Promise<boolean> {
    const now = Date.now();
    if (ctx.capabilities.defiInDb) {
      const updatedAt =
        (await syncDbService.getUpdatedAt({
          address: ctx.address,
          scene: DEFI_SYNC_SCENE,
        })) || 0;
      return updatedAt > 0 && now - updatedAt < CACHE_VALID_DURATION;
    }
    const mem = useConsistencyStore.getState().memorySessions[ctx.sessionKey];
    return (
      (mem?.protocolsUpdatedAt || 0) > 0 &&
      now - (mem?.protocolsUpdatedAt || 0) < CACHE_VALID_DURATION
    );
  }

  async replaceAllProtocols(
    ctx: AssetStorageContext,
    protocols: ComplexProtocol[],
    options?: { markSceneFresh?: boolean }
  ) {
    const markSceneFresh = options?.markSceneFresh ?? true;
    if (ctx.capabilities.defiInDb) {
      await defiDbService.replaceAddressProtocols(ctx.address, protocols);
      if (markSceneFresh) {
        await syncDbService.setUpdatedAt({
          address: ctx.address,
          scene: DEFI_SYNC_SCENE,
          updatedAt: Date.now(),
        });
      }
      return;
    }
    useConsistencyStore
      .getState()
      .replaceMemoryProtocols(ctx.sessionKey, protocols);
  }

  /**
   * Partial single-protocol write. Deliberately does NOT touch `DEFI_SYNC_SCENE`.
   */
  async upsertProtocol(ctx: AssetStorageContext, protocol: ComplexProtocol) {
    if (ctx.capabilities.defiInDb) {
      await defiDbService.upsertProtocol(ctx.address, protocol);
      return;
    }
    useConsistencyStore
      .getState()
      .upsertMemoryProtocol(ctx.sessionKey, protocol);
  }

  /**
   * Partial single-protocol removal (called ONLY on confirmed HTTP 200 empty list).
   */
  async removeProtocol(ctx: AssetStorageContext, protocolId: string) {
    if (ctx.capabilities.defiInDb) {
      await defiDbService.removeProtocol(ctx.address, protocolId);
      return;
    }
    useConsistencyStore
      .getState()
      .removeMemoryProtocol(ctx.sessionKey, protocolId);
  }

  // --- HistoryMemoryBacking (non-DB accounts) ---
  getHistory(sessionKey: AccountSessionKey): TxHistoryItemRow[] {
    return (
      useConsistencyStore.getState().memorySessions[sessionKey]?.history ?? []
    );
  }

  upsertHistory(
    sessionKey: AccountSessionKey,
    rows: TxHistoryItemRow[]
  ): TxHistoryItemRow[] {
    return useConsistencyStore.getState().upsertMemoryHistory(sessionKey, rows);
  }

  getHistoryUpdatedAt(sessionKey: AccountSessionKey): number {
    return (
      useConsistencyStore.getState().memorySessions[sessionKey]
        ?.historyUpdatedAt ?? 0
    );
  }

  setHistoryUpdatedAt(sessionKey: AccountSessionKey, updatedAt: number) {
    useConsistencyStore
      .getState()
      .setMemoryHistoryUpdatedAt(sessionKey, updatedAt);
  }
}

export const assetStorageAdapter = new AssetStorageAdapter();
