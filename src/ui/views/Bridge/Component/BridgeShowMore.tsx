import { abstractTokenToTokenItem } from '@/ui/utils/token';
import {
  GasAccountCheckResult,
  TokenItem,
  Tx,
} from '@rabby-wallet/rabby-api/dist/types';
import { DrawerProps, Skeleton, Switch, Tooltip } from 'antd';
import clsx from 'clsx';
import React, {
  PropsWithChildren,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { QuoteReview, QuoteReviewProps } from './QuoteReview';
import { ReactComponent as RcInfoRowArrowRight } from '@/ui/assets/swap/info-row-arrow-right.svg';
import { BridgeSlippage, SlippageValidationResult } from './BridgeSlippage';
import { tokenPriceImpact } from '@/ui/utils/quote';
import {
  BRIDGE_DURATION_FAST_COLOR,
  formatBridgeDuration,
  getBridgeDurationColor,
} from '../utils/duration';
import imgBestQuoteSharpBg from '@/ui/assets/swap/best-quote-sharp-bg.svg';
import { RabbyFeeTag } from '../../Swap/Component/RabbyFeeTag';
import type { RabbyFeeTier } from '../../Swap/hooks/fee';
import { findChainByServerID } from '@/utils/chain';
import BigNumber from 'bignumber.js';
import { CHAINS_ENUM } from '@/types/chain';
import { formatUsdValue, intToHex, useWallet } from '@/ui/utils';
import _ from 'lodash';
import {
  shallowEqual,
  useSignatureStoreOf,
} from '@/ui/component/MiniSignV2/state';
import type { SignatureManager } from '@/ui/component/MiniSignV2/state/SignatureManager';
import {
  GasAccountTips,
  GasLessActivityToSign,
  GasLessNotEnough,
} from '../../Approval/components/FooterBar/GasLessComponents';
import {
  shouldAutoSwitchToGasAccountFromGasless,
  shouldShowGasLessNotEnough,
} from '../../Approval/components/FooterBar/gasAccountDecision';
import { useGasAccountSign } from '../../GasAccount/hooks';
import { GasAccountDepositPopup } from '../../GasAccount/components/GasAccountDepositPopup';
import {
  buildTopUpResumedTxs,
  GasAccountTopUpResult,
} from '../../GasAccount/components/topUpContinuation';
import { useGasAccountDepositFlowActive } from '../../GasAccount/hooks/runtime';
import { useMemoizedFn } from 'ahooks';
import { GasSelectorResponse } from '../../Approval/components/TxComponents/GasSelectorHeader';
import SignMainnetGasSelectorHeader from '../../Approval/components/TxComponents/GasSelector/SignMainnetGasSelectorHeader';
import type { ApprovalGasMethod } from '../../Approval/components/TxComponents/GasSelector/approvalGasDisplay';
import { normalizeTxParams } from '../../Approval/components/SignTx';
import { checkGasAndNonce, explainGas } from '@/utils/transaction';
import { KEYRING_TYPE } from '@/constant';
import { KEYRING_CLASS } from 'consts';
import { useRabbySelector } from '@/ui/store';
import {
  calcTempoMaxGasCostRawAmountIn18,
  isTempoBatchSupportedAccountType,
  isTempoChain,
  listTempoFeeTokenOptionsFromCache,
  loadTempoFeeTokenOptionsState,
  TxWithTempoExtras,
} from '@/utils/tempo';
import styles from './BridgeShowMore.module.css';
import { useShallow } from 'zustand/react/shallow';

export const BridgeShowMore = ({
  openQuotesList,
  sourceName,
  sourceLogo,
  duration,
  slippage,
  displaySlippage,
  onSlippageChange,
  fromToken,
  toToken,
  amount,
  toAmount,
  review,
  fallbackGas,
  isSlippageHigh,
  isSlippageLow,
  gasFeeLoading,
  autoSlippage,
  isCustomSlippage,
  setAutoSlippage,
  setIsCustomSlippage,
  type,
  isWrapToken,
  isBestQuote,
  showMEVGuardedSwitch,
  originPreferMEVGuarded,
  switchPreferMEV,
  recommendValue,
  openFeePopup,
  supportDirectSign = false,
  autoSuggestSlippage,
  signatureInstance,
  feeTier = 'default',
  getContainer,
  validateSlippage,
  renderSwapQuotes,
  onRefreshSwapQuotes,
  swapQuotesLoading,
}: {
  openQuotesList: () => void;
  sourceName: string;
  sourceLogo: string;
  duration?: number;
  slippage: string;
  displaySlippage: string;
  onSlippageChange: (n: string) => void;
  review: Omit<QuoteReviewProps, 'getContainer'>;
  fallbackGas?: string;
  isSlippageHigh: boolean;
  isSlippageLow: boolean;
  fromToken?: TokenItem;
  toToken?: TokenItem;
  amount?: string | number;
  toAmount?: string | number;
  gasFeeLoading?: boolean;
  autoSlippage: boolean;
  isCustomSlippage: boolean;
  setAutoSlippage: (boolean: boolean) => void;
  setIsCustomSlippage: (boolean: boolean) => void;
  type: 'swap' | 'bridge';
  /**
   * for swap props
   */
  isWrapToken?: boolean;
  isBestQuote: boolean;
  showMEVGuardedSwitch?: boolean;
  originPreferMEVGuarded?: boolean;
  switchPreferMEV?: (b: boolean) => void;
  recommendValue?: number;
  openFeePopup: () => void;
  autoSuggestSlippage?: string;
  supportDirectSign?: boolean;
  signatureInstance: SignatureManager;
  feeTier?: RabbyFeeTier;
  getContainer?: DrawerProps['getContainer'];
  validateSlippage?: (
    slippage: string
  ) => Promise<SlippageValidationResult | undefined>;
  renderSwapQuotes?: (onSelect: () => void) => React.ReactNode;
  onRefreshSwapQuotes?: () => void;
  swapQuotesLoading?: boolean;
}) => {
  const { t } = useTranslation();

  const { loading: quoteLoading, insufficient, ready } = review;
  const impact = ready
    ? tokenPriceImpact(fromToken, toToken, amount, toAmount)
    : undefined;
  const [gasWarning, setGasWarning] = useState<'blocked' | 'high'>();
  const showGas =
    review.active && supportDirectSign && !insufficient && !!fromToken;
  const blocked = showGas && gasWarning === 'blocked';
  const highGas = showGas && gasWarning === 'high';
  const slippageWarning = isSlippageLow
    ? t('page.swap.lowSlippage')
    : isSlippageHigh
      ? t('page.swap.highSlippage')
      : recommendValue && !isWrapToken
        ? t('page.swap.slippage-tolerance')
        : undefined;
  const warning = blocked
    ? t('page.swap.checkGas')
    : impact?.showLoss
      ? t('page.bridge.price-impact') + ' ' + impact.displayDiff
      : highGas
        ? t('page.swap.Gas-fee-too-high')
        : slippageWarning
          ? slippageWarning + ' ' + displaySlippage + '%'
          : undefined;

  const bestQuoteStyle = useMemo(() => {
    if (isBestQuote) {
      return {
        backgroundImage: `url(${imgBestQuoteSharpBg})`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: '38px',
      };
    }
    return undefined;
  }, [isBestQuote]);

  const durationText = useMemo(
    () => formatBridgeDuration(duration, t),
    [duration, t]
  );

  const durationColor = useMemo(
    () => getBridgeDurationColor(duration, BRIDGE_DURATION_FAST_COLOR.detail),
    [duration]
  );

  const sourceSelectorRender = useMemoizedFn(() => {
    return (
      <>
        {quoteLoading ? (
          <Skeleton.Input
            active
            classNames={{ root: 'rounded', content: 'rounded' }}
            style={{
              width: 52,
              height: 12,
            }}
          />
        ) : (
          <button
            type="button"
            className="flex min-w-0 items-center gap-4 cursor-pointer"
            disabled={!ready}
            onClick={openQuotesList}
          >
            <span
              className={clsx(
                'flex min-w-0 items-center gap-4',
                isBestQuote &&
                  'border-[0.5px] border-solid border-rabby-blue-default rounded-[4px] pr-[5px]'
              )}
              style={bestQuoteStyle}
            >
              {isBestQuote ? (
                <span className="text-r-neutral-title-2 text-12 font-medium italic py-1 pl-6 pr-8">
                  {t('page.swap.best')}
                </span>
              ) : null}
              {sourceLogo && (
                <img
                  className="h-12 w-12 shrink-0 rounded-full"
                  src={sourceLogo}
                  alt={sourceName}
                />
              )}
              <span
                className="truncate text-12 text-r-blue-default font-medium"
                title={sourceName}
              >
                {sourceName}
              </span>
              {!sourceLogo && !sourceName ? (
                <span className="text-12 text-r-neutral-foot">-</span>
              ) : null}
            </span>
            {type === 'bridge' && (
              <span
                className={clsx(
                  'text-12',
                  sourceLogo || sourceName
                    ? durationColor
                    : 'text-r-neutral-foot'
                )}
              >
                {sourceLogo || sourceName ? durationText : '-'}
              </span>
            )}
            {Boolean(sourceLogo || sourceName) && (
              <RcInfoRowArrowRight className="h-14 w-14 shrink-0 text-r-neutral-foot" />
            )}
          </button>
        )}
      </>
    );
  });

  const sourceContentRender = useMemoizedFn(() => {
    return (
      <ListItem
        name={
          type === 'bridge'
            ? t('page.bridge.showMore.source')
            : t('page.swap.source')
        }
        className="min-h-16"
      >
        {sourceSelectorRender()}
      </ListItem>
    );
  });

  return (
    <QuoteReview
      {...review}
      reviewKey={[
        review.reviewKey,
        highGas,
        slippageWarning,
        recommendValue,
        impact?.displayDiff,
      ].join('|')}
      getContainer={getContainer}
      warning={warning}
      blocked={blocked}
    >
      <div className="flex flex-col gap-12">
        {sourceContentRender()}
        <div>
          <ListItem name={t('page.bridge.price-impact')}>
            <span
              className={
                impact?.showLoss
                  ? 'font-medium text-r-orange-default'
                  : 'text-r-neutral-title-1'
              }
            >
              {impact?.displayDiff ?? '-'}
            </span>
          </ListItem>
          {impact?.showLoss && (
            <div className="mt-8 rounded-[4px] bg-r-orange-light px-8 py-6 text-12 text-r-orange-default">
              {t('page.bridge.loss-tips', {
                usd: formatUsdValue(impact.lossUsd),
              })}
            </div>
          )}
        </div>
        {showGas && fromToken ? (
          <DirectSignGasInfo
            supportDirectSign={supportDirectSign}
            loading={!!quoteLoading || !!gasFeeLoading}
            onGasWarningChange={setGasWarning}
            noQuote={!sourceLogo && !sourceName}
            type={type}
            chainServeId={fromToken?.chain}
            signatureInstance={signatureInstance}
            showTopMargin={false}
            useInfoCardStyle
            renderSwapQuotes={renderSwapQuotes}
            onRefreshSwapQuotes={onRefreshSwapQuotes}
            swapQuotesLoading={swapQuotesLoading}
          />
        ) : (
          <ListItem name={t('page.gasAccount.gasFee')}>
            <span className="text-r-neutral-title-1">
              {ready ? fallbackGas || '-' : '-'}
            </span>
          </ListItem>
        )}
        {highGas && (
          <span className="text-r-orange-default">
            {t('page.swap.Gas-fee-too-high')}
          </span>
        )}
        {blocked && (
          <span className="text-r-red-default">{t('page.swap.checkGas')}</span>
        )}

        <BridgeSlippage
          autoSuggestSlippage={autoSuggestSlippage}
          value={slippage}
          displaySlippage={displaySlippage}
          onChange={onSlippageChange}
          autoSlippage={autoSlippage}
          isCustomSlippage={isCustomSlippage}
          setAutoSlippage={setAutoSlippage}
          setIsCustomSlippage={setIsCustomSlippage}
          type={type}
          isWrapToken={isWrapToken}
          recommendValue={recommendValue}
          getContainer={getContainer}
          validateSlippage={validateSlippage}
        />
        {(isSlippageLow || isSlippageHigh) && (
          <span className="text-r-orange-default">
            {isSlippageLow
              ? t(
                  'page.swap.low-slippage-may-cause-failed-transactions-due-to-high-volatility'
                )
              : t(
                  'page.swap.transaction-might-be-frontrun-because-of-high-slippage-tolerance'
                )}
          </span>
        )}
        <ListItem name={t('page.swap.rabbyFee.title')}>
          <RabbyFeeTag
            type={type}
            feeTier={feeTier}
            onOpenCompare={openFeePopup}
          />
        </ListItem>

        {showMEVGuardedSwitch && type === 'swap' ? (
          <ListItem
            name={
              <Tooltip
                placement={'topLeft'}
                title={t('page.swap.preferMEVTip')}
              >
                <span>{t('page.swap.preferMEV')}</span>
              </Tooltip>
            }
          >
            <Tooltip
              placement={'topRight'}
              arrow={{ pointAtCenter: true }}
              align={{ offset: [24, -12] }}
              title={t('page.swap.preferMEVTip')}
            >
              <Switch
                className={styles.preferMEVGuardSwitch}
                classNames={{ indicator: styles.preferMEVGuardSwitchHandle }}
                checked={originPreferMEVGuarded}
                onChange={switchPreferMEV}
              />
            </Tooltip>
          </ListItem>
        ) : null}
      </div>
    </QuoteReview>
  );
};

const StableSignMainnetGasSelectorHeader = ({
  headerProps,
  dynamicProps,
  className,
}: {
  headerProps?: React.ComponentProps<typeof SignMainnetGasSelectorHeader>;
  dynamicProps?: Partial<
    React.ComponentProps<typeof SignMainnetGasSelectorHeader>
  >;
  className?: string;
}) => {
  const lastHeaderPropsRef = useRef(headerProps);
  if (headerProps) {
    lastHeaderPropsRef.current = headerProps;
  }

  const cachedHeaderProps = lastHeaderPropsRef.current;
  if (!cachedHeaderProps) {
    return null;
  }

  return (
    <div className={className}>
      <SignMainnetGasSelectorHeader {...cachedHeaderProps} {...dynamicProps} />
    </div>
  );
};

export const DirectSignGasInfo = ({
  supportDirectSign,
  loading,
  openShowMore,
  onGasWarningChange,
  noQuote,
  type = 'bridge',
  chainServeId,
  signatureInstance,
  showTopMargin = true,
  useInfoCardStyle = false,
  renderSwapQuotes,
  onRefreshSwapQuotes,
  swapQuotesLoading,
}: {
  supportDirectSign: boolean;
  loading: boolean;
  openShowMore?: (v: boolean) => void;
  onGasWarningChange?: (warning?: 'blocked' | 'high') => void;
  noQuote?: boolean;
  type?: 'send' | 'swap' | 'bridge';
  chainServeId: string;
  signatureInstance: SignatureManager;
  showTopMargin?: boolean;
  useInfoCardStyle?: boolean;
  renderSwapQuotes?: (onSelect: () => void) => React.ReactNode;
  onRefreshSwapQuotes?: () => void;
  swapQuotesLoading?: boolean;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const [swapGasQuoteVisible, setSwapGasQuoteVisible] = useState(false);
  const { cachedTokenList } = useRabbySelector(
    useShallow((s) => ({
      cachedTokenList: s.account.tokens.list,
    }))
  );
  const cachedTokenItems = useMemo(
    () => (cachedTokenList || []).map(abstractTokenToTokenItem),
    [cachedTokenList]
  );
  const [gasAccountDepositVisible, setGasAccountDepositVisible] =
    useState(false);
  const depositFlowActive = useGasAccountDepositFlowActive();

  const chain = useMemo(
    () => findChainByServerID(chainServeId),
    [chainServeId]
  );
  const chainId = chain?.id || 0;
  const chainEnum = chain?.enum;

  const { sig, accountId } = useGasAccountSign();

  const isGasAccountLogin = !!sig && !!accountId;

  const {
    getContainer,
    currentAccount,
    gaConfig,
    onRedirectToDeposit,
    txs,
    txsResult,
    gasList,
    selectedGas,
    gasless,
    gasAccount,
    gasMethod,
    fingerprint,
    noCustomRPC,
    support1559,
    nativeTokenBalance,
    gasToken: ctxGasToken,
    gasPriceMedian,
    checkErrors,
    useGaslessEnabled,
    isGasNotEnough,
    nativeTokenPrice,
  } = useSignatureStoreOf(
    signatureInstance,
    (state) => ({
      getContainer: state.config?.getContainer,
      currentAccount: state.config?.account,
      gaConfig: state.config?.ga,
      onRedirectToDeposit: state.config?.onRedirectToDeposit,
      txs: state.ctx?.txs || [],
      txsResult: state.ctx?.txsCalc || [],
      gasList: state.ctx?.gasList || [],
      selectedGas: state.ctx?.selectedGas,
      gasless: state.ctx?.gasless,
      gasAccount: state.ctx?.gasAccount,
      gasMethod: state.ctx?.gasMethod,
      fingerprint: state.ctx?.fingerprint,
      noCustomRPC: state.ctx?.noCustomRPC ?? true,
      support1559: !!state.ctx?.is1559,
      nativeTokenBalance: state.ctx?.nativeTokenBalance || '0',
      gasToken: state.ctx?.gasToken,
      gasPriceMedian: state.ctx?.gasPriceMedian || null,
      checkErrors: state.ctx?.checkErrors || [],
      useGaslessEnabled: !!state.ctx?.useGasless,
      isGasNotEnough: !!state.ctx?.isGasNotEnough,
      nativeTokenPrice: state.ctx?.nativeTokenPrice || 0,
    }),
    shallowEqual
  );
  const [manualGasMethod, setManualGasMethod] = useState<
    ApprovalGasMethod | undefined
  >(undefined);

  useEffect(() => {
    setManualGasMethod(undefined);
  }, [chainServeId, currentAccount?.address, currentAccount?.type]);

  const currentTx = txs[0];
  const isGasAccountTopUpFlow =
    gaConfig?.category === 'GasAccount' && gaConfig?.action === 'deposit';
  const { isSpeedUp, isCancel } = currentTx
    ? normalizeTxParams(currentTx)
    : { isSpeedUp: false, isCancel: false };
  const showGasContent =
    !!txsResult.length &&
    !!gasList.length &&
    !!selectedGas &&
    !loading &&
    !noQuote &&
    !!currentTx &&
    !!currentAccount &&
    !!chainId;

  const isReady = txsResult.length > 0;
  const canUseGasLess = !!gasless?.is_gasless;
  const gasToken = ctxGasToken || {
    tokenId: chain?.nativeTokenAddress || '',
    symbol: chain?.nativeTokenSymbol || '',
    decimals: chain?.nativeTokenDecimals || 18,
    logoUrl: chain?.nativeTokenLogo || '',
  };
  const [tempoGasTokenList, setTempoGasTokenList] = useState<TokenItem[]>([]);
  const [tempoGasTokenLoading, setTempoGasTokenLoading] = useState(false);
  const [tempoPreferredFeeTokenId, setTempoPreferredFeeTokenId] = useState('');
  const txFeeToken =
    ((txs?.[0] as TxWithTempoExtras<Tx> | undefined)?.feeToken as
      | string
      | undefined) || '';
  const maxGasCostRawAmount = useMemo(
    () =>
      txsResult.reduce(
        (sum, item) =>
          sum.plus(new BigNumber(item.gasCost.maxGasCostRawAmount || 0)),
        new BigNumber(0)
      ),
    [txsResult]
  );
  const maxGasCostRawAmountText = useMemo(
    () => maxGasCostRawAmount.toFixed(),
    [maxGasCostRawAmount]
  );
  const maxGasCostRawAmountIn18 = useMemo(
    () => calcTempoMaxGasCostRawAmountIn18(txs || []),
    [txs]
  );
  const maxGasCostRawAmountIn18Text = useMemo(
    () => maxGasCostRawAmountIn18.toFixed(),
    [maxGasCostRawAmountIn18]
  );
  const currentTempoTokenId =
    txFeeToken || tempoPreferredFeeTokenId || gasToken.tokenId || '';
  const effectiveGasMethod = manualGasMethod ?? gasMethod;
  const showTempoGasTokenSelector =
    !!chain &&
    isTempoChain(chain.serverId) &&
    effectiveGasMethod !== 'gasAccount' &&
    isTempoBatchSupportedAccountType(currentAccount?.type);
  const isHardware =
    currentAccount?.type === KEYRING_CLASS.HARDWARE.LEDGER ||
    currentAccount?.type === KEYRING_CLASS.HARDWARE.ONEKEY;
  const totalGasCost = txsResult.reduce(
    (sum, item) => {
      sum.gasCostAmount = sum.gasCostAmount.plus(
        item.gasCost?.gasCostAmount || 0
      );
      sum.gasCostUsd = sum.gasCostUsd.plus(item.gasCost?.gasCostUsd || 0);
      return sum;
    },
    {
      gasCostUsd: new BigNumber(0),
      gasCostAmount: new BigNumber(0),
      success: true,
    }
  );

  let gasLessConfig =
    canUseGasLess && gasless?.promotion
      ? gasless?.promotion?.config
      : undefined;
  if (
    gasLessConfig &&
    gasless?.promotion?.id === '0ca5aaa5f0c9217e6f45fe1d109c24fb'
  ) {
    gasLessConfig = { ...gasLessConfig, dark_color: '', theme_color: '' };
  }

  const canGotoUseGasAccount =
    // isSupportedAddr &&
    noCustomRPC &&
    !!gasAccount?.balance_is_enough &&
    !gasAccount.chain_not_support &&
    !!gasAccount.is_gas_account;
  const payGasByGasAccount = effectiveGasMethod === 'gasAccount';

  const showGasLess = isReady && (isGasNotEnough || !!gasLessConfig);

  const showGasLessToSign = showGasLess && !payGasByGasAccount && canUseGasLess;
  const showNativePendingHardwareGasAccountTip =
    showGasLess && !payGasByGasAccount && !canUseGasLess && isGasNotEnough;

  // gas 提交使用 gasless
  const useGasLess =
    (isGasNotEnough || !!gasLessConfig) && !!canUseGasLess && useGaslessEnabled;

  const canDepositUseGasAccount =
    // isSupportedAddr &&
    noCustomRPC &&
    !!gasAccount &&
    !gasAccount?.balance_is_enough &&
    !gasAccount.chain_not_support;

  const gasAccountCanPay =
    effectiveGasMethod === 'gasAccount' &&
    // isSupportedAddr &&
    noCustomRPC &&
    !!gasAccount?.balance_is_enough &&
    !gasAccount.chain_not_support &&
    !!gasAccount.is_gas_account &&
    !(gasAccount as any).err_msg;

  const disabledProcess = payGasByGasAccount
    ? !gasAccountCanPay
    : useGasLess
      ? false
      : !txsResult.length || !!checkErrors.some((e) => e.level === 'forbidden');

  // Gasless 切换
  const handleToggleGasless = (value) => {
    signatureInstance.toggleGasless(value);
  };

  const handleChangeGasMethod = useCallback(
    async (method: ApprovalGasMethod) => {
      setManualGasMethod(method);
      try {
        signatureInstance.setGasMethod(method, { manual: true });
      } catch (error) {
        console.error('Gas method change error:', error);
      }
    },
    [signatureInstance]
  );

  const handleAutoChangeGasMethod = useCallback(
    async (method: ApprovalGasMethod) => {
      try {
        signatureInstance.setGasMethod(method);
      } catch (error) {
        console.error('Gas method change error:', error);
      }
    },
    [signatureInstance]
  );

  const handleGasChange = useCallback(
    async (gas) => {
      try {
        await signatureInstance.updateGasLevel(gas, wallet);
      } catch (error) {
        console.error('Gas change error:', error);
      }
    },
    [signatureInstance, wallet]
  );
  const handleSelectTempoGasToken = useMemoizedFn(
    async (
      token: TokenItem,
      options?: Parameters<typeof signatureInstance.setTempoFeeToken>[1]
    ) => {
      setTempoPreferredFeeTokenId(
        options?.tempoPreferredFeeTokenId || token.id
      );
      signatureInstance.setTempoFeeToken(token, options);
      if (selectedGas) {
        await handleGasChange(selectedGas as any);
      }
    }
  );

  const handleChangeGasAccount = useMemoizedFn(async () => {
    await handleChangeGasMethod('gasAccount');
    if (selectedGas) {
      await handleGasChange(selectedGas as any);
    }
  });
  const handleOpenGasAccountDeposit = useMemoizedFn(() => {
    if (
      isGasAccountTopUpFlow ||
      gasAccountDepositVisible ||
      depositFlowActive
    ) {
      return;
    }

    setGasAccountDepositVisible(true);
  });

  const handleTopUpWaitResult = useMemoizedFn(
    async (result: GasAccountTopUpResult) => {
      if (!currentAccount || !txs.length || !chain?.serverId) {
        return;
      }

      const nextTxs = await buildTopUpResumedTxs({
        txs,
        originalAccountAddress: currentAccount.address,
        originalChainServerId: chain.serverId,
        topUpResult: result,
        wallet,
      });

      signatureInstance.replaceTxs(nextTxs);
      if (selectedGas) {
        await handleGasChange(selectedGas as any);
      }
      setManualGasMethod('gasAccount');
      signatureInstance.setGasMethod('gasAccount', { manual: true });
    }
  );

  useEffect(() => {
    if (!currentAccount?.address || !chain || !showTempoGasTokenSelector) {
      setTempoGasTokenList([]);
      setTempoGasTokenLoading(false);
      return;
    }

    let mounted = true;
    setTempoGasTokenLoading(true);
    const cachedOptions = listTempoFeeTokenOptionsFromCache({
      tokenList: cachedTokenItems,
      chainServerId: chain.serverId,
      maxGasCostRawAmount,
      maxGasCostRawAmountDecimals: gasToken.decimals || 18,
      maxGasCostRawAmountIn18,
    });
    if (cachedOptions.length) {
      setTempoGasTokenList(cachedOptions);
    }

    loadTempoFeeTokenOptionsState({
      wallet,
      userAddress: currentAccount.address,
      chainServerId: chain.serverId,
      tokenList: cachedTokenItems,
      txFeeToken,
      maxGasCostRawAmount,
      maxGasCostRawAmountDecimals: gasToken.decimals || 18,
      maxGasCostRawAmountIn18,
    })
      .then(({ options, preferredTokenId, selectedOption }) => {
        if (!mounted) return;

        setTempoPreferredFeeTokenId(preferredTokenId);
        setTempoGasTokenList(options);
        if (
          selectedOption &&
          currentTempoTokenId.toLowerCase() !== selectedOption.id.toLowerCase()
        ) {
          void handleSelectTempoGasToken(selectedOption, {
            applyFeeToken: false,
            tempoPreferredFeeTokenId: preferredTokenId,
          });
        }
      })
      .finally(() => {
        if (mounted) {
          setTempoGasTokenLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [
    cachedTokenItems,
    chain?.serverId,
    currentTempoTokenId,
    currentAccount?.address,
    gasToken.decimals,
    handleSelectTempoGasToken,
    maxGasCostRawAmountIn18Text,
    maxGasCostRawAmountText,
    showTempoGasTokenSelector,
  ]);

  const gasCalcMethod = useCallback(
    async (price: number) => {
      const nativePrice = nativeTokenPrice || 0;
      const amount =
        txsResult.reduce(
          (acc, item) =>
            acc.plus(new BigNumber(item.gasUsed).times(price).div(1e18)),
          new BigNumber(0)
        ) || new BigNumber(0);

      return { gasCostUsd: amount.times(nativePrice), gasCostAmount: amount };
    },
    [nativeTokenPrice, txsResult]
  );

  const checkGasLevelIsNotEnough = useMemoizedFn(
    (
      gas: GasSelectorResponse,
      type?: 'gasAccount' | 'native'
    ): Promise<[boolean, number, undefined | GasAccountCheckResult]> => {
      if (!isReady || !txsResult.length || !currentAccount || !chainId) {
        return Promise.resolve([true, 0, undefined]);
      }

      return Promise.all(
        txsResult.map(async (item) => {
          const tx = {
            ...item.tx,
            ...(support1559
              ? {
                  maxFeePerGas: intToHex(Math.round(gas.price || 0)),
                  maxPriorityFeePerGas:
                    gas.maxPriorityFee < 0
                      ? item.tx.maxFeePerGas
                      : intToHex(Math.round(gas.maxPriorityFee)),
                }
              : { gasPrice: intToHex(Math.round(gas.price)) }),
          };

          return {
            ...item,
            tx,
            gasCost: await explainGas({
              gasUsed: item.gasUsed,
              gasPrice: gas.price,
              chainId,
              nativeTokenPrice: item.preExecResult.native_token.price,
              wallet,
              tx,
              gasLimit: item.gasLimit,
              account: currentAccount,
              preparedL1Fee: item.L1feeCache,
              gasTokenDecimals: gasToken.decimals || 18,
            }),
          };
        })
      ).then((arr) => {
        let balance = nativeTokenBalance || '';

        if (!arr.length) {
          return [true, 0, undefined];
        }

        if (type === 'native') {
          const checkResult = arr.map((item) => {
            const result = checkGasAndNonce({
              recommendGasLimitRatio: item.recommendGasLimitRatio,
              recommendGasLimit: item.gasLimit,
              recommendNonce: item.tx.nonce,
              tx: item.tx,
              gasLimit: item.gasLimit,
              nonce: item.tx.nonce,
              isCancel,
              gasExplainResponse: item.gasCost,
              isSpeedUp,
              isGnosisAccount: false,
              nativeTokenBalance: balance,
              gasTokenDecimals: gasToken.decimals || 18,
              gasTokenId: gasToken.tokenId,
              tempoPreferredFeeTokenId:
                tempoPreferredFeeTokenId ||
                ((txs?.[0] as TxWithTempoExtras<Tx> | undefined)?.feeToken as
                  | string
                  | undefined),
              checkTxValueInBalance: !isTempoChain(chain?.serverId),
            });

            const txValueRaw = !isTempoChain(chain?.serverId)
              ? new BigNumber(item.tx.value || 0)
              : new BigNumber(0);
            balance = new BigNumber(balance)
              .minus(txValueRaw)
              .minus(new BigNumber(item.gasCost.maxGasCostRawAmount || 0))
              .toFixed();

            return result;
          });

          return [
            _.flatten(checkResult)?.some((e) => e.code === 3001),
            0,
            undefined,
          ];
        }

        return wallet.openapi
          .checkGasAccountTxs({
            sig: sig || '',
            account_id: accountId || currentAccount.address,
            tx_list: arr.map((item) => ({
              ...item.tx,
              gas: item.gasLimit,
              gasPrice: intToHex(gas.price),
            })),
          })
          .then((gasAccountRes) => [
            !gasAccountRes.balance_is_enough,
            (gasAccountRes.gas_account_cost.estimate_tx_cost || 0) +
              (gasAccountRes.gas_account_cost?.gas_cost || 0),
            gasAccountRes,
          ]);
      });
    }
  );

  useEffect(() => {
    if (manualGasMethod) {
      return;
    }
    if (
      shouldAutoSwitchToGasAccountFromGasless({
        showGasLess,
        isGasNotEnough,
        canUseGasLess,
        canGotoUseGasAccount: !!canGotoUseGasAccount,
      }) &&
      !payGasByGasAccount
    ) {
      void handleChangeGasAccount();
    }
  }, [
    canGotoUseGasAccount,
    canUseGasLess,
    handleChangeGasAccount,
    isGasNotEnough,
    manualGasMethod,
    payGasByGasAccount,
    showGasLess,
  ]);

  const gasWarning = !showGasContent
    ? undefined
    : disabledProcess
      ? 'blocked'
      : totalGasCost.gasCostUsd.gt(chainEnum === CHAINS_ENUM.ETH ? 10 : 1)
        ? 'high'
        : undefined;

  useLayoutEffect(() => {
    onGasWarningChange?.(gasWarning);
  }, [gasWarning, onGasWarningChange]);

  useEffect(() => {
    if (loading || noQuote || !openShowMore) return;
    if (gasWarning) {
      openShowMore(true);
    } else {
      openShowMore(false);
    }
  }, [openShowMore, gasWarning, loading, noQuote]);

  if (!supportDirectSign) {
    return null;
  }
  const gasTipsComponent = () => (
    <div
      className={clsx(
        styles.gasTipsWrapper,
        useInfoCardStyle && 'info-card-style empty:hidden'
      )}
    >
      {showGasLessToSign ? (
        <GasLessActivityToSign
          directSubmit
          gasLessEnable={useGasLess}
          handleFreeGas={() => {
            handleToggleGasless?.(true);
          }}
          gasLessConfig={gasLessConfig}
        />
      ) : null}

      {shouldShowGasLessNotEnough({
        showGasLess,
        isGasNotEnough,
        payGasByGasAccount,
        canUseGasLess,
      }) ? (
        <GasLessNotEnough
          directSubmit
          nativeTokenInsufficient={isGasNotEnough}
          gasAccountCost={gasAccount as any}
          gasAccountAddress={accountId || currentAccount?.address || ''}
          canGotoUseGasAccount={canGotoUseGasAccount}
          onChangeGasAccount={handleChangeGasAccount}
          canDepositUseGasAccount={canDepositUseGasAccount}
          onOpenGasAccountDeposit={handleOpenGasAccountDeposit}
          disableGasAccountDeposit={
            isGasAccountTopUpFlow ||
            gasAccountDepositVisible ||
            depositFlowActive
          }
          onRedirectToDeposit={onRedirectToDeposit}
          preserveApprovalContext
        />
      ) : null}

      {showNativePendingHardwareGasAccountTip ? (
        <GasAccountTips
          directSubmit
          gasAccountCost={gasAccount as any}
          gasAccountAddress={accountId || currentAccount?.address || ''}
          isWalletConnect={false}
          noCustomRPC={noCustomRPC}
          nativeTokenInsufficient={isGasNotEnough}
          onChangeGasAccount={handleChangeGasAccount}
          onOpenGasAccountDeposit={handleOpenGasAccountDeposit}
          disableGasAccountDeposit={
            isGasAccountTopUpFlow ||
            gasAccountDepositVisible ||
            depositFlowActive
          }
          onRedirectToDeposit={onRedirectToDeposit}
          preserveApprovalContext
          pendingHardwareOnly
        />
      ) : null}

      {payGasByGasAccount && !gasAccountCanPay ? (
        <GasAccountTips
          directSubmit
          gasAccountCost={gasAccount as any}
          gasAccountAddress={accountId || currentAccount?.address || ''}
          isWalletConnect={false}
          noCustomRPC={noCustomRPC}
          nativeTokenInsufficient={isGasNotEnough}
          onChangeGasAccount={handleChangeGasAccount}
          onOpenGasAccountDeposit={handleOpenGasAccountDeposit}
          disableGasAccountDeposit={
            isGasAccountTopUpFlow ||
            gasAccountDepositVisible ||
            depositFlowActive
          }
          onRedirectToDeposit={onRedirectToDeposit}
          preserveApprovalContext
        />
      ) : null}
    </div>
  );

  const gasSelectorHeaderProps: React.ComponentProps<
    typeof SignMainnetGasSelectorHeader
  > | null = showGasContent
    ? {
        tx: currentTx!,
        gasAccountCost: gasAccount as any,
        gasMethod: effectiveGasMethod,
        onChangeGasMethod: handleChangeGasMethod,
        onAutoChangeGasMethod: handleAutoChangeGasMethod,
        disableAutoGasLevelSwitch: !!manualGasMethod,
        isWalletConnect:
          currentAccount?.type === KEYRING_TYPE.WalletConnectKeyring,
        disabled: false,
        isReady,
        gasLimit: String(txsResult?.[0]?.gasLimit || currentTx?.gas || 0),
        noUpdate: false,
        gasList: gasList || [],
        selectedGas,
        version: txsResult?.[0]?.preExecResult?.pre_exec_version || 'v0',
        recommendGasLimit: txsResult?.[0]?.gasLimit || currentTx?.gas || 0,
        recommendNonce: currentTx?.nonce || '0',
        chainId,
        onChange: handleGasChange,
        nonce: String(currentTx?.nonce || '0'),
        disableNonce: true,
        isSpeedUp: !!isSpeedUp,
        isCancel: !!isCancel,
        is1559: support1559,
        isHardware,
        manuallyChangeGasLimit: false,
        errors: checkErrors,
        nativeTokenBalance,
        gasToken,
        gasPriceMedian,
        gas: totalGasCost,
        gasCalcMethod,
        directSubmit: true,
        checkGasLevelIsNotEnough,
        nativeTokenInsufficient: isGasNotEnough,
        freeGasAvailable: canUseGasLess,
        noCustomRPC,
        showTempoGasTokenSelector,
        tempoGasTokenList,
        tempoPreferredFeeTokenId,
        onSelectTempoGasToken: handleSelectTempoGasToken,
        tempoGasTokenLoading,
        getContainer,
        summaryClassName: useInfoCardStyle ? 'font-normal' : undefined,
        summaryTextClassName: useInfoCardStyle
          ? 'text-r-neutral-title-1'
          : undefined,
        summarySuffix: useInfoCardStyle ? (
          <RcInfoRowArrowRight className="h-14 w-14 text-r-neutral-foot" />
        ) : undefined,
        hideGasLevelInSummary: useInfoCardStyle,
        renderSwapQuotes,
        onRefreshSwapQuotes,
        swapQuotesLoading,
        swapGasQuoteVisible,
        onSwapGasQuoteVisibleChange: setSwapGasQuoteVisible,
      }
    : null;
  const keepCombinedGasHeaderMounted =
    !!renderSwapQuotes && !!swapGasQuoteVisible;

  return (
    <>
      {showGasContent || keepCombinedGasHeaderMounted ? (
        <StableSignMainnetGasSelectorHeader
          headerProps={gasSelectorHeaderProps || undefined}
          dynamicProps={{
            renderSwapQuotes,
            onRefreshSwapQuotes,
            swapQuotesLoading,
            swapGasInteractionDisabled: !showGasContent,
            swapGasQuoteVisible,
            onSwapGasQuoteVisibleChange: setSwapGasQuoteVisible,
          }}
          className={clsx(showTopMargin && type !== 'send' && 'mt-12')}
        />
      ) : !loading && noQuote ? (
        <ListItem
          name={t('page.gasAccount.gasFee')}
          className={clsx(showTopMargin && type !== 'send' && 'mt-12')}
        >
          <div>-</div>
        </ListItem>
      ) : (
        <ListItem
          name={t('page.gasAccount.gasFee')}
          className={clsx(showTopMargin && type !== 'send' && 'mt-12')}
        >
          <Skeleton.Input
            active
            classNames={{ root: 'rounded', content: 'rounded' }}
            style={{
              width: 52,
              height: 12,
            }}
          />
        </ListItem>
      )}
      {showGasContent && <>{gasTipsComponent()}</>}
      <GasAccountDepositPopup
        visible={gasAccountDepositVisible}
        onCancel={() => setGasAccountDepositVisible(false)}
        onWaitDepositResult={handleTopUpWaitResult}
        minDepositPrice={
          gasAccount?.gas_account_cost?.total_cost != null
            ? Number(gasAccount.gas_account_cost.total_cost)
            : undefined
        }
        disableDirectDeposit
        getContainer={getContainer}
      />
    </>
  );
};

function ListItem({
  name,
  className,
  children,
}: PropsWithChildren<{ name: React.ReactNode; className?: string }>) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between gap-8',
        'text-12 text-r-neutral-foot',
        className
      )}
    >
      <span>{name}</span>
      <div className="flex min-w-0 items-center gap-8">{children}</div>
    </div>
  );
}
