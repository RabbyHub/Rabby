import { useSearchParams } from 'react-router';
import { useSwapStore } from '@/ui/state/swap';
import { getUiType, isSameAddress, useWallet } from '@/ui/utils';
import { CHAINS_ENUM } from '@/types/chain';
import { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { WrapTokenAddressMap } from '@rabby-wallet/rabby-swap';
import BigNumber from 'bignumber.js';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDebounceEffect, useDebounceFn, useRequest } from 'ahooks';
import {
  isSwapWrapToken,
  QuoteProvider,
  TDexQuoteData,
  useQuoteMethods,
} from './quote';
import { useRefreshId, useSetQuoteVisible, useSetRefreshId } from './context';
import { useChainGasMarket } from '@/ui/hooks/useChainGasMarket';
import { useAsyncInitializeChainList } from '@/ui/hooks/useChain';
import { EVENTS, SWAP_SUPPORT_CHAINS } from '@/constant';
import { findChain, findChainByEnum } from '@/utils/chain';
import { GasLevelType } from '../Component/ReserveGasPopup';
import { getSwapAutoSlippageValue, useSwapSlippage } from './slippage';
import { useLowCreditState } from '../Component/LowCreditModal';
import eventBus from '@/eventBus';
import { useAutoSlippageEffect } from './autoSlippageEffect';
import { getChainDefaultToken } from '@/ui/utils/token';
import {
  getGasTokenBalance,
  convert18RawToTokenRaw,
} from '@/utils/transaction';
import { isTempoChain } from '@/utils/tempo';
import { useGasAccountDepositFlowActive } from '@/ui/views/GasAccount/hooks/runtime';
import { isQuoteReceiveValueTooLowForEarlyDisplay } from '@/ui/utils/quote';
import { getDefaultSwapToTokenItem } from '@/constant/dex-swap';
import { getRabbyFeeInfo } from './fee';
const isTab = getUiType().isTab;

export const enableInsufficientQuote = true;

const getDexQuoteReceiveAmount = (
  quote: TDexQuoteData,
  receiveToken: TokenItem
) =>
  new BigNumber(quote.data?.toTokenAmount || 0)
    .div(10 ** (quote.data?.toTokenDecimals || receiveToken.decimals))
    .toString();

const isDexQuoteSelectable = (quote: TDexQuoteData) =>
  !quote.loading &&
  !!quote.data &&
  !!quote.preExecResult &&
  !!quote.preExecResult.isSdkPass;

const isTokenOnChain = (token: TokenItem | undefined, chain: CHAINS_ENUM) => {
  const chainInfo = findChainByEnum(chain);

  return !!token && !!chainInfo && token.chain === chainInfo.serverId;
};

export const getDexQuoteScore = ({
  quote,
  receiveToken,
  inSufficient,
}: {
  quote: TDexQuoteData;
  receiveToken: TokenItem;
  inSufficient: boolean;
}) => {
  if (!isDexQuoteSelectable(quote)) {
    return new BigNumber(Number.MIN_SAFE_INTEGER);
  }

  const receiveAmount = new BigNumber(
    getDexQuoteReceiveAmount(quote, receiveToken)
  );

  if (inSufficient || !receiveToken.price) {
    return receiveAmount;
  }

  return receiveAmount
    .times(receiveToken.price)
    .minus(quote.preExecResult?.gasUsdValue || 0);
};

const useTokenInfo = ({
  userAddress,
  chain,
  defaultToken,
  refreshTokenId,
}: {
  userAddress?: string;
  chain?: CHAINS_ENUM;
  defaultToken?: TokenItem;
  refreshTokenId?: number;
}) => {
  const wallet = useWallet();
  const [token, setToken] = useState<TokenItem | undefined>(defaultToken);

  const { data: value, loading, error } = useRequest(
    async () => {
      if (userAddress && token?.id && chain) {
        const data = await wallet.openapi.getToken(
          userAddress,
          findChainByEnum(chain)!.serverId,
          token.id
        );
        return data;
      }
    },
    {
      refreshDeps: [
        userAddress,
        token?.id,
        token?.raw_amount_hex_str,
        chain,
        refreshTokenId,
      ],
    }
  );

  useDebounceEffect(
    () => {
      if (value && !error && !loading) {
        setToken(value);
      }
    },
    [value, error, loading],
    { wait: 300 }
  );

  if (error) {
    console.error('token info error', chain, token?.symbol, token?.id, error);
  }
  return [token, setToken] as const;
};

export const useTokenPair = (userAddress: string) => {
  const refreshId = useRefreshId();
  const setRefreshId = useSetRefreshId();
  const wallet = useWallet();
  const depositFlowActive = useGasAccountDepositFlowActive();

  const initialSelectedChain = useSwapStore(
    (state) => state.$$initialSelectedChain
  );
  const storeSelectedChain = useSwapStore((state) => state.selectedChain);
  const storeSelectedFromToken = useSwapStore(
    (state) => state.selectedFromToken
  );
  const storeSelectedToToken = useSwapStore((state) => state.selectedToToken);
  const {
    oChain,
    defaultSelectedFromToken,
    defaultSelectedToToken,
  } = useMemo(() => {
    const selectedChain = storeSelectedChain || CHAINS_ENUM.ETH;
    const selectedFromToken = isTokenOnChain(
      storeSelectedFromToken,
      selectedChain
    )
      ? storeSelectedFromToken
      : undefined;
    const selectedToToken = isTokenOnChain(storeSelectedToToken, selectedChain)
      ? storeSelectedToToken
      : undefined;

    return {
      oChain: selectedChain,
      defaultSelectedFromToken: selectedFromToken,
      defaultSelectedToToken:
        selectedToToken?.id !== selectedFromToken?.id
          ? selectedToToken
          : undefined,
    };
  }, [storeSelectedChain, storeSelectedFromToken, storeSelectedToToken]);
  const setSelectedChain = useSwapStore((s) => s.setSelectedChain);
  const setSelectedFromToken = useSwapStore((s) => s.setSelectedFromToken);
  const setSelectedToToken = useSwapStore((s) => s.setSelectedToToken);

  const [chain, setChain] = useState(oChain);

  const handleChain = useCallback(
    (c: CHAINS_ENUM) => {
      setChain(c);
      if (!isTab) {
        setSelectedChain(c);
      }
    },
    [setSelectedChain]
  );
  const [refreshTokenId, updateRefreshTokenId] = useState(0);
  const quoteRefreshLockedRef = useRef(false);
  const refreshTokensInfo = useCallback(
    () => updateRefreshTokenId((e) => e + 1),
    [updateRefreshTokenId]
  );
  useEffect(() => {
    const refreshToken = (params: { addressList: string[] }) => {
      if (depositFlowActive || quoteRefreshLockedRef.current) {
        return;
      }
      if (
        userAddress &&
        params?.addressList?.find((item) => {
          return isSameAddress(item || '', userAddress || '');
        })
      ) {
        refreshTokensInfo();
      }
    };

    eventBus.addEventListener(EVENTS.RELOAD_TX, refreshToken);
    return () => {
      eventBus.removeEventListener(EVENTS.RELOAD_TX, refreshToken);
    };
  }, [depositFlowActive, refreshTokensInfo, userAddress]);

  const [payToken, setPayToken] = useTokenInfo({
    userAddress,
    chain,
    defaultToken: defaultSelectedFromToken || getChainDefaultToken(chain),
    refreshTokenId,
  });

  const [receiveToken, _setReceiveToken] = useTokenInfo({
    userAddress,
    chain,
    defaultToken: defaultSelectedToToken,
    refreshTokenId,
  });
  const {
    lowCreditToken,
    lowCreditVisible,
    setLowCreditToken,
    setLowCreditVisible,
  } = useLowCreditState(receiveToken);

  const setReceiveToken = useCallback(
    (token?: TokenItem) => {
      _setReceiveToken(token);
      if (token) {
        if (token?.low_credit_score) {
          setLowCreditToken(token);
          setLowCreditVisible(true);
        }
      }
    },
    [_setReceiveToken]
  );

  const [bestQuoteDex, setBestQuoteDex] = useState<string>('');

  const setActiveProvider: React.Dispatch<
    React.SetStateAction<QuoteProvider | undefined>
  > = useCallback((p) => {
    if (quoteRefreshLockedRef.current) {
      return;
    }

    if (quoteFetchingRef.current) {
      setOriActiveProvider(p);
      if (p && !depositFlowActiveRef.current) {
        setQuoteRefreshCountdown((prev) => {
          if (prev?.expired || prev?.frozen) {
            return prev;
          }
          return { startedAt: 0, deadline: 0, frozen: true };
        });
      } else if (!p) {
        setQuoteRefreshCountdown((prev) => (prev?.expired ? prev : null));
      }
      return;
    }

    if (expiredTimer.current) {
      clearTimeout(expiredTimer.current);
      expiredTimer.current = undefined;
    }
    setQuoteRefreshCountdown(null);

    if (p && !depositFlowActiveRef.current) {
      const startedAt = Date.now();
      const delay = 1000 * 20;
      setQuoteRefreshCountdown({ startedAt, deadline: startedAt + delay });
      expiredTimer.current = setTimeout(() => {
        expiredTimer.current = undefined;
        setQuoteRefreshCountdown((prev) =>
          prev ? { ...prev, expired: true } : null
        );
        if (!depositFlowActiveRef.current && !quoteRefreshLockedRef.current) {
          setPending(true);
          setRefreshId((e) => e + 1);
        }
      }, delay);
    }

    setOriActiveProvider(p);
  }, []);

  const switchChain = useCallback(
    (c: CHAINS_ENUM, opts?: { payTokenId?: string; changeTo?: boolean }) => {
      handleChain(c);
      if (!opts?.changeTo) {
        setPayToken({
          ...getChainDefaultToken(c),
          ...(opts?.payTokenId ? { id: opts?.payTokenId } : {}),
        });
        setReceiveToken(undefined);
      } else {
        setReceiveToken({
          ...getChainDefaultToken(c),
          ...(opts?.payTokenId ? { id: opts?.payTokenId } : {}),
        });
        // setPayToken(undefined);
      }
      setPayAmount('');
      setSlider(0);
      setUseGasPrice(false);
      setActiveProvider(undefined);
    },
    [setPayToken, setReceiveToken, handleChain, setActiveProvider]
  );

  const [searchParams] = useSearchParams();
  const [searchObj] = useState<{
    payTokenId?: string;
    chain?: string;
    inputAmount?: string;
    receiveTokenId?: string;
    isMax?: boolean;
  }>(() => Object.fromEntries(searchParams));
  const [chainInitialized, setChainInitialized] = useState(
    !!initialSelectedChain ||
      !!searchObj?.chain ||
      !!searchObj?.payTokenId ||
      !!searchObj?.receiveTokenId
  );

  useAsyncInitializeChainList({
    // NOTICE: now `useTokenPair` is only used for swap page, so we can use `SWAP_SUPPORT_CHAINS` here
    supportChains: SWAP_SUPPORT_CHAINS,
    onChainInitializedAsync: (firstEnum) => {
      // only init chain if it's not cached before
      if (
        !searchObj?.chain &&
        !searchObj.payTokenId &&
        !searchObj.receiveTokenId &&
        !initialSelectedChain
      ) {
        switchChain(firstEnum);
      }
      setChainInitialized(true);
    },
  });

  useEffect(() => {
    if (!isTab) {
      setSelectedFromToken(payToken);
    }
  }, [payToken]);

  useEffect(() => {
    if (!isTab) {
      setSelectedToToken(receiveToken);
    }
  }, [receiveToken]);

  const [inputAmount, setPayAmount] = useState('');

  const [slider, setSlider] = useState<number>(0);

  const [swapUseSlider, setSwapUseSlider] = useState<boolean>(false);

  const [isDraggingSlider, setIsDraggingSlider] = useState<boolean>(false);

  const onChangeSlider = useCallback(
    (v: number, syncAmount?: boolean) => {
      if (payToken) {
        setIsDraggingSlider(true);
        setSwapUseSlider(true);
        setSlider(v);
        setUseGasPrice(false);

        if (syncAmount) {
          setIsDraggingSlider(false);
        }

        if (v === 100) {
          handleSlider100();
          return;
        }

        const newAmountBn = new BigNumber(v)
          .div(100)
          .times(tokenAmountBn(payToken));
        const isTooSmall = newAmountBn.lt(0.0001);
        setPayAmount(
          isTooSmall
            ? newAmountBn.toString(10)
            : new BigNumber(newAmountBn.toFixed(4, 1)).toString(10)
        );
      }
    },
    [payToken]
  );

  const slippageObj = useSwapSlippage();

  const [currentProvider, setOriActiveProvider] = useState<
    QuoteProvider | undefined
  >();

  const expiredTimer = useRef<NodeJS.Timeout>(undefined);
  const quoteFetchingRef = useRef(false);
  const [quoteRefreshCountdown, setQuoteRefreshCountdown] = useState<{
    startedAt: number;
    deadline: number;
    expired?: boolean;
    frozen?: boolean;
  } | null>(null);
  const depositFlowActiveRef = useRef(depositFlowActive);
  const previousDepositFlowActiveRef = useRef(depositFlowActive);

  useEffect(() => {
    depositFlowActiveRef.current = depositFlowActive;
  }, [depositFlowActive]);

  const exchangeToken = useCallback(() => {
    setPayToken(receiveToken);
    setReceiveToken(payToken);
    setPayAmount('');
    setSlider(0);
    setUseGasPrice(false);
  }, [setPayToken, receiveToken, setReceiveToken, payToken]);

  const payTokenIsNativeToken = useMemo(() => {
    if (payToken) {
      return isSameAddress(
        payToken.id,
        findChainByEnum(chain)!.nativeTokenAddress
      );
    }
    return false;
  }, [chain, payToken]);

  const isTempoSwapChain = useMemo(
    () => isTempoChain(findChainByEnum(chain)?.serverId),
    [chain]
  );

  const {
    data: tempoGasTokenData,
    error: tempoGasTokenError,
    loading: isTempoGasTokenLoading,
  } = useRequest(
    async () => {
      if (!userAddress || !isTempoSwapChain) {
        return null;
      }

      return getGasTokenBalance({
        wallet,
        address: userAddress,
        chainId: findChainByEnum(chain)!.id,
      });
    },
    { refreshDeps: [wallet, userAddress, chain, refreshId, isTempoSwapChain] }
  );
  // Not the previous chain's gas token after a failed fetch.
  const tempoGasTokenInfo = tempoGasTokenError ? undefined : tempoGasTokenData;

  const payTokenIsTempoFeeToken = useMemo(() => {
    if (
      !isTempoSwapChain ||
      !payToken?.id ||
      !tempoGasTokenInfo?.token.tokenId
    ) {
      return false;
    }

    return isSameAddress(payToken.id, tempoGasTokenInfo.token.tokenId);
  }, [isTempoSwapChain, payToken?.id, tempoGasTokenInfo?.token.tokenId]);

  const payTokenIsGasToken = useMemo(
    () => payTokenIsNativeToken || payTokenIsTempoFeeToken,
    [payTokenIsNativeToken, payTokenIsTempoFeeToken]
  );

  const [passGasPrice, setUseGasPrice] = useState(false);

  const handleAmountChange = useCallback(
    (v: string) => {
      if (!/^\d*(\.\d*)?$/.test(v)) {
        return;
      }
      setPayAmount(v);
      if (payToken) {
        const slider = v
          ? Number(
              new BigNumber(v || 0)
                .div(tokenAmountBn(payToken))
                .times(100)
                .toFixed(0)
            )
          : 0;
        setSlider(slider < 0 ? 0 : slider > 100 ? 100 : slider);
        if (!payToken?.amount) {
          setSlider(0);
        }
      }
      setUseGasPrice(false);
      setSwapUseSlider(false);
    },
    [payToken]
  );

  const [gasLevel, setGasLevel] = useState<GasLevelType>('normal');
  const gasPriceRef = useRef<number>(undefined);

  const chainServerId = findChainByEnum(chain)?.serverId;
  const { gasList, ready: isGasMarketReady } = useChainGasMarket({
    chainServerId,
    loadGasMarket: (id) => wallet.gasMarketV2({ chainId: id }),
  });

  useEffect(() => {
    gasPriceRef.current = undefined;
    setGasLevel('normal');
  }, [chain]);

  const normalGasPrice = useMemo(
    () => gasList?.find((e) => e.level === 'normal')?.price,
    [gasList]
  );

  const nativeTokenDecimals = useMemo(
    () => findChain({ enum: chain })?.nativeTokenDecimals || 1e18,
    [chain]
  );

  const gasLimit = useMemo(
    () => (chain === CHAINS_ENUM.ETH ? 1000000 : 2000000),
    [chain]
  );

  const gasTokenDecimals = useMemo(() => {
    if (payTokenIsNativeToken) {
      return nativeTokenDecimals;
    }

    if (payTokenIsTempoFeeToken) {
      return tempoGasTokenInfo?.token.decimals || payToken?.decimals || 18;
    }

    return undefined;
  }, [
    nativeTokenDecimals,
    payTokenIsNativeToken,
    payTokenIsTempoFeeToken,
    payToken?.decimals,
    tempoGasTokenInfo?.token.decimals,
  ]);

  useEffect(() => {
    if (
      payTokenIsGasToken &&
      isGasMarketReady &&
      gasList &&
      gasTokenDecimals !== undefined
    ) {
      const checkGasIsEnough = (price: number) => {
        return new BigNumber(payToken?.raw_amount_hex_str || 0, 16).gte(
          convert18RawToTokenRaw(
            new BigNumber(gasLimit).times(price),
            gasTokenDecimals
          )
        );
      };
      const normalPrice =
        gasList?.find((e) => e.level === 'normal')?.price || 0;
      const isNormalEnough = checkGasIsEnough(normalPrice);
      if (isNormalEnough) {
        gasPriceRef.current = normalGasPrice;
      } else {
        gasPriceRef.current = undefined;
      }
      return;
    }

    gasPriceRef.current = undefined;
  }, [
    payTokenIsGasToken,
    isGasMarketReady,
    gasList,
    gasLimit,
    gasTokenDecimals,
    normalGasPrice,
    payToken?.raw_amount_hex_str,
  ]);

  const handleSlider100 = useCallback(() => {
    if (payTokenIsGasToken && payToken && gasPriceRef.current !== undefined) {
      const decimals = gasTokenDecimals || 18;
      const val = tokenAmountBn(payToken).minus(
        convert18RawToTokenRaw(
          new BigNumber(gasLimit).times(gasPriceRef.current),
          decimals
        ).div(new BigNumber(10).pow(decimals))
      );
      if (!val.lt(0)) {
        setUseGasPrice(true);
      } else {
        setUseGasPrice(false);
      }
      setPayAmount(
        val.lt(0) ? tokenAmountBn(payToken).toString(10) : val.toString(10)
      );
    } else {
      setUseGasPrice(false);
      if (payToken) {
        setPayAmount(tokenAmountBn(payToken).toString(10));
      }
    }
  }, [payToken, gasTokenDecimals, gasLimit, payTokenIsGasToken]);

  useEffect(() => {
    if (
      slider === 100 &&
      swapUseSlider &&
      payToken?.amount &&
      isGasMarketReady &&
      (!isTempoSwapChain || !isTempoGasTokenLoading)
    ) {
      handleSlider100();
    }
  }, [
    slider,
    swapUseSlider,
    payToken?.amount,
    isGasMarketReady,
    isTempoSwapChain,
    isTempoGasTokenLoading,
    handleSlider100,
  ]);

  const isStableCoin = useMemo(() => {
    if (payToken?.price && receiveToken?.price) {
      return new BigNumber(payToken?.price)
        .minus(receiveToken?.price)
        .div(payToken?.price)
        .abs()
        .lte(0.01);
    }
    return false;
  }, [payToken, receiveToken]);

  const autoSlippageValue = getSwapAutoSlippageValue(isStableCoin);

  const [isWrapToken, wrapTokenSymbol] = useMemo(() => {
    if (payToken?.id && receiveToken?.id) {
      const res = isSwapWrapToken(payToken?.id, receiveToken?.id, chain);
      return [
        res,
        isSameAddress(payToken?.id, WrapTokenAddressMap[chain])
          ? payToken.symbol
          : receiveToken.symbol,
      ];
    }
    return [false, ''];
  }, [
    payToken?.id,
    receiveToken?.id,
    chain,
    payToken?.symbol,
    receiveToken?.symbol,
  ]);

  const { feeRate, feeTier } = useMemo(
    () =>
      getRabbyFeeInfo({
        payAmount: inputAmount,
        payTokenPrice: payToken?.price || 0,
        payToken,
        receiveToken,
        isWrapToken,
      }),
    [inputAmount, isWrapToken, payToken, receiveToken]
  );

  const inSufficient = useMemo(
    () =>
      payToken
        ? tokenAmountBn(payToken).lt(inputAmount)
        : new BigNumber(0).lt(inputAmount),
    [payToken, inputAmount]
  );

  const inSufficientCanGetQuote = enableInsufficientQuote
    ? true
    : !inSufficient;
  const canRunQuoteRequest =
    !!(
      userAddress &&
      payToken?.id &&
      receiveToken?.id &&
      chain &&
      Number(inputAmount) > 0 &&
      feeRate
    ) && inSufficientCanGetQuote;

  const [autoSuggestSlippage, setAutoSuggestSlippage] = useState(
    autoSlippageValue
  );

  const { autoSlippage, setSlippage } = slippageObj;
  useEffect(() => {
    if (autoSlippage) {
      setSlippage(autoSlippageValue);
      setAutoSuggestSlippage(autoSlippageValue);
    }
  }, [autoSlippage, setSlippage, autoSlippageValue]);

  const [quoteList, setQuotesList] = useState<TDexQuoteData[]>([]);
  const fetchIdRef = useRef(0);
  const [quoteRequestId, setQuoteRequestId] = useState(0);

  useLayoutEffect(() => {
    fetchIdRef.current += 1;
    setQuoteRequestId(fetchIdRef.current);
    setQuotesList([]);
    setActiveProvider(undefined);
    setPending(canRunQuoteRequest);
  }, [
    canRunQuoteRequest,
    userAddress,
    payToken?.id,
    receiveToken?.id,
    chain,
    inputAmount,
    feeRate,
    slippageObj.slippage,
    slippageObj.autoSlippage,
  ]);

  const setQuote = useCallback(
    (id: number) => (quote: TDexQuoteData) => {
      if (id === fetchIdRef.current) {
        setQuotesList((e) => {
          const index = e.findIndex((q) => q.name === quote.name);
          // setActiveProvider((activeQuote) => {
          //   if (activeQuote?.name === quote.name) {
          //     return undefined;
          //   }
          //   return activeQuote;
          // });

          const v: TDexQuoteData = { ...quote, loading: false };
          if (index === -1) {
            return [...e, v];
          }
          const next = [...e];
          next[index] = v;
          return next;
        });
      }
    },
    []
  );

  const [showMoreVisible, setShowMoreVisible] = useState(false);

  const [pending, setPending] = useState(false);

  const setAutoSlippageMode = slippageObj.setAutoSlippage;
  const setAutoSlippage = useCallback(() => {
    setAutoSlippageMode(true);
  }, [setAutoSlippageMode]);

  useAutoSlippageEffect({
    chainServerId: findChainByEnum(chain)?.serverId || '',
    fromTokenId: payToken?.id || '',
    toTokenId: receiveToken?.id || '',
    onSetAutoSlippage: setAutoSlippage,
  });

  const { getAllQuotes, validSlippage } = useQuoteMethods();
  const {
    loading: quoteLoading,
    error: quotesError,
    run: getQuotes,
  } = useRequest(
    async () => {
      if (expiredTimer.current) {
        clearTimeout(expiredTimer.current);
        expiredTimer.current = undefined;
      }
      if (depositFlowActiveRef.current || quoteRefreshLockedRef.current) {
        setPending(false);
        return;
      }

      fetchIdRef.current += 1;
      const currentFetchId = fetchIdRef.current;
      setQuoteRequestId(currentFetchId);
      if (canRunQuoteRequest && receiveToken && !isDraggingSlider) {
        refreshTokensInfo();

        setQuotesList((e) =>
          e.map((q) => ({ ...q, loading: true, isBest: false }))
        );
        let slippage = slippageObj.slippage;
        if (slippageObj.autoSlippage) {
          try {
            const suggestSlippage = await wallet.openapi.suggestSlippage({
              chain_id: findChainByEnum(chain)!.serverId,
              slippage: new BigNumber(slippageObj.slippage || '0.1')
                .div(100)
                .toFixed(),
              from_token_id: payToken.id,
              to_token_id: receiveToken.id,
              from_token_amount: inputAmount,
            });

            slippage = suggestSlippage.suggest_slippage
              ? new BigNumber(suggestSlippage.suggest_slippage)
                  .times(100)
                  .toFixed()
              : slippageObj.slippage || '0.1';
            if (currentFetchId === fetchIdRef.current) {
              setAutoSuggestSlippage(slippage);
            }
          } catch (error) {
            console.log('suggest_slippage error', error);
          }
        }

        if (currentFetchId !== fetchIdRef.current) {
          return;
        }

        return getAllQuotes({
          userAddress,
          payToken,
          receiveToken,
          slippage: slippage,
          chain,
          payAmount: inputAmount,
          fee: feeRate,
          setQuote: setQuote(currentFetchId),
          inSufficient,
        }).finally(() => {
          if (currentFetchId !== fetchIdRef.current) {
            return;
          }
          setPending(false);
          setShowMoreVisible(true);
        });
      } else {
        setActiveProvider(undefined);
      }
    },
    { manual: true }
  );

  useEffect(() => {
    if (canRunQuoteRequest && !quoteRefreshLockedRef.current) {
      if (expiredTimer.current) {
        clearTimeout(expiredTimer.current);
        expiredTimer.current = undefined;
      }
      setPending(true);
    } else {
      setPending(false);
    }
  }, [
    canRunQuoteRequest,
    slippageObj?.slippage,
    slippageObj.autoSlippage,
    refreshId,
  ]);

  const {
    run: debouncedGetQuotes,
    cancel: cancelQuoteDebounce,
  } = useDebounceFn(
    () => {
      getQuotes();
    },
    { wait: 1000 }
  );

  // Quote again whenever an input of the quote changes.
  useEffect(() => {
    debouncedGetQuotes();
  }, [
    debouncedGetQuotes,
    setActiveProvider,
    canRunQuoteRequest,
    setQuotesList,
    setQuote,
    refreshId,
    userAddress,
    payToken?.id,
    receiveToken?.id,
    chain,
    inputAmount,
    feeRate,
    slippageObj.slippage,
    slippageObj.autoSlippage,
    isDraggingSlider,
  ]);

  const setQuoteRefreshLocked = useCallback(
    (locked: boolean) => {
      quoteRefreshLockedRef.current = locked;

      if (!locked) {
        return;
      }

      fetchIdRef.current += 1;
      setPending(false);
      cancelQuoteDebounce();
      setQuoteRefreshCountdown(null);
      if (expiredTimer.current) {
        clearTimeout(expiredTimer.current);
        expiredTimer.current = undefined;
      }
    },
    [cancelQuoteDebounce]
  );

  const resumeQuoteRefresh = useCallback(() => {
    setQuoteRefreshLocked(false);
    if (canRunQuoteRequest && !depositFlowActiveRef.current) {
      setQuoteRefreshCountdown({ startedAt: 0, deadline: 0, expired: true });
      setPending(true);
    }
    setRefreshId((id) => id + 1);
  }, [canRunQuoteRequest, setQuoteRefreshLocked, setRefreshId]);

  useEffect(() => {
    if (depositFlowActive) {
      setQuoteRefreshCountdown(null);
      if (expiredTimer.current) {
        clearTimeout(expiredTimer.current);
        expiredTimer.current = undefined;
      }
      setPending(false);
      cancelQuoteDebounce();
    } else if (previousDepositFlowActiveRef.current) {
      setRefreshId((e) => e + 1);
    }

    previousDepositFlowActiveRef.current = depositFlowActive;
  }, [cancelQuoteDebounce, depositFlowActive, setRefreshId]);

  const rawQuoteLoading = quoteLoading || pending;
  quoteFetchingRef.current = rawQuoteLoading;
  const allQuotesLoaded = !rawQuoteLoading;
  const quoteListForDisplay = useMemo(() => {
    if (allQuotesLoaded || !payToken || !receiveToken) {
      return quoteList;
    }

    return quoteList.filter((quote) => {
      if (quote.loading) {
        return false;
      }

      if (!quote.data) {
        return true;
      }

      return !isQuoteReceiveValueTooLowForEarlyDisplay({
        fromToken: payToken,
        toToken: receiveToken,
        fromAmount: inputAmount,
        toAmount: getDexQuoteReceiveAmount(quote, receiveToken),
      });
    });
  }, [allQuotesLoaded, inputAmount, payToken, quoteList, receiveToken]);
  const selectableQuoteListForDisplay = useMemo(
    () => quoteListForDisplay.filter(isDexQuoteSelectable),
    [quoteListForDisplay]
  );
  const displayQuoteLoading =
    rawQuoteLoading && selectableQuoteListForDisplay.length === 0;

  useEffect(() => {
    if (selectableQuoteListForDisplay.length) {
      setShowMoreVisible(true);
    }
  }, [selectableQuoteListForDisplay.length]);

  useEffect(() => {
    if (quoteRefreshLockedRef.current || !canRunQuoteRequest || !receiveToken) {
      return;
    }

    if (!selectableQuoteListForDisplay.length) {
      if (allQuotesLoaded) {
        setBestQuoteDex('');
        setActiveProvider(undefined);
      }
      return;
    }

    const sortedList = [...selectableQuoteListForDisplay].sort((a, b) =>
      getDexQuoteScore({
        quote: b,
        receiveToken,
        inSufficient,
      })
        .minus(
          getDexQuoteScore({
            quote: a,
            receiveToken,
            inSufficient,
          })
        )
        .toNumber()
    );
    const bestQuote = sortedList[0];
    const { preExecResult } = bestQuote;

    if (!bestQuote.data || !preExecResult) {
      return;
    }

    const buildActiveProvider = (
      quote: TDexQuoteData,
      manualClick?: boolean
    ): QuoteProvider | undefined => {
      const quotePreExecResult = quote.preExecResult;

      if (!quote.data || !quotePreExecResult) {
        return undefined;
      }

      return {
        ...(manualClick ? { manualClick } : {}),
        name: quote.name,
        quote: quote.data,
        preExecResult: quotePreExecResult,
        gasPrice: quotePreExecResult.gasPrice,
        shouldApproveToken: !!quotePreExecResult.shouldApproveToken,
        shouldTwoStepApprove: !!quotePreExecResult.shouldTwoStepApprove,
        error: false,
        halfBetterRate: '',
        quoteWarning: undefined,
        actualReceiveAmount: getDexQuoteReceiveAmount(quote, receiveToken),
        gasUsd: quotePreExecResult.gasUsd,
      };
    };
    const bestActiveProvider = buildActiveProvider(bestQuote);

    if (!bestActiveProvider) {
      return;
    }

    setBestQuoteDex(bestQuote.name);

    setActiveProvider((preItem) => {
      const refreshedManualQuote = preItem?.manualClick
        ? selectableQuoteListForDisplay.find(
            (quote) => quote.name === preItem.name
          )
        : undefined;
      const manualActiveProvider = refreshedManualQuote
        ? buildActiveProvider(refreshedManualQuote, true)
        : undefined;

      return manualActiveProvider || bestActiveProvider;
    });
  }, [
    allQuotesLoaded,
    canRunQuoteRequest,
    selectableQuoteListForDisplay,
    receiveToken?.id,
    receiveToken?.chain,
    receiveToken,
    inSufficient,
  ]);

  if (quotesError) {
    console.error('quotesError', quotesError);
  }

  const validateSlippage = useCallback(
    async (slippage: string) => {
      if (chain && Number(slippage) && payToken?.id && receiveToken?.id) {
        return validSlippage({
          chain,
          slippage,
          payTokenId: payToken.id,
          receiveTokenId: receiveToken.id,
        });
      }
    },
    [chain, payToken?.id, receiveToken?.id, validSlippage]
  );

  const {
    data: slippageValidData,
    error: slippageValidError,
    loading: slippageValidLoading,
  } = useRequest(() => validateSlippage(slippageObj.slippage), {
    refreshDeps: [slippageObj.slippage, validateSlippage, refreshId],
  });
  // No tip for the previous slippage after a failed check.
  const slippageValidInfo = slippageValidError ? undefined : slippageValidData;
  const openQuote = useSetQuoteVisible();

  const openQuotesList = useCallback(() => {
    openQuote(true);
  }, [openQuote]);

  useEffect(() => {
    setQuoteRefreshCountdown(null);
    if (expiredTimer.current) {
      clearTimeout(expiredTimer.current);
      expiredTimer.current = undefined;
    }
  }, [payToken?.id, receiveToken?.id, chain, inputAmount]);

  useEffect(() => {
    setQuoteRefreshCountdown(null);
    if (expiredTimer.current) {
      clearTimeout(expiredTimer.current);
      expiredTimer.current = undefined;
    }
  }, [inSufficientCanGetQuote]);

  useEffect(() => {
    let active = true;
    if (searchObj.chain) {
      const target = findChain({
        serverId: searchObj.chain,
      });
      if (target) {
        handleChain(target?.enum);

        if (searchObj.payTokenId) {
          wallet.openapi
            .getToken(userAddress, target.serverId, searchObj.payTokenId)
            .then(
              (token) => {
                if (active) {
                  if (token) {
                    setPayToken(token);
                  } else {
                    switchChain(target.enum);
                  }
                }
              },
              () => {
                if (active) {
                  switchChain(target.enum);
                }
              }
            );
        } else {
          setPayToken(undefined);
        }

        if (searchObj?.inputAmount && !searchObj?.isMax) {
          handleAmountChange(searchObj?.inputAmount);
        }

        if (searchObj?.receiveTokenId) {
          setReceiveToken({
            ...getChainDefaultToken(target.enum),
            id: searchObj.receiveTokenId,
            logo_url: '',
            symbol: '',
            optimized_symbol: '',
          });
          wallet.openapi
            .getToken(userAddress, target.serverId, searchObj.receiveTokenId)
            .then((token) => {
              if (active) {
                setReceiveToken(token);
              }
            });
        } else {
          setReceiveToken(undefined);
        }
      }
    }
    return () => {
      active = false;
    };
  }, [
    searchObj?.chain,
    searchObj?.payTokenId,
    searchObj?.inputAmount,
    searchObj?.receiveTokenId,
    searchObj?.isMax,
  ]);

  useEffect(() => {
    const targetSearchChain = searchObj?.chain
      ? findChain({ serverId: searchObj.chain })
      : undefined;
    if (
      !chainInitialized ||
      searchObj?.receiveTokenId ||
      (targetSearchChain && targetSearchChain.enum !== chain) ||
      receiveToken ||
      !payToken ||
      !userAddress
    ) {
      return;
    }

    const defaultToToken = getDefaultSwapToTokenItem(chain);
    const chainInfo = findChainByEnum(chain);
    if (
      !defaultToToken ||
      !chainInfo ||
      isSameAddress(payToken.id, defaultToToken.id)
    ) {
      return;
    }

    let active = true;

    setReceiveToken(defaultToToken);

    wallet.openapi
      .getToken(userAddress, chainInfo.serverId, defaultToToken.id)
      .then((token) => {
        if (active && token) {
          setReceiveToken(token);
        }
      })
      .catch((error) => {
        console.error('default swap to token error', error);
      });

    return () => {
      active = false;
    };
  }, [
    chain,
    chainInitialized,
    payToken,
    receiveToken,
    searchObj?.chain,
    searchObj?.receiveTokenId,
    setReceiveToken,
    userAddress,
    wallet.openapi,
  ]);

  const isSetMaxRef = useRef(false);
  useEffect(() => {
    if (isSetMaxRef.current) {
      return;
    }
    if (
      isGasMarketReady &&
      (!isTempoSwapChain || !isTempoGasTokenLoading) &&
      searchObj?.isMax &&
      payToken?.amount
    ) {
      onChangeSlider(100, true);
      isSetMaxRef.current = true;
    }
  }, [
    isGasMarketReady,
    isTempoSwapChain,
    isTempoGasTokenLoading,
    searchObj?.isMax,
    payToken,
  ]);

  const clearExpiredTimer = useCallback(() => {
    if (expiredTimer.current) {
      clearTimeout(expiredTimer.current);
      expiredTimer.current = undefined;
    }
  }, []);

  useEffect(() => {
    return () => {
      fetchIdRef.current += 1;
      clearExpiredTimer();
    };
  }, [clearExpiredTimer]);

  return {
    setQuoteRefreshLocked,
    resumeQuoteRefresh,
    bestQuoteDex,
    gasLevel,

    gasLimit,
    gasList,
    passGasPrice,

    chain,
    switchChain,

    payToken,
    setPayToken,
    receiveToken,
    setReceiveToken,
    exchangeToken,
    payTokenIsNativeToken,
    payTokenIsGasToken,

    handleAmountChange,
    setPayAmount,
    inputAmount,

    isWrapToken,
    wrapTokenSymbol,
    inSufficient,
    inSufficientCanGetQuote,

    feeRate,
    feeTier,

    //quote
    openQuotesList,
    quoteLoading: displayQuoteLoading,
    quoteRefreshCountdown,
    allQuotesLoaded,
    quoteRequestId,
    quoteList: quoteListForDisplay,
    currentProvider,
    setActiveProvider,

    slippageValidInfo,
    slippageValidLoading,
    validateSlippage,

    slider,
    swapUseSlider,
    onChangeSlider,

    lowCreditToken,
    lowCreditVisible,
    setLowCreditToken,
    setLowCreditVisible,
    showMoreVisible,

    ...slippageObj,

    autoSuggestSlippage,
    setAutoSuggestSlippage,
  };
};

function tokenAmountBn(token: TokenItem) {
  return new BigNumber(token?.raw_amount_hex_str || 0, 16).div(
    10 ** token.decimals
  );
}

export const useDetectLoss = ({
  receiveRawAmount: receiveAmount,
  payAmount,
  payToken,
  receiveToken,
}: {
  payAmount: string;
  receiveRawAmount: string | number;
  payToken?: TokenItem;
  receiveToken?: TokenItem;
}) => {
  return useMemo(() => {
    if (!payToken || !receiveToken) {
      return false;
    }
    const pay = new BigNumber(payAmount).times(payToken.price || 0);
    const receiveAll = new BigNumber(receiveAmount);
    const receive = receiveAll.times(receiveToken.price || 0);
    const cut = receive.minus(pay).div(pay).times(100);

    return cut.lte(-5);
  }, [payAmount, receiveAmount, payToken, receiveToken]);
};
