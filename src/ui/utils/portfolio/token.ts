import { useEffect, useMemo, useRef } from 'react';
import { useMemoizedFn, useRequest } from 'ahooks';

import { isFullVersionAccountType } from '@/utils/account';
import { syncDbService } from '@/db/services/syncDbService';
import { useRabbyDispatch, useRabbySelector } from 'ui/store';
import { tokenDbService } from '@/db/services/tokenDbService';
import { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { CACHE_VALID_DURATION, TOKEN_SYNC_SCENE } from '@/db/constants';
import { findChain } from '@/utils/chain';

import { isSameAddress } from '..';
import { log } from './usePortfolio';
import { useSafeState } from '../safeState';
import { useWallet } from '../WalletContext';
import { AbstractPortfolioToken } from './types';
import {
  commonTokenFilter,
  defaultTokenFilter,
  includeLpTokensFilter,
  isLpToken,
} from './lpToken';
import {
  batchQueryTokens,
  queryTokensCache,
  filterValidChainTokens,
  replaceCoreTokens,
  replaceTokensWithLatest,
  parseTokenItem,
  sortTokenItems,
} from './tokenUtils';
import { useShallow } from 'zustand/react/shallow';

let lastResetTokenListAddr = '';

const filterCommonTokens = (tokens: TokenItem[]) => {
  return tokens.filter(commonTokenFilter);
};

type UseTokensOptions = {
  visible?: boolean;
  updateNonce?: number;
  chainServerId?: string;
  lpTokensOnly?: boolean;
  searchMode?: boolean;
  disableRecommended?: boolean;
  realtimeMode?: boolean;
};

export const useTokens = (
  userAddr: string | undefined,
  {
    visible = true,
    updateNonce = 0,
    chainServerId,
    lpTokensOnly = false,
    searchMode = false,
    disableRecommended = false,
    realtimeMode = false,
  }: UseTokensOptions = {}
) => {
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();

  const { mainnetTokens, testnetTokens } = useRabbySelector(
    useShallow((store) => ({
      mainnetTokens: store.account.tokens,
      testnetTokens: store.account.testnetTokens,
    }))
  );

  const [hasValue, setHasValue] = useSafeState(false);
  const [isLoading, setLoading] = useSafeState(true);
  const [isAllTokenLoading, setIsAllTokenLoading] = useSafeState(true);

  const userAddrRef = useRef('');
  const chainIdRef = useRef<string | undefined>(undefined);

  const abortProcess = useRef<AbortController>(undefined);
  const callCountRef = useRef(0);

  const isTestnet = useMemo(() => {
    return chainServerId
      ? !!findChain({ serverId: chainServerId })?.isTestnet
      : false;
  }, [chainServerId]);

  useEffect(() => {
    if (updateNonce === 0) return;
    loadProcess();
    return () => {
      abortProcess.current?.abort();
    };
  }, [updateNonce]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    if (userAddr) {
      timer = setTimeout(() => {
        if (
          visible &&
          (!isSameAddress(userAddr, userAddrRef.current) ||
            chainServerId !== chainIdRef.current)
        ) {
          abortProcess.current?.abort();
          userAddrRef.current = userAddr;
          chainIdRef.current = chainServerId;
          loadProcess();
        }
      });
    } else {
      setHasValue(false);
    }

    return () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
  }, [userAddr, visible, chainServerId]);

  const loadProcess = async ({ forceRefresh = false } = {}) => {
    callCountRef.current++;
    const callCount = callCountRef.current;
    const abortedFn = () => {
      if (callCount === callCountRef.current) {
        setLoading(false);
        setIsAllTokenLoading(false);
      }
    };

    if (!userAddr || isTestnet) {
      return;
    }

    if (!isSameAddress(userAddr, lastResetTokenListAddr)) {
      await dispatch.account.resetTokenList();
      lastResetTokenListAddr = userAddr;
    }

    const matchedAccount = await wallet.getAccountByAddress(userAddr);
    const shouldPersistTokenCache = matchedAccount
      ? isFullVersionAccountType(matchedAccount as any)
      : false;

    const currentAbort = new AbortController();
    abortProcess.current = currentAbort;

    setLoading(true);
    setIsAllTokenLoading(true);
    setHasValue(false);
    log('======Start-Tokens======', userAddr);

    const dispatchTokenList = (tokens: AbstractPortfolioToken[]) => {
      const displayTokens = filterValidChainTokens(tokens);

      if (isTestnet) {
        dispatch.account.setTestnetTokenList(displayTokens);
      } else {
        dispatch.account.setTokenList(displayTokens);
      }
    };

    const applyTokenItems = (tokens: TokenItem[]) => {
      const validTokens = filterCommonTokens(tokens);

      setHasValue(validTokens.length > 0);
      dispatchTokenList(sortTokenItems(validTokens));
    };

    if (currentAbort.signal.aborted) {
      abortedFn();
      return;
    }

    let currentAllTokens: TokenItem[] = [];

    /**
     * 阶段一：本地 DB 缓存
     * 能用缓存就从缓存取，否则删除缓存
     */
    try {
      if (!shouldPersistTokenCache) {
        await Promise.all([
          tokenDbService.deleteForAddress(userAddr),
          syncDbService.deleteSceneForAddress({
            address: userAddr,
            scene: TOKEN_SYNC_SCENE,
          }),
        ]);
      } else {
        const dbTokens = await tokenDbService.queryTokens(userAddr);
        // 此处用于处理DB残留的可疑token数据
        currentAllTokens = filterCommonTokens(dbTokens);

        if (currentAbort.signal.aborted) {
          abortedFn();
          return;
        }

        if (currentAllTokens.length) {
          applyTokenItems(currentAllTokens);
          setLoading(false);
        }

        const updatedAt =
          (await syncDbService.getUpdatedAt({
            address: userAddr,
            scene: TOKEN_SYNC_SCENE,
          })) || 0;

        const shouldUseDbCache =
          currentAllTokens.length > 0 &&
          !forceRefresh &&
          !realtimeMode &&
          updatedAt > Date.now() - CACHE_VALID_DURATION;

        if (shouldUseDbCache) {
          log('<<==Tokens-cache-hit==>>', userAddr);
          setIsAllTokenLoading(false);
          return;
        }
      }
    } catch (error) {
      // 忽略 db 的影响，直接走线上逻辑
      log('--Terminate-tokens-db-cache-get', userAddr);
    }

    /**
     * 阶段二：接口快照缓存
     * 完成后再决定是否进入完整刷新。
     */
    const snapshot = await queryTokensCache(userAddr, wallet, isTestnet);

    if (!snapshot) {
      log('--Terminate-tokens-snapshot-', userAddr);
      setLoading(false);
      setIsAllTokenLoading(false);
      return;
    }

    if (currentAbort.signal.aborted) {
      log('--Terminate-tokens-snapshot-', userAddr);
      abortedFn();
      return;
    }

    if (snapshot?.length) {
      const isRefreshChain = !!chainServerId && !!currentAllTokens.length;
      currentAllTokens = replaceCoreTokens(currentAllTokens, snapshot);

      // 单链二次刷新时，只多一个请求，可以保留现有 UI，等阶段三全量结果落地。
      if (!isRefreshChain) {
        applyTokenItems(currentAllTokens);
        setLoading(false);
      }
    }

    /**
     * 阶段三：完整 token 刷新
     */
    const tokenRes = await batchQueryTokens(
      userAddr,
      wallet,
      chainServerId,
      isTestnet
    );

    if (!tokenRes) {
      log('--Terminate-tokens- no tokenRes', userAddr);
      setLoading(false);
      setIsAllTokenLoading(false);
      return;
    }

    if (currentAbort.signal.aborted) {
      log('--Terminate-tokens-', userAddr);
      abortedFn();
      return;
    }

    currentAllTokens = filterCommonTokens(
      replaceTokensWithLatest(currentAllTokens, tokenRes, chainServerId)
    );

    if (shouldPersistTokenCache) {
      try {
        await tokenDbService.replaceAddressTokens(userAddr, currentAllTokens);

        if (!chainServerId) {
          await syncDbService.setUpdatedAt({
            address: userAddr,
            scene: TOKEN_SYNC_SCENE,
            updatedAt: Date.now(),
          });
        }
      } catch (error) {
        // 忽略 db 的影响，不写缓存，直走内存
        log('--Terminate-tokens-db-cache-set', userAddr);
      }
    }

    if (currentAbort.signal.aborted) {
      log('--Terminate-tokens-db-cache-set', userAddr);
      abortedFn();
      return;
    }

    applyTokenItems(currentAllTokens);

    setLoading(false);
    setIsAllTokenLoading(false);

    log('<<==Tokens-end==>>', userAddr);
  };

  useEffect(() => {
    return () => {
      abortProcess.current?.abort();
    };
  }, []);

  const shouldLoadRecommended = useMemo(() => {
    if (
      !userAddr ||
      lpTokensOnly ||
      searchMode ||
      isLoading ||
      isTestnet ||
      !visible ||
      !!mainnetTokens.list.length ||
      disableRecommended
    ) {
      return false;
    }
    const currentChainTokenLength = mainnetTokens.list.filter(
      (token) => token.chain === chainServerId
    ).length;
    return currentChainTokenLength === 0;
  }, [
    userAddr,
    lpTokensOnly,
    searchMode,
    isLoading,
    isTestnet,
    visible,
    mainnetTokens.list,
    chainServerId,
    disableRecommended,
  ]);

  const {
    data: recommendedTokensData,
    error: recommendedTokensError,
    loading: loadingRecommendedTokens,
  } = useRequest(
    async () => {
      if (!shouldLoadRecommended || !userAddr) {
        return [];
      }
      const list = await wallet.openapi.getSwapTokenList(
        userAddr,
        chainServerId || ''
      );

      return list.map(parseTokenItem);
    },
    { refreshDeps: [shouldLoadRecommended, userAddr, chainServerId] }
  );
  // Not the previous chain's tokens after a failed fetch.
  const recommendedTokens = recommendedTokensError
    ? undefined
    : recommendedTokensData;

  const tokens = useMemo(() => {
    const list = isTestnet
      ? testnetTokens.list
      : [...mainnetTokens.list, ...(recommendedTokens || [])];
    if (searchMode) {
      return list.filter(includeLpTokensFilter);
    }
    if (lpTokensOnly) {
      return list.filter(isLpToken);
    }
    return list.filter(defaultTokenFilter);
  }, [
    isTestnet,
    testnetTokens.list,
    mainnetTokens.list,
    recommendedTokens,
    searchMode,
    lpTokensOnly,
  ]);

  const forceRefresh = useMemoizedFn(() => {
    loadProcess({ forceRefresh: true });
  });

  return {
    isLoading: isLoading || loadingRecommendedTokens,
    isAllTokenLoading: isAllTokenLoading || loadingRecommendedTokens,
    tokens,
    hasValue,
    updateData: forceRefresh,
  };
};
