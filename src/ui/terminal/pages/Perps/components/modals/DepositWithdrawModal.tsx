import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import BigNumber from 'bignumber.js';
import { capitalize } from 'lodash';
import { useTranslation } from 'react-i18next';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { CHAINS_ENUM } from '@/constant';
import {
  ARB_USDC_TOKEN_SERVER_CHAIN,
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
} from '@/constant/perps';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { findChainByServerID } from '@/utils/chain';
import { formatUsdValue, isSameAddress, useWallet } from '@/ui/utils';
import { getTokenSymbol, tokenAmountBn } from '@/ui/utils/token';
import {
  batchQueryTokens,
  queryTokensCache,
} from '@/ui/utils/portfolio/tokenUtils';
import { useBridgeStore } from '@/ui/state/bridge';
import { TokenWithChain } from '@/ui/component';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconHistory } from '@/ui/assets/swap/history-cc.svg';
import { ReactComponent as RcIconArrowRight } from '@/ui/assets/dashboard/settings/icon-right-arrow-cc.svg';
import { ReactComponent as RcIconInfo } from '@/ui/assets/perps/IconInfo.svg';
import { RcIconArrowDownCC } from '@/ui/assets/desktop/common';
import {
  ARB_USDC_TOKEN_ITEM,
  WITHDRAW_CHAIN_TOKENS,
  depositTokenKey,
  isDirectDepositToken,
  isHypeDepositToken,
  sortDepositTokenList,
} from '../../fundingConstants';
import { useTerminalPerpsStore as store } from '../../store';
import { getTerminalPerpsSDK } from '../../sdk';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { useTerminalPerpsAccount } from '../../hooks/useTerminalPerpsAccount';
import {
  PreparedPerpsDeposit,
  buildPerpsDepositTxs,
  useTerminalPerpsDepositWithdraw,
} from '../../hooks/useTerminalPerpsDepositWithdraw';
import { getErrorMessage } from '../../utils';
import { PerpsTooltip } from '../common';
import { terminalPerpsToast as toast } from '../PerpsToast';
import { ThousandsNativeInput } from '../ThousandsNativeInput';
import { ReadOnly, Spinner } from './controls';
import {
  ChainSelectSheet,
  DepositPendingBadge,
  HistorySheet,
  TokenSelectSheet,
} from './DepositWithdrawSheets';

type AmountMode =
  | { type: 'manual'; raw: string }
  | { type: 'percentage'; pct: number };

const PERCENTAGE_OPTIONS = [
  { label: '25%', value: 0.25 },
  { label: '50%', value: 0.5 },
  { label: '75%', value: 0.75 },
  { label: 'Max', value: 1 },
];

function resolveQuoteAsset(token: TokenItem | null): PerpsQuoteAsset {
  if (!token) return 'USDC';
  const sym = getTokenSymbol(token).toUpperCase() as PerpsQuoteAsset;
  if (sym === 'USDC' || sym === 'USDT' || sym === 'USDE' || sym === 'USDH') {
    return sym;
  }
  return 'USDC';
}

export function DepositWithdrawModal({
  action: type,
}: {
  action: 'deposit' | 'withdraw';
}) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const { closePerpsPopup } = usePerpsNav();
  const account = store((s) => s.currentAccount);
  const isLogin = store((s) => s.isLogin);
  const userAbstractionStatus = store((s) => s.userAbstractionStatus);
  const localLoadingHistory = store((s) => s.localLoadingHistory);
  const hypePrice = store((s) => Number(s.marketDataMap.HYPE?.markPx || 0));
  const supportedChains = useBridgeStore((s) => s.supportedChains);

  const {
    availableBalance,
    isUnifiedAccount,
    spotBalancesMap,
    getAvailableByAsset,
  } = useTerminalPerpsAccount();
  const {
    submitPreparedDeposit,
    withdraw,
    getHypeGasReserve,
  } = useTerminalPerpsDepositWithdraw();

  const [amountMode, setAmountMode] = useState<AmountMode>({
    type: 'manual',
    raw: '',
  });
  const [selectedToken, setSelectedToken] = useState<TokenItem | null>(
    type === 'withdraw' ? ARB_USDC_TOKEN_ITEM : null
  );
  const [manualTokenChosen, setManualTokenChosen] = useState(false);
  const [rawTokens, setRawTokens] = useState<TokenItem[]>([]);
  const [tokenListLoadedKey, setTokenListLoadedKey] = useState<string>('');
  const [tokenListError, setTokenListError] = useState(false);
  const [tokenListAttempt, setTokenListAttempt] = useState(0);
  const tokenListKey =
    type === 'deposit' && account?.address
      ? `${account.address}:${tokenListAttempt}`
      : '';
  const tokenListLoading =
    Boolean(tokenListKey) && tokenListLoadedKey !== tokenListKey;
  const supportedChainsRef = useRef(supportedChains);
  supportedChainsRef.current = supportedChains;
  const tokenList = useMemo(
    () => sortDepositTokenList(rawTokens, supportedChains),
    [rawTokens, supportedChains]
  );
  const [tokenSelectVisible, setTokenSelectVisible] = useState(false);
  const [selectChainId, setSelectChainId] = useState<string>(
    ARB_USDC_TOKEN_SERVER_CHAIN
  );
  const [chainSelectVisible, setChainSelectVisible] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(false);

  // Selected-token refreshed detail (A06)
  const [freshTokenInfo, setFreshTokenInfo] = useState<{
    address: string;
    token: TokenItem;
  } | null>(null);

  // Deposit prepared quote + txs (A04)
  const [
    preparedDeposit,
    setPreparedDeposit,
  ] = useState<PreparedPerpsDeposit | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [quoteErrorText, setQuoteErrorText] = useState('');
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Native gas market for Max reserve (A02-A03)
  const [gasList, setGasList] = useState<
    Array<{ level: string; price: number }>
  >([]);

  // Withdraw HyperEVM activation fee + bound HYPE gas reserve (A08-A11, A28)
  const [hypeTransferFee, setHypeTransferFee] = useState<string>('0');
  const [hypeFeeLoading, setHypeFeeLoading] = useState(false);
  const [hypeFeeError, setHypeFeeError] = useState('');
  const [hypeFeeAttempt, setHypeFeeAttempt] = useState(0);
  const [hypeGasFeeUsd, setHypeGasFeeUsd] = useState<number>(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const fetchTokenListIdRef = useRef(0);
  const quoteIdRef = useRef(0);
  const manualChosenRef = useRef(manualTokenChosen);
  manualChosenRef.current = manualTokenChosen;

  // Focus amount input when ready (A32)
  useEffect(() => {
    if (
      inputRef.current &&
      !tokenSelectVisible &&
      !chainSelectVisible &&
      !historyVisible &&
      selectedToken
    ) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [tokenSelectVisible, chainSelectVisible, historyVisible, selectedToken]);

  // Deposit token inventory: cache first, then fresh (A17-A18)
  useEffect(() => {
    if (!tokenListKey || !account?.address) return;
    const fetchId = ++fetchTokenListIdRef.current;
    const address = account.address;
    void useBridgeStore
      .getState()
      .fetchSupportedChains()
      .catch(() => undefined);

    const pickDefault = (list: TokenItem[]) => {
      if (manualChosenRef.current) return;
      const withBalance = list.find((item) => item.amount > 0);
      setSelectedToken(withBalance ?? ARB_USDC_TOKEN_ITEM);
    };

    (async () => {
      setTokenListError(false);
      try {
        const cached = await queryTokensCache(address, wallet).catch(() => []);
        if (fetchId !== fetchTokenListIdRef.current) return;
        const sortedCache = sortDepositTokenList(
          cached,
          supportedChainsRef.current
        );
        setRawTokens(cached);
        if (cached.length > 0) {
          setTokenListLoadedKey(tokenListKey);
          pickDefault(sortedCache);
        }
      } catch {
        /* ignore cache errors */
      }
      try {
        const fresh = await batchQueryTokens(
          address,
          wallet,
          undefined,
          false,
          false
        );
        if (fetchId !== fetchTokenListIdRef.current) return;
        const sortedFresh = sortDepositTokenList(
          fresh,
          supportedChainsRef.current
        );
        setRawTokens(fresh);
        setTokenListLoadedKey(tokenListKey);
        setSelectedToken((prev) => {
          if (manualChosenRef.current && prev) {
            return (
              sortedFresh.find(
                (item) => depositTokenKey(item) === depositTokenKey(prev)
              ) ?? prev
            );
          }
          return (
            sortedFresh.find((item) => item.amount > 0) ?? ARB_USDC_TOKEN_ITEM
          );
        });
      } catch {
        if (fetchId !== fetchTokenListIdRef.current) return;
        setTokenListLoadedKey(tokenListKey);
        setTokenListError(true);
      }
    })();
  }, [tokenListKey, account?.address, wallet]);

  // Selected-token fresh details via openapi.getToken (A06)
  useEffect(() => {
    if (
      type !== 'deposit' ||
      !account?.address ||
      !selectedToken ||
      typeof wallet.openapi?.getToken !== 'function'
    ) {
      setFreshTokenInfo(null);
      return;
    }
    let alive = true;
    const addr = account.address;
    const { chain, id } = selectedToken;
    void wallet.openapi
      .getToken(addr, chain, id)
      .then((info) => {
        if (
          alive &&
          info &&
          info.chain === chain &&
          isSameAddress(info.id, id)
        ) {
          setFreshTokenInfo({ address: addr, token: info });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [type, account?.address, selectedToken, wallet]);

  // Ensure tokenInfo matches the current account & selected token identity (A06)
  const tokenInfo = useMemo(() => {
    if (
      freshTokenInfo &&
      account?.address &&
      isSameAddress(freshTokenInfo.address, account.address) &&
      selectedToken &&
      freshTokenInfo.token.chain === selectedToken.chain &&
      isSameAddress(freshTokenInfo.token.id, selectedToken.id)
    ) {
      return freshTokenInfo.token;
    }
    return selectedToken || ARB_USDC_TOKEN_ITEM;
  }, [freshTokenInfo, account?.address, selectedToken]);

  const isHypeDeposit = isHypeDepositToken(selectedToken);
  const isDirectDeposit = isDirectDepositToken(selectedToken);
  const isHypeWithdraw =
    type === 'withdraw' && selectChainId !== ARB_USDC_TOKEN_SERVER_CHAIN;
  const withdrawTargetAsset = useMemo(
    () => (type === 'withdraw' ? resolveQuoteAsset(selectedToken) : 'USDC'),
    [type, selectedToken]
  );

  // Native gas list for deposit Max reserve (A02-A03)
  useEffect(() => {
    if (
      type !== 'deposit' ||
      !selectedToken?.chain ||
      typeof wallet.gasMarketV2 !== 'function'
    ) {
      setGasList([]);
      return;
    }
    let alive = true;
    void wallet
      .gasMarketV2({ chainId: selectedToken.chain })
      .then((res) => {
        if (alive && Array.isArray(res)) setGasList(res);
      })
      .catch(() => {
        if (alive) setGasList([]);
      });
    return () => {
      alive = false;
    };
  }, [type, selectedToken?.chain, wallet]);

  // HyperEVM withdraw activation fee + gas reserve (A08-A11, A28)
  useEffect(() => {
    if (type !== 'withdraw' || !isHypeWithdraw || !account?.address) {
      setHypeTransferFee('0');
      setHypeGasFeeUsd(0);
      setHypeFeeLoading(false);
      setHypeFeeError('');
      return;
    }
    let alive = true;
    setHypeFeeLoading(true);
    setHypeFeeError('');
    const bridge = HYPE_EVM_BRIDGE_ADDRESS_MAP[withdrawTargetAsset];
    Promise.all([
      getHypeGasReserve(hypePrice),
      getTerminalPerpsSDK().info.getPreTransferCheck(bridge, account.address),
    ])
      .then(([reserve, check]) => {
        if (!alive) return;
        const feeBN = new BigNumber(check?.fee ?? '0');
        if (check?.isSanctioned || !feeBN.isFinite() || feeBN.lt(0)) {
          setHypeFeeError('HyperEVM transfer unavailable');
          setHypeFeeLoading(false);
          return;
        }
        setHypeTransferFee(feeBN.toFixed());
        setHypeGasFeeUsd(reserve.toNumber());
        setHypeFeeLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setHypeFeeError(getErrorMessage(err));
        setHypeFeeLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    type,
    isHypeWithdraw,
    account?.address,
    withdrawTargetAsset,
    hypePrice,
    hypeFeeAttempt,
  ]);

  // Withdraw chain tokens sorted by balance (A12, A26)
  // Desktop parity: ONLY `isUnifiedAccount` exposes non-USDC spot balances here.
  const chainTokenItems = useMemo(() => {
    const list = WITHDRAW_CHAIN_TOKENS[selectChainId] || [];
    return list
      .map((token) => {
        const sym = resolveQuoteAsset(token);
        let balance = 0;
        if (isUnifiedAccount) {
          const spotKey = sym === 'USDT' ? 'USDT0' : sym;
          const b = spotBalancesMap[spotKey]?.available;
          balance = b ? Number(b) : 0;
        } else if (sym === 'USDC') {
          balance = availableBalance;
        }
        return { token, balance };
      })
      .sort((a, b) => b.balance - a.balance);
  }, [selectChainId, isUnifiedAccount, spotBalancesMap, availableBalance]);

  // Withdraw max balance deducts HyperEVM activation fee (A08)
  const withdrawMaxBalance = useMemo(() => {
    if (type !== 'withdraw') return availableBalance;
    const baseBalance = !isHypeWithdraw
      ? getAvailableByAsset('USDC')
      : selectedToken
      ? chainTokenItems.find(
          (i) => depositTokenKey(i.token) === depositTokenKey(selectedToken)
        )?.balance ?? 0
      : availableBalance;
    if (!isHypeWithdraw || !Number(hypeTransferFee)) return baseBalance;
    return Math.max(
      0,
      new BigNumber(baseBalance)
        .minus(hypeTransferFee)
        .decimalPlaces(6, BigNumber.ROUND_DOWN)
        .toNumber()
    );
  }, [
    type,
    isHypeWithdraw,
    availableBalance,
    hypeTransferFee,
    selectedToken,
    chainTokenItems,
    getAvailableByAsset,
  ]);

  // Deposit max USD value (A01)
  const depositMaxUsdValue = useMemo(() => {
    const rawAmount = tokenAmountBn(tokenInfo);
    const tokenAmount = rawAmount.gt(0)
      ? rawAmount
      : new BigNumber(tokenInfo?.amount || 0);
    return isDirectDeposit
      ? tokenAmount.toNumber()
      : tokenAmount.times(new BigNumber(tokenInfo?.price || 0)).toNumber();
  }, [tokenInfo, isDirectDeposit]);

  // Native gas reserve on Max (A02-A03)
  const chainInfo = useMemo(
    () =>
      findChainByServerID(
        selectedToken?.chain || ARB_USDC_TOKEN_SERVER_CHAIN
      ) || null,
    [selectedToken?.chain]
  );
  const tokenIsNativeToken = useMemo(() => {
    if (!selectedToken?.chain || !chainInfo?.nativeTokenAddress) return false;
    return isSameAddress(selectedToken.id, chainInfo.nativeTokenAddress);
  }, [selectedToken, chainInfo?.nativeTokenAddress]);

  const maxGasReserve = useMemo(() => {
    if (!tokenIsNativeToken || !gasList.length) return null;
    const normalPrice = gasList.find((e) => e.level === 'normal')?.price || 0;
    if (!(normalPrice > 0)) return null;
    const gasLimit =
      chainInfo?.enum === CHAINS_ENUM.ETH ? 1_000_000 : 2_000_000;
    const nativeDecimals = chainInfo?.nativeTokenDecimals || 18;
    const rawBalance = tokenInfo.raw_amount_hex_str
      ? new BigNumber(tokenInfo.raw_amount_hex_str, 16)
      : new BigNumber(tokenInfo.amount || 0).shiftedBy(nativeDecimals);
    const reserveWei = new BigNumber(gasLimit).times(normalPrice);
    if (rawBalance.lt(reserveWei)) return null;
    return {
      normalPrice,
      reserveTokenAmount: reserveWei.shiftedBy(-nativeDecimals),
    };
  }, [tokenIsNativeToken, gasList, chainInfo, tokenInfo]);

  const pinnedGasPrice =
    amountMode.type === 'percentage' && amountMode.pct === 1 && maxGasReserve
      ? maxGasReserve.normalPrice
      : undefined;

  // Derived USD / withdrawal amount tracking percentage intent (A05)
  const usdValue = useMemo(() => {
    if (amountMode.type === 'manual') return amountMode.raw;
    const pct = amountMode.pct;
    const toAmount = (bn: BigNumber) => {
      const v = bn.decimalPlaces(6, BigNumber.ROUND_DOWN);
      return v.gt(0) ? v.toFixed() : '';
    };
    if (type === 'withdraw') {
      return toAmount(new BigNumber(withdrawMaxBalance).times(pct));
    }
    if (pct === 1) {
      const rawAmount = tokenAmountBn(tokenInfo);
      const tokenAmt = rawAmount.gt(0)
        ? rawAmount
        : new BigNumber(tokenInfo?.amount || 0);
      if (maxGasReserve) {
        const net = tokenAmt.minus(maxGasReserve.reserveTokenAmount);
        return toAmount(net.times(tokenInfo?.price || 0));
      }
      if (isDirectDeposit) return toAmount(tokenAmt);
      return toAmount(tokenAmt.times(tokenInfo?.price || 0));
    }
    return toAmount(new BigNumber(depositMaxUsdValue).times(pct));
  }, [
    amountMode,
    type,
    withdrawMaxBalance,
    depositMaxUsdValue,
    isDirectDeposit,
    tokenInfo,
    maxGasReserve,
  ]);

  // Validation priority matches Desktop 1:1 (A23, A29)
  const amountValidation = useMemo(() => {
    if (!usdValue) return { isValid: false, error: null as string | null };
    const value = Number(usdValue) || 0;
    if (type === 'withdraw') {
      if (value > withdrawMaxBalance) {
        return {
          isValid: false,
          error: 'insufficient_balance',
          errorMessage: t('page.perps.insufficientBalance'),
        };
      }
      if (value < 2) {
        return {
          isValid: false,
          error: 'minimum_limit',
          errorMessage: t('page.perps.depositAmountPopup.minimumWithdrawSize'),
        };
      }
      if (isHypeWithdraw && value - hypeGasFeeUsd <= 0) {
        return {
          isValid: false,
          error: 'insufficient_after_gas',
          errorMessage: 'Amount does not cover gas reserve',
        };
      }
      return { isValid: true, error: null };
    }
    if (value < 5) {
      return {
        isValid: false,
        error: 'minimum_limit',
        errorMessage: t('page.perps.depositAmountPopup.minimumDepositSize'),
      };
    }
    if (value > depositMaxUsdValue) {
      return {
        isValid: false,
        error: 'insufficient_balance',
        errorMessage: t('page.perps.insufficientBalance'),
      };
    }
    return { isValid: true, error: null };
  }, [
    usdValue,
    type,
    withdrawMaxBalance,
    depositMaxUsdValue,
    isHypeWithdraw,
    hypeGasFeeUsd,
    t,
  ]);

  const isValidAmount = amountValidation.isValid;

  // Debounced deposit quote & tx preparation (300ms, A04, A22)
  useEffect(() => {
    const id = ++quoteIdRef.current;
    setQuoteFailed(false);
    setQuoteErrorText('');
    if (
      type !== 'deposit' ||
      !account ||
      !selectedToken ||
      !isValidAmount ||
      tokenListLoading
    ) {
      setPreparedDeposit(null);
      setQuoteLoading(false);
      return;
    }
    setQuoteLoading(true);
    const timer = setTimeout(() => {
      const usdNum = new BigNumber(usdValue);
      const tokenAmount = isDirectDeposit
        ? usdNum
            .decimalPlaces(tokenInfo.decimals, BigNumber.ROUND_DOWN)
            .toFixed()
        : tokenInfo.price > 0
        ? usdNum
            .div(tokenInfo.price)
            .decimalPlaces(tokenInfo.decimals, BigNumber.ROUND_DOWN)
            .toFixed()
        : '';
      if (!tokenAmount || new BigNumber(tokenAmount).lte(0)) {
        if (id === quoteIdRef.current) {
          setPreparedDeposit(null);
          setQuoteLoading(false);
          setQuoteFailed(true);
        }
        return;
      }
      void buildPerpsDepositTxs(wallet, account, tokenInfo, tokenAmount, {
        gasPrice: pinnedGasPrice,
      })
        .then((prepared) => {
          if (id !== quoteIdRef.current) return;
          if (!(Number(prepared.usdc) > 0)) {
            setPreparedDeposit(null);
            setQuoteFailed(true);
          } else {
            setPreparedDeposit(prepared);
            setQuoteFailed(false);
          }
          setQuoteLoading(false);
        })
        .catch((err) => {
          if (id !== quoteIdRef.current) return;
          setPreparedDeposit(null);
          setQuoteLoading(false);
          setQuoteFailed(true);
          setQuoteErrorText(getErrorMessage(err));
        });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [
    type,
    account,
    selectedToken,
    tokenInfo,
    isDirectDeposit,
    isValidAmount,
    usdValue,
    pinnedGasPrice,
    tokenListLoading,
    wallet,
    quoteAttempt,
  ]);

  const estTimeMinutes = useMemo(() => {
    if (isDirectDeposit) return 1;
    const dur = preparedDeposit?.duration;
    if (dur && dur < 60) return 1;
    return dur ? Math.ceil(dur / 60) : 2;
  }, [preparedDeposit?.duration, isDirectDeposit]);

  const quoteError =
    type === 'deposit' && isValidAmount && !quoteLoading && quoteFailed
      ? quoteErrorText || t('page.perps.depositAmountPopup.fetchQuoteFailed')
      : '';

  const estReceiveUsdValue = useMemo(() => {
    if (isDirectDeposit) return new BigNumber(usdValue || 0).toNumber();
    return Number(preparedDeposit?.usdc || 0);
  }, [isDirectDeposit, usdValue, preparedDeposit?.usdc]);

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current || submitting || !isLogin || !isValidAmount)
      return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (type === 'deposit') {
        if (!preparedDeposit) throw new Error('Refresh the deposit quote');
        await submitPreparedDeposit(preparedDeposit, tokenInfo);
        toast.success(t('page.terminal.perps.depositSubmitted'));
      } else {
        await withdraw(
          usdValue,
          isHypeWithdraw ? 'hyper' : 'arb',
          withdrawTargetAsset,
          isHypeWithdraw ? hypeGasFeeUsd : undefined
        );
        toast.success(t('page.terminal.perps.withdrawalSubmitted'));
      }
      setAmountMode({ type: 'manual', raw: '' });
      closePerpsPopup();
    } catch (err) {
      toast.error(err);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [
    submitting,
    isLogin,
    isValidAmount,
    type,
    preparedDeposit,
    submitPreparedDeposit,
    tokenInfo,
    withdraw,
    usdValue,
    isHypeWithdraw,
    withdrawTargetAsset,
    hypeGasFeeUsd,
    closePerpsPopup,
    t,
  ]);

  const pendingCount = localLoadingHistory.length;
  const submitDisabled =
    !isLogin ||
    !isValidAmount ||
    submitting ||
    (type === 'deposit' &&
      (quoteLoading || Boolean(quoteError) || !preparedDeposit)) ||
    (type === 'withdraw' &&
      (userAbstractionStatus !== 'ready' ||
        (isHypeWithdraw && (hypeFeeLoading || Boolean(hypeFeeError)))));

  return (
    <div className="relative flex h-[540px] max-h-[calc(100dvh-40px)] flex-col overflow-hidden bg-term-bg-1 font-term text-term-body-14 text-term-title-1">
      <div className="flex flex-1 flex-col overflow-y-auto px-20 pt-16 pb-20">
        {/* Header with History / Pending icon, Title, Close */}
        <div className="relative flex items-center justify-between pb-12">
          <button
            type="button"
            aria-label={t('page.perps.history')}
            onClick={() => setHistoryVisible(true)}
            className="-ml-4 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-title-1 hover:text-term-brand-default"
          >
            {pendingCount > 0 ? (
              <DepositPendingBadge pendingCount={pendingCount} />
            ) : (
              <RcIconHistory
                viewBox="0 0 20 20"
                className="shrink-0 h-20 w-20"
              />
            )}
          </button>
          <h3 className="pointer-events-none absolute left-1/2 m-0 -translate-x-1/2 text-term-title-20 font-medium text-term-title-1">
            {type === 'deposit'
              ? t('page.perps.deposit')
              : t('page.perps.withdraw')}
          </h3>
          <button
            type="button"
            aria-label={t('global.closeButton')}
            onClick={closePerpsPopup}
            className="-mr-4 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1"
          >
            <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
          </button>
        </div>

        {!isLogin && (
          <div className="mb-12">
            <ReadOnly />
          </div>
        )}

        {type === 'withdraw' ? (
          <>
            <div className="mb-8 text-term-body-14 font-medium text-term-title-1">
              {t('page.perps.depositAmountPopup.chain')}
            </div>
            <button
              type="button"
              aria-label="Select withdraw chain"
              onClick={() => setChainSelectVisible(true)}
              className="mb-20 flex h-[52px] w-full cursor-pointer items-center justify-between rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 hover:border-term-brand-default"
            >
              <span className="flex items-center gap-8">
                {(() => {
                  const chain = findChainByServerID(selectChainId);
                  return chain?.logo ? (
                    <img
                      src={chain.logo}
                      alt={chain.name}
                      className="h-24 w-24"
                    />
                  ) : null;
                })()}
                <span className="text-term-body-14 font-medium text-term-title-1">
                  {findChainByServerID(selectChainId)?.name || selectChainId}
                </span>
              </span>
              <RcIconArrowDownCC
                viewBox="0 0 16 16"
                className="shrink-0 h-16 w-16 text-term-text-foot"
              />
            </button>

            <div className="mb-6 flex items-center justify-between">
              <span className="text-term-body-14 font-medium text-term-title-1">
                {t('page.perps.depositAmountPopup.amount')}
              </span>
              <span className="flex items-center text-term-caption-2 text-term-text-foot tabular-nums">
                {t('page.perps.depositAmountPopup.balance')}:{' '}
                {formatUsdValue(withdrawMaxBalance, BigNumber.ROUND_DOWN)}
                {isHypeWithdraw && Number(hypeTransferFee) > 0 && (
                  <PerpsTooltip
                    title={t(
                      'page.perps.depositAmountPopup.hypeActivationFeeTip',
                      { fee: formatUsdValue(hypeTransferFee) }
                    )}
                  >
                    <span className="ml-4 inline-flex items-center align-middle">
                      <RcIconInfo
                        viewBox="0 0 13 12"
                        width={12}
                        height={12}
                        className="shrink-0 text-term-text-foot"
                      />
                    </span>
                  </PerpsTooltip>
                )}
              </span>
            </div>

            <div className="mb-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-16 py-20">
              <div className="flex items-center gap-12">
                <ThousandsNativeInput
                  ref={inputRef}
                  aria-label="Amount"
                  inputMode="decimal"
                  placeholder="0"
                  value={usdValue}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (/^\d*\.?\d*$/.test(value) || value === '') {
                      setAmountMode({ type: 'manual', raw: value });
                    }
                  }}
                  className={cn(
                    'min-w-0 flex-1 border-0 bg-transparent p-0 text-term-data-28 font-medium outline-none placeholder:text-term-text-info',
                    amountValidation.error
                      ? 'text-term-red-default'
                      : 'text-term-title-1'
                  )}
                />
                <button
                  type="button"
                  aria-label="Select withdraw token"
                  onClick={() => setTokenSelectVisible(true)}
                  className="flex h-32 shrink-0 cursor-pointer items-center justify-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small pr-8 pl-6 hover:border-term-brand-default"
                >
                  <TokenWithChain
                    token={selectedToken || ARB_USDC_TOKEN_ITEM}
                    hideChainIcon
                    hideConer
                    width="20px"
                    height="20px"
                  />
                  <span className="text-term-body-14 font-medium text-term-title-1">
                    {getTokenSymbol(selectedToken || ARB_USDC_TOKEN_ITEM)}
                  </span>
                  <RcIconArrowDownCC
                    viewBox="0 0 16 16"
                    className="shrink-0 h-14 w-14 text-term-text-foot"
                  />
                </button>
              </div>
            </div>

            <div className="mb-12 flex items-center justify-between gap-6">
              {PERCENTAGE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() =>
                    setAmountMode({ type: 'percentage', pct: option.value })
                  }
                  className="flex h-[36px] flex-1 cursor-pointer items-center justify-center rounded-term-element border border-solid border-transparent bg-term-card-bg-large text-term-caption-2 font-medium text-term-text-foot hover:border-term-brand-default hover:text-term-brand-default"
                >
                  {option.label}
                </button>
              ))}
            </div>

            {amountValidation.errorMessage && (
              <div
                role="alert"
                className="mb-8 text-term-caption-2 text-term-red-default"
              >
                {amountValidation.errorMessage}
              </div>
            )}

            {isHypeWithdraw && hypeFeeError && (
              <div
                role="alert"
                className="mb-8 flex items-center justify-between gap-8 text-term-caption-2 text-term-red-default"
              >
                <span>{hypeFeeError}</span>
                <button
                  type="button"
                  className="cursor-pointer border-0 bg-transparent p-0 text-term-brand-default"
                  onClick={() => setHypeFeeAttempt((n) => n + 1)}
                >
                  Retry
                </button>
              </div>
            )}

            {!amountValidation.errorMessage && (
              <div className="mt-16 flex flex-col gap-12 text-term-caption-2">
                <div className="flex items-center justify-between">
                  <PerpsTooltip
                    title={t(
                      isHypeWithdraw
                        ? 'page.perps.depositAmountPopup.feeTipTooltipHype'
                        : 'page.perps.depositAmountPopup.feeTipTooltip'
                    )}
                  >
                    <span className="underline decoration-dashed underline-offset-4 text-term-text-foot">
                      {t('page.perps.depositAmountPopup.hyperliquidFeeLabel')}
                    </span>
                  </PerpsTooltip>
                  <span className="tabular-nums text-term-text-body">
                    {isHypeWithdraw
                      ? hypeFeeLoading
                        ? '...'
                        : `$${new BigNumber(hypeGasFeeUsd)
                            .decimalPlaces(6)
                            .toFixed()}`
                      : '$1'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-term-text-foot">
                    {t('page.perps.depositAmountPopup.estTimeLabel')}
                  </span>
                  <span className="text-term-text-body">
                    {isHypeWithdraw ? '~2s' : '~5 min'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-term-text-foot">
                    {t('page.perps.depositAmountPopup.estReceiveLabel')}
                  </span>
                  <span className="tabular-nums text-term-text-body">
                    {usdValue && isValidAmount
                      ? formatUsdValue(
                          isHypeWithdraw
                            ? Math.max(0, Number(usdValue) - hypeGasFeeUsd)
                            : Math.max(0, Number(usdValue) - 1),
                          BigNumber.ROUND_DOWN
                        )
                      : '-'}
                  </span>
                </div>
                {userAbstractionStatus !== 'ready' && account && (
                  <span className="text-term-caption-1 text-term-text-foot">
                    Waiting for account mode
                  </span>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="mb-12 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-20 py-20">
              <div className="flex flex-col items-center justify-center">
                <ThousandsNativeInput
                  ref={inputRef}
                  aria-label="Amount"
                  inputMode="decimal"
                  placeholder="$0"
                  value={usdValue ? `$${usdValue}` : ''}
                  onChange={(e) => {
                    let value = e.target.value;
                    if (value.startsWith('$')) value = value.slice(1);
                    if (/^\d*\.?\d*$/.test(value) || value === '') {
                      setAmountMode({ type: 'manual', raw: value });
                    }
                  }}
                  className={cn(
                    'w-full border-0 bg-transparent p-0 text-center text-term-data-36 font-medium outline-none placeholder:text-term-text-info',
                    amountValidation.error
                      ? 'text-term-red-default'
                      : 'text-term-title-1'
                  )}
                />
                <div className="mt-8 text-term-caption-2 text-term-text-body tabular-nums">
                  {t('page.perps.balanceAvailable', {
                    balance: formatUsdValue(
                      depositMaxUsdValue,
                      BigNumber.ROUND_DOWN
                    ),
                  })}
                </div>
              </div>

              <div className="mt-16 flex items-center justify-center gap-8">
                {PERCENTAGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() =>
                      setAmountMode({ type: 'percentage', pct: option.value })
                    }
                    className="flex h-[36px] flex-1 cursor-pointer items-center justify-center rounded-term-element border border-solid border-transparent bg-term-card-bg-small text-term-caption-2 text-term-text-foot hover:border-term-brand-default hover:bg-term-brand-1 hover:text-term-brand-default"
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {(amountValidation.errorMessage || quoteError) && (
                <div
                  role="alert"
                  className="mt-12 flex items-center justify-center gap-8 text-center text-term-caption-2 text-term-red-default"
                >
                  <span>{amountValidation.errorMessage || quoteError}</span>
                  {quoteError && (
                    <button
                      type="button"
                      className="cursor-pointer border-0 bg-transparent p-0 text-term-brand-default"
                      onClick={() => setQuoteAttempt((n) => n + 1)}
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            {tokenListError && (
              <div
                role="alert"
                className="mb-12 flex items-center justify-between gap-8 text-term-caption-2 text-term-red-default"
              >
                <span>Could not refresh wallet balances.</span>
                <button
                  type="button"
                  className="cursor-pointer border-0 bg-transparent p-0 text-term-brand-default"
                  onClick={() => setTokenListAttempt((n) => n + 1)}
                >
                  Retry
                </button>
              </div>
            )}

            <button
              type="button"
              aria-label="Select deposit token"
              onClick={() => setTokenSelectVisible(true)}
              className="flex h-[48px] w-full cursor-pointer items-center justify-between rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 text-term-caption-2 hover:border-term-brand-default"
            >
              <span className="text-term-text-body">
                {t('page.perps.depositAmountPopup.payWith')}
              </span>
              <span className="flex items-center gap-6">
                <TokenWithChain
                  token={selectedToken || ARB_USDC_TOKEN_ITEM}
                  hideConer
                  width="20px"
                  height="20px"
                />
                <span className="font-medium text-term-title-1">
                  {getTokenSymbol(selectedToken || ARB_USDC_TOKEN_ITEM)}
                </span>
                {tokenListLoading ? (
                  <Spinner />
                ) : (
                  <RcIconArrowRight
                    viewBox="0 0 20 20"
                    className="shrink-0 h-14 w-14 text-term-title-1"
                  />
                )}
              </span>
            </button>

            {isValidAmount && (
              <div className="mt-20 flex flex-col gap-12 text-term-caption-2">
                <div className="flex items-center justify-between">
                  {isDirectDeposit || !preparedDeposit?.bridgeId ? (
                    <span className="text-term-text-foot">
                      {t('page.perps.depositAmountPopup.estReceiveLabel')}
                    </span>
                  ) : (
                    <PerpsTooltip
                      title={t(
                        'page.perps.depositAmountPopup.estReceiveTooltipNoTimeV2',
                        { name: capitalize(preparedDeposit.bridgeId) }
                      )}
                    >
                      <span className="underline decoration-dashed underline-offset-4 text-term-text-foot">
                        {t('page.perps.depositAmountPopup.estReceiveLabel')}
                      </span>
                    </PerpsTooltip>
                  )}
                  {quoteLoading ? (
                    <span className="inline-block h-16 w-[60px] animate-pulse rounded-[3px] bg-term-card-bg-small" />
                  ) : (
                    <span className="tabular-nums text-term-text-body">
                      {quoteError ? '-' : formatUsdValue(estReceiveUsdValue)}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-term-text-foot">
                    {t('page.perps.depositAmountPopup.estTimeLabel')}
                  </span>
                  {quoteLoading ? (
                    <span className="inline-block h-16 w-[60px] animate-pulse rounded-[3px] bg-term-card-bg-small" />
                  ) : (
                    <span className="text-term-text-body">
                      {quoteError ? '-' : `~${estTimeMinutes} min`}
                    </span>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Fixed Footer */}
      <div className="shrink-0 border-t border-solid border-term-line px-20 py-16">
        <button
          type="button"
          disabled={submitDisabled}
          onClick={() => void handleSubmit()}
          className={cn(
            'flex h-[44px] w-full cursor-pointer items-center justify-center gap-8 rounded-term-element border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90',
            'disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40'
          )}
        >
          {submitting && <Spinner />}
          {type === 'deposit'
            ? t('page.perps.deposit')
            : t('page.perps.withdraw')}
        </button>
      </div>

      {tokenSelectVisible && (
        <TokenSelectSheet
          mode={type}
          tokenList={tokenList}
          tokenListLoading={tokenListLoading}
          selectedToken={selectedToken}
          withdrawItems={chainTokenItems}
          onCancel={() => setTokenSelectVisible(false)}
          onSelect={(token) => {
            setSelectedToken(token);
            if (type === 'deposit') setManualTokenChosen(true);
            setTokenSelectVisible(false);
            setAmountMode({ type: 'manual', raw: '' });
          }}
        />
      )}

      {chainSelectVisible && (
        <ChainSelectSheet
          selected={selectChainId}
          onCancel={() => setChainSelectVisible(false)}
          onSelect={(serverChain) => {
            setSelectChainId(serverChain);
            setChainSelectVisible(false);
            const first = WITHDRAW_CHAIN_TOKENS[serverChain]?.[0];
            if (first) setSelectedToken(first);
            setAmountMode({ type: 'manual', raw: '' });
          }}
        />
      )}

      {historyVisible && (
        <HistorySheet
          onBack={() => setHistoryVisible(false)}
          onClose={() => {
            setHistoryVisible(false);
            closePerpsPopup();
          }}
        />
      )}
    </div>
  );
}
