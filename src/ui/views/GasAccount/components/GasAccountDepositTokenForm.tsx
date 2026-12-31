import { Popup, TokenWithChain } from '@/ui/component';
import { PopupContainer } from '@/ui/hooks/usePopupContainer';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { useMiniSigner } from '@/ui/hooks/useSigner';
import { formatUsdValue } from '@/ui/utils/number';
import { getTokenSymbol, tokenAmountBn } from '@/ui/utils/token';
import { useWallet, isSameAddress } from '@/ui/utils';
import BigNumber from 'bignumber.js';
import { Button, DrawerProps, Skeleton, Tooltip, message } from 'antd';
import clsx from 'clsx';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useDebounceEffect, useRequest } from 'ahooks';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import {
  GasAccountAvailableToken,
  getTokenUsdValue,
  invalidateGasAccountDepositTokensCache,
  useGasAccountDepositAvailableTokens,
} from '../hooks/useDepositTokenAvailability';
import {
  useGasAccountHistoryRefresh,
  useGasAccountInfoV2,
  useGasAccountMethods,
  useGasAccountRefresh,
  useGasAccountSign,
} from '../hooks';
import { Account } from '@/background/service/preference';
import { supportedDirectSign } from '@/ui/hooks/useMiniApprovalDirectSign';
import { GasAccountDepositTokenPicker } from './GasAccountDepositTokenPicker';
import {
  buildOwnerAccountMap,
  getBridgeFromTokenAmount,
  getDepositAmountValidation,
  getDepositBalanceCopy,
  getDefaultDepositUsdValue,
  getDepositMaxUsdValue,
  getMinDepositUsdValue,
} from './GasAccountDepositTokenForm.utils';
import {
  buildGasAccountBridgeTxs,
  buildTopUpGasAccount,
  fetchGasAccountBridgeQuote,
  getGasAccountBridgeRawAmount,
  getGasAccountDirectDepositAddress,
  pollDepositStatus,
} from './depositUtils';
import { GasAccountBridgeQuote, Tx } from '@rabby-wallet/rabby-api/dist/types';
import { GasAccountTopUpWaitCallback } from './topUpContinuation';
import { RcIconArrowDownCC } from '@/ui/assets/desktop/common';
import { ReactComponent as RcIconCloseCC } from 'ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconInfo } from 'ui/assets/info-cc.svg';
import { findChainByServerID } from '@/utils/chain';
import { CHAINS_ENUM } from '@/types/chain';
import { MINI_SIGN_ERROR } from '@/ui/component/MiniSignV2/state/SignatureManager';
import { findAccountByPriority } from '@/utils/account';

interface GasAccountDepositTokenFormProps {
  visible?: boolean;
  onClose?(): void;
  onDeposit?(): Promise<void> | void;
  onWaitDepositResult?: GasAccountTopUpWaitCallback;
  minDepositPrice?: number;
  disableDirectDeposit?: boolean;
  maxAccountCount?: number;
  getContainer?: DrawerProps['getContainer'];
}

const PENDING_STATUS_MAX_ATTEMPTS = 100;
const GAS_ACCOUNT_DEPOSIT_POPUP_HEIGHT = 360;
const QUICK_DEPOSIT_PERCENT_PRESETS = [25, 50, 75];

type SubmittedDepositTxInfo = {
  trackingTxHash: string;
  nonceSourceTxHash: string;
  consumedNonceCount: number;
};

const buildSubmittedDepositTxInfo = (
  txHashes: Array<string | undefined | null>
): SubmittedDepositTxInfo | null => {
  const normalizedTxHashes = txHashes.filter((hash): hash is string => !!hash);

  if (!normalizedTxHashes.length) {
    return null;
  }

  return {
    trackingTxHash: normalizedTxHashes[normalizedTxHashes.length - 1],
    nonceSourceTxHash: normalizedTxHashes[0],
    consumedNonceCount: normalizedTxHashes.length,
  };
};

const formatQuickDepositUsdValue = (amount: BigNumber.Value) =>
  new BigNumber(amount)
    .decimalPlaces(4, BigNumber.ROUND_DOWN)
    .toFixed()
    .replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');

export const GasAccountDepositTokenForm: React.FC<
  GasAccountDepositTokenFormProps
> = ({
  visible,
  onClose,
  onDeposit,
  onWaitDepositResult,
  minDepositPrice,
  disableDirectDeposit,
  maxAccountCount,
  getContainer,
}) => {
  const { t } = useTranslation();
  const { allSortedAccountList, fetchAllAccounts } = useAccounts();

  useEffect(() => {
    if (!visible || allSortedAccountList.length) {
      return;
    }

    fetchAllAccounts();
  }, [allSortedAccountList.length, fetchAllAccounts, visible]);

  if (!allSortedAccountList.length) {
    return (
      <Popup
        open={visible}
        onCancel={onClose}
        size={GAS_ACCOUNT_DEPOSIT_POPUP_HEIGHT}
        isSupportDarkMode
        styles={{ body: { padding: 0, height: '100%' } }}
        destroyOnHidden
        closable={false}
        push={false}
        getContainer={getContainer}
      >
        <PopupContainer className="h-full">
          <div className="bg-r-neutral-bg2 h-full flex flex-col relative overflow-hidden rounded-t-[16px]">
            <div className="relative flex items-center justify-center h-[52px] shrink-0">
              <div className="text-[20px] font-medium text-r-neutral-title-1 text-center">
                {t('page.gasAccount.depositPopup.gasDepositTitle')}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="absolute right-20 top-1/2 -translate-y-1/2 flex items-center justify-center w-[20px] h-[20px]"
              >
                <RcIconCloseCC className="w-[20px] h-[20px] text-r-neutral-foot" />
              </button>
            </div>
            <div className="px-20 pb-8 flex-1 overflow-y-auto">
              <div className="bg-r-neutral-card1 rounded-[8px] px-20 py-20">
                <Skeleton active paragraph={{ rows: 4 }} title={false} />
              </div>
            </div>
          </div>
        </PopupContainer>
      </Popup>
    );
  }

  return (
    <GasAccountDepositTokenFormInner
      visible={visible}
      onClose={onClose}
      onDeposit={onDeposit}
      onWaitDepositResult={onWaitDepositResult}
      minDepositPrice={minDepositPrice}
      disableDirectDeposit={disableDirectDeposit}
      maxAccountCount={maxAccountCount}
      allSortedAccountList={allSortedAccountList as Account[]}
      getContainer={getContainer}
    />
  );
};

const GasAccountDepositTokenFormInner: React.FC<
  GasAccountDepositTokenFormProps & {
    allSortedAccountList: Account[];
  }
> = ({
  visible,
  onClose,
  onDeposit,
  onWaitDepositResult,
  minDepositPrice,
  disableDirectDeposit,
  maxAccountCount,
  allSortedAccountList,
  getContainer,
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const { sig, accountId } = useGasAccountSign();
  const { login } = useGasAccountMethods();
  const { refresh: refreshGasAccount } = useGasAccountRefresh();
  const { refreshHistory } = useGasAccountHistoryRefresh();
  const isInTxFlow = !!onWaitDepositResult;
  const {
    availableTokens: rawAvailableTokens,
    isCheckingAvailability,
    refreshAvailableTokens,
  } = useGasAccountDepositAvailableTokens({
    minDepositPrice,
    disableDirectDeposit,
    maxAccountCount,
  });

  const ownerAccountMap = useMemo(
    () =>
      buildOwnerAccountMap(
        rawAvailableTokens,
        allSortedAccountList as Account[],
        isInTxFlow ? (account) => supportedDirectSign(account.type) : undefined
      ),
    [allSortedAccountList, isInTxFlow, rawAvailableTokens]
  );

  const availableTokens = useMemo(
    () =>
      rawAvailableTokens.filter((token) => {
        const ownerAccount = ownerAccountMap.get(
          token.owner_addr.toLowerCase()
        );
        return (
          !!ownerAccount &&
          (!isInTxFlow || supportedDirectSign(ownerAccount.type))
        );
      }),
    [isInTxFlow, ownerAccountMap, rawAvailableTokens]
  );

  const eligibleAccountAddressSet = useMemo(
    () =>
      new Set(availableTokens.map((token) => token.owner_addr.toLowerCase())),
    [availableTokens]
  );
  const eligibleAccounts = useMemo(
    () =>
      allSortedAccountList.filter((account) =>
        eligibleAccountAddressSet.has(account.address.toLowerCase())
      ) as Account[],
    [allSortedAccountList, eligibleAccountAddressSet]
  );

  const [usdValue, setUsdValue] = useState(() =>
    getDefaultDepositUsdValue(minDepositPrice)
  );
  const [selectedTokenSnapshot, setSelectedToken] = useState<
    GasAccountAvailableToken | undefined
  >();
  const [tokenPickerVisible, setTokenPickerVisible] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [bridgeQuote, setBridgeQuote] = useState<GasAccountBridgeQuote | null>(
    null
  );
  const [quoteAmountValue, setQuoteAmountValue] = useState<number | null>(null);
  const [quoteRawAmount, setQuoteRawAmount] = useState<string | null>(null);
  const [bridgeQuoteError, setBridgeQuoteError] = useState('');
  const [loading, setLoading] = useState(false);
  const quoteReqIdRef = useRef(0);
  const wasVisibleRef = useRef(false);
  const pollCancelRef = useRef<(() => void) | null>(null);
  const resetBridgeQuoteState = useCallback(() => {
    setBridgeQuote(null);
    setQuoteAmountValue(null);
    setQuoteRawAmount(null);
    setBridgeQuoteError('');
    setQuoteLoading(false);
  }, []);

  const { data: selectedTokenData, error: selectedTokenError } = useRequest(
    async () => {
      const ownerAddr = selectedTokenSnapshot?.owner_addr;
      const chain = selectedTokenSnapshot?.chain;
      const tokenId = selectedTokenSnapshot?.id;

      if (!ownerAddr || !chain || !tokenId) {
        return null;
      }

      const token = await wallet.openapi.getToken(ownerAddr, chain, tokenId);

      return {
        ...token,
        owner_addr: ownerAddr,
      };
    },
    {
      refreshDeps: [
        selectedTokenSnapshot?.owner_addr,
        selectedTokenSnapshot?.chain,
        selectedTokenSnapshot?.id,
        wallet,
      ],
    }
  );
  // A failed refetch falls back to the snapshot, not to older token data.
  const selectedTokenInfo = selectedTokenError ? undefined : selectedTokenData;

  const selectedToken = useMemo<GasAccountAvailableToken | undefined>(() => {
    const snapshot = selectedTokenSnapshot;

    if (!snapshot || !selectedTokenInfo) {
      return snapshot;
    }

    const isSameSelectedToken =
      isSameAddress(snapshot.owner_addr, selectedTokenInfo.owner_addr) &&
      snapshot.chain === selectedTokenInfo.chain &&
      isSameAddress(snapshot.id, selectedTokenInfo.id);

    if (!isSameSelectedToken) {
      return snapshot;
    }

    return {
      ...snapshot,
      ...selectedTokenInfo,
      owner_addr: snapshot.owner_addr,
      gasAccountDepositType: snapshot.gasAccountDepositType,
    };
  }, [selectedTokenInfo, selectedTokenSnapshot]);

  useEffect(() => {
    return () => {
      pollCancelRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (visible) {
      refreshAvailableTokens();
    }
  }, [refreshAvailableTokens, visible]);

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setUsdValue(getDefaultDepositUsdValue(minDepositPrice));
    }

    wasVisibleRef.current = !!visible;

    if (!visible) {
      setTokenPickerVisible(false);
      resetBridgeQuoteState();
      setLoading(false);
    }
  }, [minDepositPrice, resetBridgeQuoteState, visible]);

  useEffect(() => {
    if (!visible || selectedToken) {
      return;
    }

    if (!availableTokens.length) {
      setSelectedToken(undefined);
      return;
    }

    setSelectedToken(
      (current) =>
        current ||
        availableTokens.find((item) => item.chain !== 'eth') ||
        availableTokens[0]
    );
  }, [selectedToken, availableTokens, visible]);

  useEffect(() => {
    if (!visible) {
      //wait close animation
      setTimeout(() => {
        setSelectedToken(undefined);
      }, 200);
    }
  }, [visible]);

  const selectedOwnerAccount = useMemo(() => {
    if (!selectedToken) {
      return undefined;
    }

    const matchedAccounts = allSortedAccountList.filter((account) =>
      isSameAddress(account.address, selectedToken.owner_addr)
    );
    const eligibleMatchedAccounts = isInTxFlow
      ? matchedAccounts.filter((account) => supportedDirectSign(account.type))
      : matchedAccounts;

    return findAccountByPriority(eligibleMatchedAccounts as Account[]);
  }, [allSortedAccountList, isInTxFlow, selectedToken]);
  const selectedOwnerAddress = selectedOwnerAccount?.address;
  const selectedBridgeQuoteTokenKey = selectedToken
    ? [
        selectedToken.owner_addr.toLowerCase(),
        selectedToken.chain,
        selectedToken.id.toLowerCase(),
        selectedToken.decimals,
        selectedToken.price,
      ].join(':')
    : '';
  const realGasAccountAddress = accountId || selectedOwnerAccount?.address;
  const { value: currentGasAccountInfo } = useGasAccountInfoV2({
    address: minDepositPrice ? realGasAccountAddress : undefined,
  });

  const signerAccount = (selectedOwnerAccount ||
    eligibleAccounts[0] ||
    allSortedAccountList[0]) as Account | undefined;
  const {
    openUI,
    openDirect,
    resetGasStore,
    close: closeSign,
  } = useMiniSigner({
    account: signerAccount as Account,
  });
  const { data: gasMarketData, error: gasMarketError } = useRequest(
    async () => {
      if (!selectedToken?.chain) {
        return null;
      }

      return {
        chainId: selectedToken.chain,
        gasList: await wallet.gasMarketV2({
          chainId: selectedToken.chain,
        }),
      };
    },
    { refreshDeps: [selectedToken?.chain, wallet] }
  );
  const gasMarketResult = gasMarketError ? undefined : gasMarketData;

  const amountValue = Number(usdValue || 0);
  const canUseMiniSign = selectedOwnerAccount?.type
    ? supportedDirectSign(selectedOwnerAccount.type)
    : false;

  const minDepositUsd = getMinDepositUsdValue(minDepositPrice);
  const chainInfo = useMemo(
    () =>
      selectedToken?.chain
        ? findChainByServerID(selectedToken.chain) || null
        : null,
    [selectedToken?.chain]
  );
  const tokenIsNativeToken = useMemo(() => {
    if (!selectedToken) {
      return false;
    }

    return isSameAddress(selectedToken.id, chainInfo?.nativeTokenAddress || '');
  }, [chainInfo?.nativeTokenAddress, selectedToken]);
  const nativeTokenDecimals = useMemo(
    () => chainInfo?.nativeTokenDecimals || 1e18,
    [chainInfo?.nativeTokenDecimals]
  );
  const maxReserveGasLimit = useMemo(
    () => (chainInfo?.enum === CHAINS_ENUM.ETH ? 1000000 : 2000000),
    [chainInfo?.enum]
  );
  const isBridgeDeposit = selectedToken?.gasAccountDepositType === 'bridge';
  const directTokenBalance = Number(selectedToken?.amount || 0);
  const tokenBalanceUsd = getTokenUsdValue(selectedToken);
  const bridgeFromTokenAmount = getBridgeFromTokenAmount({
    amountValue,
    tokenPrice: selectedToken?.price,
  });
  const depositMaxUsdValue = getDepositMaxUsdValue({
    isBridgeDeposit: !!isBridgeDeposit,
    directTokenBalance,
    tokenBalanceUsd,
  });
  const quickDepositBaseUsdValue = depositMaxUsdValue;
  const maxQuickDepositValue = useMemo(() => {
    if (!selectedToken) {
      return '';
    }

    const fallbackValue = formatQuickDepositUsdValue(quickDepositBaseUsdValue);

    if (!tokenIsNativeToken) {
      return fallbackValue;
    }

    if (
      gasMarketResult?.chainId !== selectedToken.chain ||
      !gasMarketResult.gasList?.length
    ) {
      return fallbackValue;
    }

    const normalPrice =
      gasMarketResult.gasList.find((item) => item.level === 'normal')?.price ||
      0;
    if (!normalPrice) {
      return fallbackValue;
    }

    const reservedNativeTokenAmount = new BigNumber(maxReserveGasLimit)
      .times(normalPrice)
      .div(10 ** nativeTokenDecimals);
    const retainedAmount = tokenAmountBn(selectedToken).minus(
      reservedNativeTokenAmount
    );

    if (retainedAmount.lte(0)) {
      return fallbackValue;
    }

    return formatQuickDepositUsdValue(
      selectedToken.gasAccountDepositType === 'direct'
        ? retainedAmount
        : retainedAmount.times(selectedToken.price || 0)
    );
  }, [
    gasMarketResult,
    maxReserveGasLimit,
    nativeTokenDecimals,
    quickDepositBaseUsdValue,
    selectedToken,
    tokenIsNativeToken,
  ]);
  const quickDepositButtons = useMemo(() => {
    if (!selectedToken || quickDepositBaseUsdValue <= 0) {
      return [];
    }

    return [
      ...QUICK_DEPOSIT_PERCENT_PRESETS.map((pct) => ({
        key: `${pct}`,
        label: `${pct}%`,
        value: formatQuickDepositUsdValue(
          new BigNumber(quickDepositBaseUsdValue).times(pct).div(100)
        ),
      })),
      {
        key: 'max',
        label: 'Max',
        value: maxQuickDepositValue,
      },
    ];
  }, [maxQuickDepositValue, quickDepositBaseUsdValue, selectedToken]);
  const balanceText = formatUsdValue(depositMaxUsdValue);
  const balanceDisplayText = formatUsdValue(tokenBalanceUsd);
  const validationMessages = {
    unavailablePaymentWallet: t(
      'page.gasAccount.depositPopup.unavailablePaymentWallet',
      {
        defaultValue: 'Selected payment wallet is unavailable',
      }
    ),
    invalidAmount: t('page.gasAccount.depositPopup.invalidAmount'),
    zeroInvalidAmount: t('page.gasAccount.depositPopup.zeroInvalidAmount', {
      defaultValue: 'The amount cannot be zero',
    }),
    minAmountRequired: t('page.gasAccount.depositPopup.minAmountRequired', {
      value: minDepositUsd,
      defaultValue: 'Minimum deposit amount is ${{value}}',
    }),
    insufficientTokenBalance: t('page.gasTopUp.InsufficientBalanceTips'),
    fetchQuoteFailed: t('page.perps.depositAmountPopup.fetchQuoteFailed'),
    insufficientBalanceLabel: t(
      'page.gasAccount.depositPopup.insufficientBalanceLabel',
      {
        defaultValue: 'Insufficient Balance',
      }
    ),
  };

  const amountValidation = getDepositAmountValidation({
    hasSelectedToken: !!selectedToken,
    hasSelectedOwnerAccount: !!selectedOwnerAccount,
    usdValue,
    amountValue,
    isBridgeDeposit: !!isBridgeDeposit,
    directTokenBalance,
    tokenBalanceUsd,
    hasTokenPrice: !!selectedToken?.price,
    minDepositUsd,
    messages: validationMessages,
  });

  const shouldResetBridgeQuote =
    !visible ||
    !isBridgeDeposit ||
    !selectedToken ||
    !selectedOwnerAccount ||
    !amountValidation.isValid;
  const canFetchBridgeQuote = !loading && !shouldResetBridgeQuote;
  const isSubmittingDeposit = loading;

  useEffect(() => {
    if (shouldResetBridgeQuote) {
      quoteReqIdRef.current += 1;
      resetBridgeQuoteState();
    }
  }, [resetBridgeQuoteState, shouldResetBridgeQuote]);

  useDebounceEffect(
    () => {
      if (!canFetchBridgeQuote) {
        return;
      }

      const requestId = ++quoteReqIdRef.current;
      const rawAmount = getGasAccountBridgeRawAmount({
        token: selectedToken,
        usdValue: amountValue,
      });
      setQuoteLoading(true);
      setBridgeQuote(null);
      setQuoteAmountValue(null);
      setQuoteRawAmount(null);
      setBridgeQuoteError('');

      fetchGasAccountBridgeQuote({
        wallet,
        token: selectedToken,
        account: selectedOwnerAccount,
        usdValue: amountValue,
        fromTokenRawAmount: rawAmount,
      })
        .then((quote) => {
          if (quoteReqIdRef.current !== requestId) {
            return;
          }

          setBridgeQuote(quote);
          setQuoteAmountValue(amountValue);
          setQuoteRawAmount(rawAmount);
        })
        .catch((error) => {
          if (quoteReqIdRef.current !== requestId) {
            return;
          }
          console.error('fetchGasAccountBridgeQuote error', error);
          setBridgeQuote(null);
          setQuoteAmountValue(null);
          setQuoteRawAmount(null);
          setBridgeQuoteError(validationMessages.fetchQuoteFailed);
        })
        .finally(() => {
          if (quoteReqIdRef.current === requestId) {
            setQuoteLoading(false);
          }
        });
    },
    [
      amountValue,
      canFetchBridgeQuote,
      selectedBridgeQuoteTokenKey,
      selectedOwnerAddress,
      validationMessages.fetchQuoteFailed,
      wallet,
    ],
    { wait: 300 }
  );

  const handleInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (isSubmittingDeposit) {
        return;
      }

      let value = event.target.value;
      if (value.startsWith('$')) {
        value = value.slice(1);
      }
      if (/^\d*\.?\d*$/.test(value) || value === '') {
        setUsdValue(value);
      }
    },
    [isSubmittingDeposit]
  );
  const handleQuickAmountClick = useCallback(
    (value: string) => {
      if (isSubmittingDeposit) {
        return;
      }

      setUsdValue(value);
    },
    [isSubmittingDeposit]
  );
  const handleOpenTokenPicker = useCallback(() => {
    if (isSubmittingDeposit) {
      return;
    }

    setTokenPickerVisible(true);
  }, [isSubmittingDeposit]);

  const quoteError = useMemo(() => {
    if (shouldResetBridgeQuote || quoteLoading) {
      return '';
    }
    return bridgeQuoteError;
  }, [bridgeQuoteError, quoteLoading, shouldResetBridgeQuote]);

  const estReceiveUsdValue = useMemo(() => {
    if (!selectedToken) {
      return 0;
    }

    return selectedToken.gasAccountDepositType === 'direct'
      ? amountValue
      : Number(bridgeQuote?.to_token_amount || 0);
  }, [amountValue, bridgeQuote?.to_token_amount, selectedToken]);

  const estReceiveLabel = t('page.gasAccount.depositPopup.estReceiveLabel', {
    usd: formatUsdValue(estReceiveUsdValue),
    defaultValue: 'Est.Receive: {{usd}}',
  });
  const displayedEstReceiveLabel = useMemo(() => {
    if (!minDepositPrice) {
      return estReceiveLabel;
    }

    const estRemainingBalance = new BigNumber(estReceiveUsdValue)
      .plus(currentGasAccountInfo?.account?.balance || 0)
      .minus(minDepositPrice);

    return t('page.gasAccount.depositPayPopup.topUpPayTips', {
      topUpUsd: formatUsdValue(minDepositPrice),
      balance: formatUsdValue(
        estRemainingBalance.lt(0) ? 0 : estRemainingBalance.toFixed()
      ),
      defaultValue:
        'Gas required: {{topUpUsd}}, Gas remaining est: {{balance}}',
    });
  }, [
    currentGasAccountInfo?.account?.balance,
    estReceiveLabel,
    estReceiveUsdValue,
    minDepositPrice,
    t,
  ]);
  const estReceiveTip = t('page.gasAccount.depositPopup.estReceiveTip', {
    name: bridgeQuote?.bridge_id,
    defaultValue: 'Service processed via {{name}}, may have slippage',
  });

  const canSubmit = useMemo(() => {
    if (
      !selectedToken ||
      !selectedOwnerAccount ||
      !amountValidation.isValid ||
      loading
    ) {
      return false;
    }

    if (selectedToken.gasAccountDepositType !== 'bridge') {
      return true;
    }

    return (
      !quoteLoading &&
      quoteAmountValue === amountValue &&
      !!bridgeQuote?.tx &&
      !quoteError
    );
  }, [
    amountValidation.isValid,
    amountValue,
    bridgeQuote?.tx,
    loading,
    quoteAmountValue,
    quoteError,
    quoteLoading,
    selectedOwnerAccount,
    selectedToken,
  ]);

  const balanceCopy = getDepositBalanceCopy({
    hasSelectedToken: !!selectedToken,
    isBridgeDeposit: !!isBridgeDeposit,
    directTokenBalance,
    tokenBalanceUsd,
    amountValue,
    formattedBalance: selectedToken ? balanceDisplayText : balanceText,
    balanceLabel: t('page.gasAccount.depositPopup.balanceLabel'),
    insufficientBalanceLabel: t('page.gasAccount.depositPopup.balanceLabel'),
  });

  const ensureGasAccountLogin = useCallback(
    async (account: Account) => {
      if (!sig || !accountId) {
        const loginResult = await login(account, false, { getContainer });
        if (!loginResult) {
          return null;
        }
      }

      const nextSession = await wallet.getGasAccountSig();
      if (!nextSession?.sig || !nextSession?.accountId) {
        throw new Error('GasAccount login failed');
      }
      return nextSession;
    },
    [accountId, getContainer, login, sig, wallet]
  );

  const getRequiredGasAccountSession = useCallback(async (): Promise<{
    sig: string;
    accountId: string;
  }> => {
    const gasAccountSession = await wallet.getGasAccountSig();
    if (!gasAccountSession?.sig || !gasAccountSession?.accountId) {
      throw new Error('GasAccount login failed');
    }

    return {
      sig: gasAccountSession.sig,
      accountId: gasAccountSession.accountId,
    };
  }, [wallet]);

  const schedulePostDepositStateRefresh = useCallback(() => {
    const runRefresh = () => {
      refreshGasAccount();
      refreshHistory();
    };

    runRefresh();
  }, [refreshGasAccount, refreshHistory]);

  const afterTopUpGasAccount = useCallback(
    async ({
      chainServerId,
      amount,
      tx,
      account,
    }: {
      chainServerId: string;
      amount: number;
      tx?: string;
      account: Account;
    }) => {
      if (!tx) {
        throw new Error('GasAccount top up tx failed');
      }

      const usedNonce =
        (await wallet.getNonceByChain(
          account.address,
          findChainByServerID(chainServerId)!.id
        )) || 0;

      if (!usedNonce) {
        throw new Error('GasAccount top up nonce missing');
      }

      const gasAccountSession = await getRequiredGasAccountSession();

      await wallet.openapi.rechargeGasAccount({
        sig: gasAccountSession.sig,
        account_id: gasAccountSession.accountId,
        tx_id: tx,
        chain_id: chainServerId,
        amount,
        user_addr: account.address,
        nonce: usedNonce - 1,
      });
    },
    [getRequiredGasAccountSession, wallet]
  );

  const openMiniSignDeposit = useCallback(
    async (txs: Tx[]) => {
      resetGasStore();
      closeSign();

      const params = {
        txs,
        ga: {
          category: 'GasAccount',
          action: 'deposit',
        },
        checkGasFeeTooHigh: true,
        autoUseGasFree: true,
        getContainer,
      };

      try {
        const result = await openDirect(params);
        return result;
      } catch (error) {
        if (
          error === MINI_SIGN_ERROR.GAS_NOT_ENOUGH ||
          error === MINI_SIGN_ERROR.GAS_FEE_TOO_HIGH
        ) {
          closeSign();
          const result = await openUI(params);
          return result;
        }

        throw error;
      }
    },
    [closeSign, openDirect, openUI, resetGasStore, getContainer]
  );

  const afterBridgeTopUpGasAccount = useCallback(
    async ({
      chainServerId,
      tokenId,
      tokenAmount,
      usdValue,
      txId,
      account,
      scene,
    }: {
      chainServerId: string;
      tokenId: string;
      tokenAmount: number;
      usdValue: number;
      txId: string;
      account: Account;
      scene: 'in_tx_flow' | 'recharge';
    }) => {
      const gasAccountSession = await getRequiredGasAccountSession();

      await wallet.openapi.createGasAccountBridgeRecharge({
        sig: gasAccountSession.sig,
        gas_account_id: gasAccountSession.accountId,
        user_addr: account.address,
        from_chain_id: chainServerId,
        from_token_id: tokenId,
        from_token_amount: tokenAmount,
        from_usd_value: usdValue,
        tx_id: txId,
        scene,
      });
    },
    [getRequiredGasAccountSession, wallet]
  );

  const finishDepositSuccess = useCallback(
    async (accountAddress: string) => {
      invalidateGasAccountDepositTokensCache(accountAddress);
      schedulePostDepositStateRefresh();
      if (onDeposit) {
        await onDeposit();
      } else {
        message.success(t('page.gasAccount.depositPopup.depositSuccess'));
      }
      onClose?.();
    },
    [onClose, onDeposit, schedulePostDepositStateRefresh, t]
  );

  const submitDirectDeposit = useCallback(
    async ({
      token,
      account,
      usdValue,
    }: {
      token: GasAccountAvailableToken;
      account: Account;
      usdValue: number;
    }) => {
      const depositAddress = getGasAccountDirectDepositAddress(token.chain);
      if (!depositAddress) {
        throw new Error('Gas account deposit address missing');
      }

      const params = {
        to: depositAddress,
        chainServerId: token.chain,
        tokenId: token.id,
        amount: usdValue,
        rawAmount: new BigNumber(usdValue)
          .times(10 ** token.decimals)
          .decimalPlaces(0, BigNumber.ROUND_DOWN)
          .toFixed(),
        account,
      };

      if (!canUseMiniSign) {
        const tx = await buildTopUpGasAccount(params);
        const txHashes = await wallet.submitGasAccountDepositTxs({
          account,
          txs: [tx],
          amount: usdValue,
          chainServerId: token.chain,
          depositType: 'direct',
        });
        return buildSubmittedDepositTxInfo(txHashes);
      }

      const tx = await buildTopUpGasAccount(params);
      const txHash = (await openMiniSignDeposit([tx]))?.[0];
      if (!txHash) {
        return null;
      }

      await afterTopUpGasAccount({
        ...params,
        tx: txHash,
      });

      return buildSubmittedDepositTxInfo([txHash]);
    },
    [afterTopUpGasAccount, canUseMiniSign, openMiniSignDeposit, wallet]
  );

  const submitBridgeDeposit = useCallback(
    async ({
      token,
      account,
      quote,
      usdValue,
      fromTokenRawAmount,
      tokenAmount,
    }: {
      token: GasAccountAvailableToken;
      account: Account;
      quote: GasAccountBridgeQuote;
      usdValue: number;
      fromTokenRawAmount?: string;
      tokenAmount: number;
    }) => {
      const bridgeTxs = await buildGasAccountBridgeTxs({
        wallet,
        token,
        account,
        quote,
        usdValue,
        fromTokenRawAmount,
      });

      const markBridgeGasAccountTx = (
        submittedDeposit: SubmittedDepositTxInfo
      ) => {
        wallet.updateBridgeGasAccountTx({
          address: account.address,
          chainId: findChainByServerID(token.chain)?.id,
          hash: submittedDeposit.trackingTxHash,
        });
      };

      if (!canUseMiniSign) {
        const bridgeTxHashes = await wallet.submitGasAccountDepositTxs({
          account,
          txs: bridgeTxs,
          amount: usdValue,
          chainServerId: token.chain,
          depositType: 'bridge',
          tokenId: token.id,
          tokenAmount,
          scene: onWaitDepositResult ? 'in_tx_flow' : 'recharge',
        });

        const submittedDeposit = buildSubmittedDepositTxInfo(bridgeTxHashes);
        if (submittedDeposit) {
          markBridgeGasAccountTx(submittedDeposit);
        }

        return submittedDeposit;
      }

      const bridgeTxHashes = (await openMiniSignDeposit(bridgeTxs)) || [];
      const submittedDeposit = buildSubmittedDepositTxInfo(bridgeTxHashes);

      if (!submittedDeposit) {
        return null;
      }

      markBridgeGasAccountTx(submittedDeposit);

      await afterBridgeTopUpGasAccount({
        chainServerId: token.chain,
        tokenId: token.id,
        tokenAmount,
        usdValue,
        txId: submittedDeposit.trackingTxHash,
        account,
        scene: onWaitDepositResult ? 'in_tx_flow' : 'recharge',
      });

      return submittedDeposit;
    },
    [
      afterBridgeTopUpGasAccount,
      canUseMiniSign,
      onWaitDepositResult,
      openMiniSignDeposit,
      wallet,
    ]
  );

  const waitForDepositResult = useCallback(
    async ({
      submittedDeposit,
      chainServerId,
      account,
    }: {
      submittedDeposit: SubmittedDepositTxInfo;
      chainServerId: string;
      account: Account;
    }) => {
      if (!onWaitDepositResult) {
        return;
      }

      const { promise: pollPromise, cancel } = pollDepositStatus({
        wallet,
        params: {
          from_chain_id: chainServerId,
          tx_id: submittedDeposit.trackingTxHash,
        },
        maxAttempts: PENDING_STATUS_MAX_ATTEMPTS,
      });
      pollCancelRef.current = cancel;
      const success = await pollPromise;
      pollCancelRef.current = null;

      if (success === 'cancel') {
        onClose?.();
        return;
      }

      if (success) {
        message.success(t('page.gasAccount.depositPopup.depositSuccess'));
        try {
          await onWaitDepositResult({
            type: 'token',
            ownerAddress: account.address,
            chainServerId,
          });

          invalidateGasAccountDepositTokensCache(account.address);
          await onDeposit?.();
        } catch (error) {
          console.error(
            'GasAccountDepositTokenForm post-deposit resume error',
            error
          );
        } finally {
          schedulePostDepositStateRefresh();
        }
        onClose?.();
        return;
      }

      message.error(
        t('page.gasAccount.depositFailed', {
          defaultValue: 'Deposit failed',
        })
      );
      schedulePostDepositStateRefresh();
      onClose?.();
    },
    [
      onClose,
      onDeposit,
      onWaitDepositResult,
      schedulePostDepositStateRefresh,
      t,
      wallet,
    ]
  );

  const handleSubmit = useCallback(async () => {
    if (!selectedToken || !selectedOwnerAccount) {
      return;
    }

    if (!amountValidation.isValid) {
      return;
    }

    setTokenPickerVisible(false);
    setLoading(true);
    try {
      if (
        canUseMiniSign &&
        !(await ensureGasAccountLogin(selectedOwnerAccount))
      ) {
        return;
      }
      const submittedDeposit =
        selectedToken.gasAccountDepositType === 'direct'
          ? await submitDirectDeposit({
              token: selectedToken,
              account: selectedOwnerAccount,
              usdValue: amountValue,
            })
          : bridgeQuote?.tx && quoteAmountValue === amountValue
            ? await submitBridgeDeposit({
                token: selectedToken,
                account: selectedOwnerAccount,
                quote: bridgeQuote,
                usdValue: amountValue,
                fromTokenRawAmount: quoteRawAmount || undefined,
                tokenAmount: bridgeFromTokenAmount,
              })
            : null;

      if (!submittedDeposit) {
        return;
      }

      if (onWaitDepositResult) {
        await waitForDepositResult({
          submittedDeposit,
          chainServerId: selectedToken.chain,
          account: selectedOwnerAccount,
        });
        return;
      }

      await finishDepositSuccess(selectedOwnerAccount.address);
    } catch (error) {
      const errorText =
        error instanceof Error
          ? error.message.toLowerCase()
          : String(error).toLowerCase();
      if (errorText.includes('cancel')) {
        return;
      }

      closeSign();
      console.error('GasAccountDepositTokenForm handleSubmit error', error);
      message.error(
        t('page.gasAccount.depositPopup.depositFailed', {
          defaultValue: 'Deposit failed, please retry',
        })
      );
    } finally {
      setLoading(false);
    }
  }, [
    amountValidation.isValid,
    amountValue,
    bridgeFromTokenAmount,
    bridgeQuote,
    canUseMiniSign,
    ensureGasAccountLogin,
    finishDepositSuccess,
    onWaitDepositResult,
    quoteAmountValue,
    quoteRawAmount,
    selectedOwnerAccount,
    selectedToken,
    submitBridgeDeposit,
    submitDirectDeposit,
    t,
    waitForDepositResult,
    closeSign,
  ]);

  const amountTokenText = selectedToken
    ? selectedToken.gasAccountDepositType === 'direct'
      ? `${usdValue || '0'} ${getTokenSymbol(selectedToken)}`
      : `${
          usdValue
            ? new BigNumber(usdValue)
                .div(selectedToken.price || 1)
                .decimalPlaces(6, BigNumber.ROUND_DOWN)
                .toFixed()
            : '0'
        } ${getTokenSymbol(selectedToken)}`
    : '$0';
  const infoText = amountValidation.errorMessage || quoteError;
  const shouldShowReceiveMetrics =
    !!selectedToken && amountValidation.isValid && !infoText;
  const hasQuickAmountOptions = !!quickDepositButtons.length;

  return (
    <Popup
      open={visible}
      onCancel={onClose}
      size={GAS_ACCOUNT_DEPOSIT_POPUP_HEIGHT}
      isSupportDarkMode
      styles={{ body: { padding: 0, height: '100%' } }}
      destroyOnHidden
      closable={false}
      push={false}
      getContainer={getContainer}
    >
      <PopupContainer className="h-full">
        <div className="bg-r-neutral-bg2 h-full flex flex-col relative overflow-hidden rounded-t-[16px]">
          <div className="relative flex items-center justify-center h-[52px] shrink-0">
            <div className="text-[20px] font-medium text-r-neutral-title-1 text-center">
              {t('page.gasAccount.depositPopup.gasDepositTitle', {
                defaultValue: 'Gas Deposit',
              })}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="absolute right-20 top-1/2 -translate-y-1/2 flex items-center justify-center w-[20px] h-[20px]"
            >
              <RcIconCloseCC className="w-[20px] h-[20px] text-r-neutral-foot" />
            </button>
          </div>

          <div className="px-20 pb-8 flex-1 overflow-y-auto">
            <div className="flex items-center justify-between mb-10">
              <div className="text-13 leading-[16px] text-r-neutral-foot">
                {t('page.gasAccount.depositPopup.amount')}
              </div>
              <div
                className={clsx(
                  'text-13 leading-[16px]',
                  balanceCopy.isInsufficient
                    ? 'text-r-red-default'
                    : 'text-r-neutral-foot'
                )}
              >
                {balanceCopy.copy}
              </div>
            </div>

            <div className="flex items-center bg-r-neutral-card1 rounded-[8px] px-16 h-[100px]">
              <div className="flex items-center gap-8 w-full">
                <div className="flex-1 flex flex-col min-w-0">
                  <input
                    className={clsx(
                      'text-[28px] leading-[34px] font-medium bg-transparent border-none p-0 w-full outline-none focus:outline-none',
                      // amountValidation.errorMessage
                      //   ? 'text-r-red-default'
                      //   : 'text-r-neutral-title-1'
                      'text-r-neutral-title-1'
                    )}
                    autoFocus
                    placeholder="$0"
                    readOnly={isSubmittingDeposit}
                    value={usdValue ? `$${usdValue}` : ''}
                    onChange={handleInputChange}
                  />
                  <div
                    className={clsx(
                      'text-13 leading-[16px] mt-2 truncate',
                      // balanceCopy.isInsufficient
                      //   ? 'text-r-red-default'
                      //   : 'text-r-neutral-foot'
                      'text-r-neutral-foot'
                    )}
                  >
                    {amountTokenText}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmittingDeposit}
                  onClick={handleOpenTokenPicker}
                  className={clsx(
                    'flex items-center gap-6 px-12 h-[40px] justify-center rounded-[8px]',
                    'bg-r-neutral-card-2 border-none',
                    isSubmittingDeposit
                      ? 'cursor-not-allowed'
                      : 'cursor-pointer'
                  )}
                >
                  {selectedToken ? (
                    <>
                      <TokenWithChain
                        token={selectedToken}
                        hideConer
                        width="24px"
                        height="24px"
                      />
                      <span className="text-[18px] font-medium text-r-neutral-title-1 max-w-[92px] truncate">
                        {getTokenSymbol(selectedToken)}
                      </span>
                    </>
                  ) : (
                    <span className="text-13 font-medium text-r-neutral-title-1">
                      {t('page.gasAccount.depositPopup.selectToken')}
                    </span>
                  )}
                  <ThemeIcon
                    className="icon icon-arrow-right text-r-neutral-foot"
                    src={RcIconArrowDownCC}
                  />
                </button>
              </div>
            </div>

            {hasQuickAmountOptions ? (
              <div className="flex items-center gap-8 mt-8">
                {quickDepositButtons.map((button) => {
                  const isActive = new BigNumber(usdValue || 0).eq(
                    button.value
                  );

                  return (
                    <button
                      key={button.key}
                      type="button"
                      disabled={isSubmittingDeposit}
                      className={clsx(
                        'flex-1 h-[40px] flex items-center justify-center rounded-[8px] border border-solid text-13 font-medium',
                        isSubmittingDeposit
                          ? 'border-transparent text-r-neutral-title-1 bg-r-neutral-card1'
                          : 'border-transparent text-r-neutral-title-1 bg-r-neutral-card1 hover:border-rabby-blue-default hover:bg-r-blue-light1 hover:text-r-blue-default',
                        isSubmittingDeposit && 'cursor-not-allowed opacity-50'
                      )}
                      onClick={() => {
                        handleQuickAmountClick(button.value);
                      }}
                    >
                      {button.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div
              className={clsx(
                'min-h-[36px]',
                hasQuickAmountOptions ? 'mt-8' : 'mt-10'
              )}
            >
              {infoText ? (
                <div className="text-13 leading-[18px] text-r-red-default">
                  {infoText}
                </div>
              ) : selectedToken ? (
                shouldShowReceiveMetrics ? (
                  <div className="flex items-center gap-4 text-13 leading-[18px] text-r-neutral-foot">
                    {quoteLoading ? (
                      <Skeleton.Button
                        active
                        classNames={{
                          root: 'h-[18px] rounded-[4px]',
                          content: 'h-[18px] rounded-[4px]',
                        }}
                        style={{ width: 160 }}
                      />
                    ) : (
                      <span>{displayedEstReceiveLabel}</span>
                    )}
                    {selectedToken.gasAccountDepositType === 'bridge' &&
                    !quoteLoading ? (
                      <Tooltip
                        placement="top"
                        title={
                          <div className="max-w-[300px]">
                            <div>{estReceiveLabel}</div>
                            <div>{estReceiveTip}</div>
                          </div>
                        }
                      >
                        <span className="inline-flex items-center">
                          <RcIconInfo className="w-14 h-14 text-r-neutral-foot" />
                        </span>
                      </Tooltip>
                    ) : null}
                  </div>
                ) : null
              ) : null}
            </div>
          </div>

          <div className="h-[80px] shrink-0 border-t-[0.5px] border-solid border-rabby-neutral-line px-20 flex items-center">
            <Button
              loading={loading}
              onClick={handleSubmit}
              disabled={!canSubmit}
              size="large"
              type="primary"
              className="w-full h-[48px] rounded-[6px] text-[15px] font-medium"
            >
              {t('page.gasAccount.depositPopup.title')}
            </Button>
          </div>

          <GasAccountDepositTokenPicker
            getContainer={getContainer}
            visible={tokenPickerVisible}
            onCancel={() => setTokenPickerVisible(false)}
            onSelect={(token) => {
              setSelectedToken(token);
            }}
            availableTokens={availableTokens}
            isCheckingAvailability={isCheckingAvailability}
          />
        </div>
      </PopupContainer>
    </Popup>
  );
};
