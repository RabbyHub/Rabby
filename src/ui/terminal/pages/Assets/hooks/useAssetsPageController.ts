import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMemoizedFn, useRequest } from 'ahooks';
import { useShallow } from 'zustand/react/shallow';
import { EVENTS, KEYRING_TYPE } from '@/constant';
import type {
  BridgeTxHistoryItem,
  TransactionGroup,
} from '@/background/service/transactionHistory';
import eventBus from '@/eventBus';
import type { Chain } from '@/types/chain';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { usePreferenceStore } from '@/ui/state/preference';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useWhitelistStore } from '@/ui/state/whitelist';
import { useRabbyDispatch } from '@/ui/store';
import { useWallet } from '@/ui/utils';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import type {
  AbstractPortfolio,
  AbstractPortfolioToken,
} from '@/ui/utils/portfolio/types';
import { formatUsdValue } from '@/ui/utils/number';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { formChartData } from '@/ui/views/Dashboard/components/BalanceView/useCurve';
import { bridgeHistoryStatusKey } from '@/ui/views/Bridge/utils/historyRefresh';
import { useBridgeHistoryByTxIds } from '@/ui/views/History/hooks/useBridgeHistoryByTxIds';
import { filterMyAccounts, isSupportDBAccount } from '@/utils/account';
import { findChainByEnum } from '@/utils/chain';
import {
  buildAccountSessionKey,
  buildProtocolHistoryMatchTarget,
  createAssetsCoordinator,
  EMPTY_HIGHLIGHTS,
  EMPTY_TX_TRIGGERS,
  resolveStorageCapabilities,
  useAssetBalance,
  useAssetCurve,
  useAssetHistory,
  useAssetProtocols,
  useAssetTokens,
  useConsistencyStore,
} from '../../../assets-engine';
import type { AssetsConsistencyCoordinator } from '../../../assets-engine';
import { buildTerminalHistoryRows } from '../components/History/bridgeHistoryAdapter';
import { buildProtocolPositionKey } from '../components/Holdings/protocolFormatters';

export type HoldingTab = 'tokens' | 'defi';

export interface SelectedProtocolPosition {
  key: string;
  project: DisplayedProject;
  portfolio: AbstractPortfolio;
  index: number;
}

const EMPTY_STRING_ARRAY: string[] = [];

// Process-lifetime guard: clear cached memory sessions/curves/events on lock or
// password reset even when AssetsPage is unmounted (e.g. user navigated to /dapps).
let consistencyStoreLockSubscribed = false;
const ensureConsistencyStoreLockCleanup = () => {
  if (consistencyStoreLockSubscribed) {
    return;
  }
  consistencyStoreLockSubscribed = true;
  useWalletStatusStore.subscribe((state, prev) => {
    const wasUnlocked = prev.isInitialized && prev.isBooted && prev.isUnlocked;
    const isNowUnlocked =
      state.isInitialized && state.isBooted && state.isUnlocked;
    if (wasUnlocked && !isNowUnlocked) {
      useConsistencyStore.getState().clearSession();
    }
  });
};

export const useAssetsPageController = () => {
  ensureConsistencyStoreLockCleanup();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();

  // Full session gate matching AddressSwitcher & SiteSwitch (lock + password reset).
  const unlocked = useWalletStatusStore(
    (state) => state.isInitialized && state.isBooted && state.isUnlocked
  );
  const unlockedRef = useRef(unlocked);
  unlockedRef.current = unlocked;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Keep currentAccount synced across Popup / Desktop / Terminal while unlocked.
  useSyncCurrentAccount();
  const currentAccount = useCurrentAccount();

  const [accountReadyAfterUnlock, setAccountReadyAfterUnlock] = useState(false);
  const [selectedChainEnum, setSelectedChainEnumState] = useState<
    string | undefined
  >(undefined);
  const [holdingTab, setHoldingTabState] = useState<HoldingTab>('tokens');
  const [selectedTokenKey, setSelectedTokenKey] = useState<string | null>(null);
  const [selectedProtocolKey, setSelectedProtocolKey] = useState<string | null>(
    null
  );
  const [isFilterScam, setIsFilterScam] = useState(true);
  const [pendingGroups, setPendingGroups] = useState<TransactionGroup[]>([]);
  const pendingCount = pendingGroups.length;

  const setSelectedChainEnum = useCallback((chainEnum: string | undefined) => {
    setSelectedChainEnumState(chainEnum);
  }, []);

  const setHoldingTab = useCallback((nextTab: HoldingTab) => {
    setHoldingTabState(nextTab);
    if (nextTab !== 'tokens') {
      setSelectedTokenKey(null);
    }
    if (nextTab !== 'defi') {
      setSelectedProtocolKey(null);
    }
  }, []);

  const clearSelectedDetail = useCallback(() => {
    setSelectedTokenKey(null);
    setSelectedProtocolKey(null);
  }, []);

  const selectToken = useCallback((token: AbstractPortfolioToken) => {
    const key = `${token.chain}:${token._tokenId.toLowerCase()}`;
    setHoldingTabState('tokens');
    setSelectedProtocolKey(null);
    setSelectedTokenKey((prev) => (prev === key ? null : key));
  }, []);

  const selectProtocolPosition = useCallback(
    (project: DisplayedProject, portfolio: AbstractPortfolio) => {
      const key = buildProtocolPositionKey(project.id, portfolio.id);
      setHoldingTabState('defi');
      setSelectedTokenKey(null);
      setSelectedProtocolKey((prev) => (prev === key ? null : key));
    },
    []
  );

  const hiddenBalance = usePreferenceStore((state) => state.hiddenBalance);
  const toggleHiddenBalance = useMemoizedFn(() => {
    const {
      hiddenBalance: current,
      setHiddenBalance,
    } = usePreferenceStore.getState();
    void setHiddenBalance(!current).catch((error) => {
      console.error('[terminal/assets] failed to toggle hiddenBalance', error);
    });
  });

  const selectedChain = useMemo<Chain | undefined>(
    () =>
      selectedChainEnum
        ? findChainByEnum(selectedChainEnum) ?? undefined
        : undefined,
    [selectedChainEnum]
  );
  const selectedChainServerId = selectedChain?.serverId;

  // On unlock, fetch the fresh current account before letting the coordinator
  // bootstrap, so a pre-lock cached account can never bootstrap if switched in Popup.
  useEffect(() => {
    let active = true;
    if (!unlocked) {
      setAccountReadyAfterUnlock(false);
      setPendingGroups([]);
      return;
    }
    setAccountReadyAfterUnlock(false);
    dispatch.account
      .getCurrentAccountAsync()
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setAccountReadyAfterUnlock(true);
        }
      });
    return () => {
      active = false;
    };
  }, [unlocked, dispatch.account]);

  const effectiveAccount =
    unlocked && accountReadyAfterUnlock ? currentAccount : null;
  const activeAddress = effectiveAccount?.address?.toLowerCase() || '';
  const activeAccountType = effectiveAccount?.type || '';
  const sessionKey =
    activeAddress && activeAccountType
      ? buildAccountSessionKey(activeAddress, activeAccountType)
      : null;

  const coordinatorRef = useRef<AssetsConsistencyCoordinator | null>(null);
  if (!coordinatorRef.current) {
    coordinatorRef.current = createAssetsCoordinator({
      wallet,
      isUnlocked: () => unlockedRef.current,
    });
  }

  // Lifecycle management: stop + clear immediately on lock/reset; start on valid session.
  useEffect(() => {
    const coordinator = coordinatorRef.current!;
    if (!unlocked) {
      coordinator.stop({ clearStore: true });
      return;
    }
    if (!effectiveAccount) {
      coordinator.stop({ clearStore: false });
      return;
    }
    void coordinator.start(effectiveAccount);
  }, [unlocked, effectiveAccount, activeAddress, activeAccountType]);

  // Cleanup on unmount: stop watcher, cancel queues, and release delta tracking maps.
  useEffect(() => {
    const coordinator = coordinatorRef.current;
    return () => {
      coordinator?.stop({ clearStore: false, clearDeltaSource: true });
    };
  }, []);

  // Trusted signers for HistoryCard scam filtering (mirrors src/db/hooks/history.ts).
  const whitelist = useWhitelistStore(
    (state) => state.whitelists ?? EMPTY_STRING_ARRAY
  );
  const { data: myAddresses } = useRequest(
    async () => {
      const accounts = await wallet.getAllVisibleAccountsArray();
      return accounts
        .filter((item) => filterMyAccounts(item).isMyImported)
        .map((item) => item.address);
    },
    { ready: unlocked && isFilterScam, refreshDeps: [unlocked, isFilterScam] }
  );

  const trustedSigners = useMemo(() => {
    const set = new Set<string>();
    for (const addr of whitelist) {
      set.add(addr.toLowerCase());
    }
    for (const addr of myAddresses || EMPTY_STRING_ARRAY) {
      set.add(addr.toLowerCase());
    }
    return set;
  }, [whitelist, myAddresses]);

  // Live pending transactions (current address; skipped for Gnosis).
  const refreshPendingCount = useMemoizedFn(async () => {
    if (
      !unlockedRef.current ||
      !activeAddress ||
      activeAccountType === KEYRING_TYPE.GnosisKeyring
    ) {
      setPendingGroups([]);
      return;
    }
    try {
      const result = await wallet.getTransactionHistory(activeAddress);
      const pendings = Array.isArray(result?.pendings)
        ? [...result.pendings].sort(
            (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
          )
        : [];
      if (mountedRef.current && unlockedRef.current) {
        setPendingGroups(pendings);
      }
    } catch {
      if (mountedRef.current) {
        setPendingGroups([]);
      }
    }
  });

  useEffect(() => {
    void refreshPendingCount();
  }, [unlocked, activeAddress, activeAccountType, refreshPendingCount]);

  useEffect(() => {
    if (!unlocked || !activeAddress) {
      return;
    }
    const handleReloadTx = (payload?: { addressList?: string[] }) => {
      if (
        payload?.addressList?.length &&
        !payload.addressList.some(
          (addr) => addr.toLowerCase() === activeAddress
        )
      ) {
        return;
      }
      void refreshPendingCount();
    };
    const handleSubmitting = () => {
      void refreshPendingCount();
    };

    eventBus.addEventListener(EVENTS.RELOAD_TX, handleReloadTx);
    eventBus.addEventListener(EVENTS.TX_SUBMITTING, handleSubmitting);
    return () => {
      eventBus.removeEventListener(EVENTS.RELOAD_TX, handleReloadTx);
      eventBus.removeEventListener(EVENTS.TX_SUBMITTING, handleSubmitting);
    };
  }, [unlocked, activeAddress, refreshPendingCount]);

  // Layer 4 unified reactive queries.
  const queriesEnabled = Boolean(unlocked && effectiveAccount);
  const { balance, isLoading: isBalanceLoading } = useAssetBalance({
    account: effectiveAccount,
    enabled: queriesEnabled,
  });
  const { curveData } = useAssetCurve({
    account: effectiveAccount,
    enabled: queriesEnabled,
  });
  // Clear token & protocol detail selection when switching accounts or locking.
  useEffect(() => {
    setSelectedTokenKey(null);
    setSelectedProtocolKey(null);
  }, [unlocked, sessionKey]);

  const {
    tokens,
    allDisplayTokens,
    coreDisplayTokensUsdTotal,
    totalTokenUsdValue,
    isLoading: isTokensLoading,
  } = useAssetTokens({
    account: effectiveAccount,
    enabled: queriesEnabled,
    chainServerId: selectedChainServerId,
  });

  // Resolve from all-chain `allDisplayTokens` so changing the left-list chain
  // filter never closes or clears an open Token detail view.
  const selectedToken = useMemo<AbstractPortfolioToken | null>(() => {
    if (!selectedTokenKey) {
      return null;
    }
    return (
      allDisplayTokens.find(
        (token) =>
          `${token.chain}:${token._tokenId.toLowerCase()}` === selectedTokenKey
      ) ?? null
    );
  }, [allDisplayTokens, selectedTokenKey]);

  const {
    protocols,
    allProtocols,
    displayProtocolsNetWorth,
    totalProtocolNetWorth,
    isLoading: isProtocolsLoading,
  } = useAssetProtocols({
    account: effectiveAccount,
    enabled: queriesEnabled,
    chainServerId: selectedChainServerId,
  });

  // Resolve from all-chain `allProtocols` so changing the left-list chain
  // filter never closes or clears an open Protocol detail view.
  const selectedProtocolSelection = useMemo<SelectedProtocolPosition | null>(() => {
    if (!selectedProtocolKey) {
      return null;
    }
    for (const project of allProtocols) {
      for (let i = 0; i < project._portfolios.length; i += 1) {
        const portfolio = project._portfolios[i];
        const key = buildProtocolPositionKey(project.id, portfolio.id);
        if (key === selectedProtocolKey) {
          return { key, project, portfolio, index: i };
        }
      }
    }
    return null;
  }, [allProtocols, selectedProtocolKey]);

  const protocolHistoryTarget = useMemo(() => {
    if (!selectedProtocolSelection) {
      return null;
    }
    const { project, portfolio, index } = selectedProtocolSelection;
    return buildProtocolHistoryMatchTarget({
      projectId: project.id,
      chain: project.chain,
      selectedPortfolio: portfolio._originPortfolio,
      allPortfolios: project._portfolios.map((p) => p._originPortfolio),
      selectedIndex: index,
    });
  }, [selectedProtocolSelection]);

  const isFilteredHistory = Boolean(
    selectedToken || selectedProtocolSelection || selectedChainServerId
  );

  const { history, isLoading: isHistoryLoading } = useAssetHistory({
    account: effectiveAccount,
    enabled: queriesEnabled,
    chainServerId: selectedToken
      ? selectedToken.chain
      : selectedProtocolSelection
      ? selectedProtocolSelection.project.chain
      : selectedChainServerId,
    tokenId: selectedToken?._tokenId,
    protocolTarget: selectedToken ? null : protocolHistoryTarget,
    isFilterScam,
    trustedSigners,
    limit: 120,
  });

  // 单链 / Token / 协议筛选时仍读取一份全链历史，以便识别源链 Bridge 交易并把目标链到账交易也升级为完整 Bridge 行。
  const { history: unfilteredHistory } = useAssetHistory({
    account: effectiveAccount,
    enabled: queriesEnabled && isFilteredHistory,
    isFilterScam,
    trustedSigners,
    limit: 100,
  });

  const allHistoryForBridge = isFilteredHistory ? unfilteredHistory : history;
  const hasLocalBridgeHistory = isSupportDBAccount(effectiveAccount);

  const {
    bridges,
    onRangeChanged: onBridgeLookupRangeChanged,
  } = useBridgeHistoryByTxIds({
    enabled: queriesEnabled && Boolean(activeAddress),
    pollingEnabled: hasLocalBridgeHistory,
    address: activeAddress,
    items: allHistoryForBridge,
  });

  const [bridgeLocals, setBridgeLocals] = useState<BridgeTxHistoryItem[]>([]);
  const bridgeStatusKey = useMemo(() => bridgeHistoryStatusKey(bridges), [
    bridges,
  ]);

  useEffect(() => {
    let disposed = false;
    if (!queriesEnabled || !hasLocalBridgeHistory || !activeAddress) {
      setBridgeLocals([]);
      return;
    }
    wallet
      .getBridgeTxHistory(activeAddress)
      .then((list) => {
        if (!disposed) {
          setBridgeLocals(list || []);
        }
      })
      .catch(() => {
        if (!disposed) {
          setBridgeLocals([]);
        }
      });
    return () => {
      disposed = true;
    };
  }, [
    queriesEnabled,
    hasLocalBridgeHistory,
    activeAddress,
    wallet,
    bridgeStatusKey,
  ]);

  const { rows: historyRows, rawRows: rawHistoryRows } = useMemo(
    () =>
      buildTerminalHistoryRows(
        history,
        bridges,
        allHistoryForBridge,
        bridgeLocals
      ),
    [history, bridges, allHistoryForBridge, bridgeLocals]
  );

  const rawHistoryRowsRef = useRef(rawHistoryRows);
  rawHistoryRowsRef.current = rawHistoryRows;

  const onBridgeHistoryRangeChanged = useCallback(
    (startIndex: number, endIndex: number) => {
      // 仅在全链视图下按当前页范围懒加载后续 20 条批次，避免索引错位。
      if (isFilteredHistory) {
        return;
      }
      onBridgeLookupRangeChanged(
        startIndex,
        endIndex,
        rawHistoryRowsRef.current
      );
    },
    [isFilteredHistory, onBridgeLookupRangeChanged]
  );
  // Only subscribe to low-frequency page-level flags here; high-frequency Sync Lab
  // polling telemetry (`isSyncingHistory`, `lastCheckedAt`, `events`, `pollingEnabled`)
  // is subscribed exclusively inside `SyncLabFloatingWidget` so 20s idle polls
  // cause zero re-renders of the Assets page and lists.
  const storeSnapshot = useConsistencyStore(
    useShallow((state) => {
      const highlightsActive =
        Boolean(process.env.DEBUG) && state.showSyncHighlights;
      return {
        isBootstrapping: state.isBootstrapping,
        recentUpdatedChains: highlightsActive
          ? state.recentUpdatedChains
          : EMPTY_HIGHLIGHTS,
        recentUpdatedProtocolIds: highlightsActive
          ? state.recentUpdatedProtocolIds
          : EMPTY_HIGHLIGHTS,
        txTriggersById: highlightsActive
          ? state.txTriggersById
          : EMPTY_TX_TRIGGERS,
      };
    })
  );

  // If the selected token leaves the list (e.g. transferred out to 0 balance),
  // exit the 3-column detail view cleanly once data is settled.
  useEffect(() => {
    if (
      selectedTokenKey &&
      !selectedToken &&
      !isTokensLoading &&
      !storeSnapshot.isBootstrapping
    ) {
      setSelectedTokenKey(null);
    }
  }, [
    selectedTokenKey,
    selectedToken,
    isTokensLoading,
    storeSnapshot.isBootstrapping,
  ]);

  // Same safeguard for a selected protocol position when withdrawn to 0.
  useEffect(() => {
    if (
      selectedProtocolKey &&
      !selectedProtocolSelection &&
      !isProtocolsLoading &&
      !storeSnapshot.isBootstrapping
    ) {
      setSelectedProtocolKey(null);
    }
  }, [
    selectedProtocolKey,
    selectedProtocolSelection,
    isProtocolsLoading,
    storeSnapshot.isBootstrapping,
  ]);

  // Build 24h chart data and always tail-patch with latest `evmUsdValue`
  // (matching `/v1/user/total_net_curve`'s EVM-only baseline).
  // `formChartData` only appends a realtime point when elapsed <= min(step, 600s);
  // whenever it skips patching, append the latest balance point directly so the
  // rightmost dot and 24h % change always reflect the freshest balance.
  const evmUsdValue = balance?.evmUsdValue ?? null;
  const chartData = useMemo(() => {
    const nowMs = Date.now();
    const formatted = formChartData(curveData, evmUsdValue, nowMs);
    const alreadyPatched = formatted.list.length > curveData.length;
    if (
      !alreadyPatched &&
      typeof evmUsdValue === 'number' &&
      Number.isFinite(evmUsdValue) &&
      formatted.list.length > 0
    ) {
      const nowSec = Math.floor(nowMs / 1000);
      const start = formatted.startUsdValue;
      const delta = evmUsdValue - start;
      const pct =
        start !== 0
          ? `${Math.abs((delta * 100) / start).toFixed(2)}%`
          : `${evmUsdValue === 0 ? '0' : '100.00'}%`;
      const netWorthStr = formatUsdValue(evmUsdValue);
      const changeStr = formatUsdValue(Math.abs(delta));
      return {
        ...formatted,
        list: [
          ...formatted.list,
          {
            value: evmUsdValue,
            netWorth: netWorthStr,
            change: changeStr,
            isLoss: delta < 0,
            changePercent: pct,
            timestamp: nowSec,
          },
        ],
        netWorth: netWorthStr,
        change: changeStr,
        isLoss: delta < 0,
        changePercent: pct,
        isEmptyAssets: evmUsdValue === 0 && start === 0,
      };
    }
    return formatted;
  }, [curveData, evmUsdValue]);

  const chainBalancesMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of balance?.chain_list || []) {
      map.set(item.id, Number(item.usd_value) || 0);
    }
    return map;
  }, [balance]);

  const capabilities = useMemo(
    () => resolveStorageCapabilities(effectiveAccount),
    [effectiveAccount]
  );

  const localEvmAssetsSum = totalTokenUsdValue + totalProtocolNetWorth;

  const manualCheckHistory = useCallback(() => {
    return (
      coordinatorRef.current?.manualCheckHistory() ?? Promise.resolve(false)
    );
  }, []);

  const manualFullRefresh = useCallback(() => {
    return coordinatorRef.current?.manualFullRefresh() ?? Promise.resolve();
  }, []);

  const togglePolling = useCallback(() => {
    const current = useConsistencyStore.getState().pollingEnabled;
    coordinatorRef.current?.setPollingEnabled(!current);
  }, []);

  return {
    unlocked,
    accountReadyAfterUnlock,
    account: effectiveAccount,
    sessionKey,
    capabilities,
    hiddenBalance,
    toggleHiddenBalance,
    selectedChain,
    selectedChainEnum,
    setSelectedChainEnum,
    holdingTab,
    setHoldingTab,
    selectedTokenKey,
    selectedToken,
    selectToken,
    selectedProtocolKey,
    selectedProtocolSelection,
    selectProtocolPosition,
    clearSelectedDetail,
    isFilterScam,
    setIsFilterScam,
    pendingGroups,
    pendingCount,
    balance,
    isBalanceLoading,
    chartData,
    chainBalancesMap,
    tokens,
    allDisplayTokens,
    coreDisplayTokensUsdTotal,
    totalTokenUsdValue,
    isTokensLoading,
    protocols,
    allProtocols,
    displayProtocolsNetWorth,
    totalProtocolNetWorth,
    isProtocolsLoading,
    localEvmAssetsSum,
    history,
    historyRows,
    hasAnyHistory: allHistoryForBridge.length > 0,
    onBridgeHistoryRangeChanged,
    isHistoryLoading,
    ...storeSnapshot,
    manualCheckHistory,
    manualFullRefresh,
    togglePolling,
  };
};
