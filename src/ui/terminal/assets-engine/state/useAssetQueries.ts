import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useShallow } from 'zustand/react/shallow';
import type { Account } from '@/background/service/preference';
import type { BalanceCacheData } from '@/db/schema/balance';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { balanceDbService } from '@/db/services/balanceDbService';
import { defiDbService } from '@/db/services/defiDbService';
import { historyDbService } from '@/db/services/historyDbService';
import { tokenDbService } from '@/db/services/tokenDbService';
import { usePortfolioDisplayTokens } from '@/ui/hooks/useRemovedTokens';
import { defaultTokenFilter } from '@/ui/utils/portfolio/lpToken';
import { DisplayedProject } from '@/ui/utils/portfolio/project';
import {
  filterValidChainTokens,
  sortTokenItems,
} from '@/ui/utils/portfolio/tokenUtils';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import { snapshot2Display } from '@/ui/utils/portfolio/utils';
import { isHiddenByScamFilter } from '@/utils/history';
import { buildAccountSessionKey } from '../types';
import { resolveStorageCapabilities } from './assetStorageAdapter';
import {
  computeCoreDisplayTokensUsdTotal,
  computeCoreTokenUsdTotal,
  computeDisplayProtocolsNetWorth,
  computePositionClampedProtocolUsdTotal,
  matchesHistoryProtocol,
  matchesHistoryToken,
  sortDisplayTokensByCoreTier,
} from './balanceDiagnostics';
import type { ProtocolHistoryMatchTarget } from './balanceDiagnostics';
import {
  EMPTY_CURVE,
  EMPTY_HISTORY,
  EMPTY_PROTOCOLS,
  EMPTY_TOKENS,
  useConsistencyStore,
} from './consistencyStore';

const EMPTY_DISPLAY_TOKENS: AbstractPortfolioToken[] = [];
const EMPTY_DISPLAY_PROTOCOLS: DisplayedProject[] = [];

type QueryGate = {
  account?: Account | null;
  enabled: boolean;
};

export const useAssetBalance = ({ account, enabled }: QueryGate) => {
  const address = account?.address?.toLowerCase() || '';
  const accountType = account?.type || '';
  const capabilities = useMemo(() => resolveStorageCapabilities(account), [
    account,
  ]);
  const sessionKey =
    address && accountType
      ? buildAccountSessionKey(address, accountType)
      : null;

  const liveResult = useLiveQuery(async () => {
    if (!enabled || !address || !capabilities.balanceInDb) {
      return { owner: address, data: null as BalanceCacheData | null };
    }
    const data = await balanceDbService.queryBalance(address);
    return { owner: address, data };
  }, [enabled, address, capabilities.balanceInDb]);

  const memBalance = useConsistencyStore((state) =>
    sessionKey ? state.memorySessions[sessionKey]?.balance ?? null : null
  );

  if (!enabled || !address) {
    return { balance: null, isLoading: false };
  }

  if (capabilities.balanceInDb) {
    const isStaleOwner = !liveResult || liveResult.owner !== address;
    return {
      balance: isStaleOwner ? null : liveResult.data,
      isLoading: isStaleOwner,
    };
  }

  return {
    balance: memBalance,
    isLoading: memBalance === null,
  };
};

export const useAssetCurve = ({ account, enabled }: QueryGate) => {
  const address = account?.address?.toLowerCase() || '';
  const accountType = account?.type || '';
  const sessionKey =
    address && accountType
      ? buildAccountSessionKey(address, accountType)
      : null;

  const curveEntry = useConsistencyStore(
    useShallow((state) =>
      sessionKey ? state.curvesBySession[sessionKey] : undefined
    )
  );

  if (!enabled || !sessionKey) {
    return { curveData: EMPTY_CURVE, updatedAt: 0 };
  }

  return {
    curveData: curveEntry?.data ?? EMPTY_CURVE,
    updatedAt: curveEntry?.updatedAt ?? 0,
  };
};

export const useAssetTokens = ({
  account,
  enabled,
  chainServerId,
}: QueryGate & { chainServerId?: string }) => {
  const address = account?.address?.toLowerCase() || '';
  const accountType = account?.type || '';
  const capabilities = useMemo(() => resolveStorageCapabilities(account), [
    account,
  ]);
  const sessionKey =
    address && accountType
      ? buildAccountSessionKey(address, accountType)
      : null;

  const liveResult = useLiveQuery(async () => {
    if (!enabled || !address || !capabilities.tokenInDb) {
      return { owner: address, data: EMPTY_TOKENS };
    }
    const data = await tokenDbService.queryTokens(address);
    return { owner: address, data };
  }, [enabled, address, capabilities.tokenInDb]);

  const memTokens = useConsistencyStore((state) =>
    sessionKey
      ? state.memorySessions[sessionKey]?.tokens ?? EMPTY_TOKENS
      : EMPTY_TOKENS
  );

  const isLoading = Boolean(
    enabled &&
      address &&
      capabilities.tokenInDb &&
      (!liveResult || liveResult.owner !== address)
  );

  const rawTokens = useMemo(() => {
    if (!enabled || !address) {
      return EMPTY_TOKENS;
    }
    if (capabilities.tokenInDb) {
      if (!liveResult || liveResult.owner !== address) {
        return EMPTY_TOKENS;
      }
      return liveResult.data;
    }
    return memTokens;
  }, [enabled, address, capabilities.tokenInDb, liveResult, memTokens]);

  // Display list applies `defaultTokenFilter`, `filterValidChainTokens`,
  // 3-tier `is_core` sort, and `usePortfolioDisplayTokens` (matching DesktopProfile).
  const sortedValidTokens = useMemo(() => {
    if (!rawTokens.length) {
      return EMPTY_DISPLAY_TOKENS;
    }
    const filtered = rawTokens.filter(defaultTokenFilter);
    return sortDisplayTokensByCoreTier(
      filterValidChainTokens(sortTokenItems(filtered))
    );
  }, [rawTokens]);

  const allDisplayTokens = usePortfolioDisplayTokens(sortedValidTokens, false);

  const tokens = useMemo(() => {
    if (!chainServerId) {
      return allDisplayTokens;
    }
    return allDisplayTokens.filter((token) => token.chain === chainServerId);
  }, [allDisplayTokens, chainServerId]);

  const coreDisplayTokensUsdTotal = useMemo(
    () => computeCoreDisplayTokensUsdTotal(tokens),
    [tokens]
  );

  // Diagnostic total aligns strictly with backend `/v1/user/total_balance` (`is_core === true`).
  const totalTokenUsdValue = useMemo(
    () => computeCoreTokenUsdTotal(rawTokens),
    [rawTokens]
  );

  return {
    tokens,
    allDisplayTokens,
    coreDisplayTokensUsdTotal,
    totalTokenUsdValue,
    isLoading,
  };
};

export const useAssetProtocols = ({
  account,
  enabled,
  chainServerId,
}: QueryGate & { chainServerId?: string }) => {
  const address = account?.address?.toLowerCase() || '';
  const accountType = account?.type || '';
  const capabilities = useMemo(() => resolveStorageCapabilities(account), [
    account,
  ]);
  const sessionKey =
    address && accountType
      ? buildAccountSessionKey(address, accountType)
      : null;

  const liveResult = useLiveQuery(async () => {
    if (!enabled || !address || !capabilities.defiInDb) {
      return { owner: address, data: EMPTY_PROTOCOLS };
    }
    const data = await defiDbService.queryProtocols(address);
    return { owner: address, data };
  }, [enabled, address, capabilities.defiInDb]);

  const memProtocols = useConsistencyStore((state) =>
    sessionKey
      ? state.memorySessions[sessionKey]?.protocols ?? EMPTY_PROTOCOLS
      : EMPTY_PROTOCOLS
  );

  const isLoading = Boolean(
    enabled &&
      address &&
      capabilities.defiInDb &&
      (!liveResult || liveResult.owner !== address)
  );

  const rawProtocols = useMemo(() => {
    if (!enabled || !address) {
      return EMPTY_PROTOCOLS;
    }
    if (capabilities.defiInDb) {
      if (!liveResult || liveResult.owner !== address) {
        return EMPTY_PROTOCOLS;
      }
      return liveResult.data;
    }
    return memProtocols;
  }, [enabled, address, capabilities.defiInDb, liveResult, memProtocols]);

  const { allProtocols, totalProtocolNetWorth } = useMemo(() => {
    if (!rawProtocols.length) {
      return {
        allProtocols: EMPTY_DISPLAY_PROTOCOLS,
        totalProtocolNetWorth: 0,
      };
    }
    const { list } = snapshot2Display(rawProtocols);
    const sorted = Object.values(list).sort(
      (a, b) => (b.netWorth || 0) - (a.netWorth || 0)
    );
    // Match DeBankCore total_balance formula: clamp negative net_usd_value per position.
    const positiveNetWorth = computePositionClampedProtocolUsdTotal(
      rawProtocols
    );
    return {
      allProtocols: sorted,
      totalProtocolNetWorth: positiveNetWorth,
    };
  }, [rawProtocols]);

  const protocols = useMemo(() => {
    if (!chainServerId) {
      return allProtocols;
    }
    return allProtocols.filter((item) => item.chain === chainServerId);
  }, [allProtocols, chainServerId]);

  const displayProtocolsNetWorth = useMemo(
    () => computeDisplayProtocolsNetWorth(protocols),
    [protocols]
  );

  return {
    protocols,
    allProtocols,
    displayProtocolsNetWorth,
    totalProtocolNetWorth,
    isLoading,
  };
};

export const useAssetHistory = ({
  account,
  enabled,
  chainServerId,
  tokenId,
  protocolTarget,
  isFilterScam = true,
  trustedSigners,
  limit = 100,
}: QueryGate & {
  chainServerId?: string;
  tokenId?: string;
  protocolTarget?: ProtocolHistoryMatchTarget | null;
  isFilterScam?: boolean;
  trustedSigners?: ReadonlySet<string>;
  limit?: number;
}) => {
  const address = account?.address?.toLowerCase() || '';
  const accountType = account?.type || '';
  const capabilities = useMemo(() => resolveStorageCapabilities(account), [
    account,
  ]);
  const sessionKey =
    address && accountType
      ? buildAccountSessionKey(address, accountType)
      : null;

  const liveResult = useLiveQuery(async () => {
    if (!enabled || !address || !capabilities.historyInDb) {
      return { owner: address, data: EMPTY_HISTORY };
    }
    const data = await historyDbService.queryRecent({
      address,
      isFilterScam,
      trustedSigners,
      serverChainId: chainServerId,
      tokenId,
      predicate: protocolTarget
        ? (item) => matchesHistoryProtocol(item, protocolTarget)
        : undefined,
      limit,
    });
    return { owner: address, data };
  }, [
    enabled,
    address,
    capabilities.historyInDb,
    isFilterScam,
    trustedSigners,
    chainServerId,
    tokenId,
    protocolTarget,
    limit,
  ]);

  const memHistory = useConsistencyStore((state) =>
    sessionKey
      ? state.memorySessions[sessionKey]?.history ?? EMPTY_HISTORY
      : EMPTY_HISTORY
  );

  const isLoading = Boolean(
    enabled &&
      address &&
      capabilities.historyInDb &&
      (!liveResult || liveResult.owner !== address)
  );

  const history = useMemo<TxHistoryItemRow[]>(() => {
    if (!enabled || !address) {
      return EMPTY_HISTORY;
    }
    if (capabilities.historyInDb) {
      if (!liveResult || liveResult.owner !== address) {
        return EMPTY_HISTORY;
      }
      return liveResult.data;
    }
    return memHistory
      .filter((item) => {
        if (isFilterScam && isHiddenByScamFilter(item, trustedSigners)) {
          return false;
        }
        if (chainServerId && item.chain !== chainServerId) {
          return false;
        }
        if (tokenId && !matchesHistoryToken(item, tokenId)) {
          return false;
        }
        if (protocolTarget && !matchesHistoryProtocol(item, protocolTarget)) {
          return false;
        }
        return true;
      })
      .slice(0, limit);
  }, [
    enabled,
    address,
    capabilities.historyInDb,
    liveResult,
    memHistory,
    isFilterScam,
    trustedSigners,
    chainServerId,
    tokenId,
    protocolTarget,
    limit,
  ]);

  return {
    history,
    isLoading,
  };
};
