import {
  gasLimitFloor,
  canKeepGasLimit,
  prepareTransferGas,
} from '@/utils/transferGas';
import {
  BlockInfo,
  calcGasLimit,
  buildParseTxRequest,
  buildPreExecTxRequest,
  buildSignTx,
  checkGasAndNonce,
  explainGas,
  GasTokenInfo,
  getGasTokenBalance,
  getPendingTxs,
  applySelectedGasToTx,
  is7702Tx,
  normalizeTxParams as normalizeTransactionParams,
  prepareInitialGasSelection,
  resolve1559MaxPriorityFee,
  shouldUpdateNonce,
  validateGasPriceRange,
} from '@/utils/transaction';
import { resolveSignTxPendingScope } from '@/utils/preExecScope';
import { BasicSafeInfo } from '@rabby-wallet/gnosis-sdk';
import * as Sentry from '@sentry/browser';
import { Drawer, message, Modal } from 'antd';
import { isEqual, maxBy } from 'lodash';
import {
  Chain,
  ExplainTxResponse,
  GasLevel,
  Tx,
} from 'background/service/openapi';
import { Account, ChainGas } from 'background/service/preference';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import { Result } from '@rabby-wallet/rabby-security-engine';
import {
  HARDWARE_KEYRING_TYPES,
  INTERNAL_REQUEST_ORIGIN,
  KEYRING_CLASS,
  KEYRING_TYPE,
  SUPPORT_1559_KEYRING_TYPE,
  GAS_TOP_UP_ADDRESS,
  ALIAS_ADDRESS,
} from 'consts';
import React, { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useSize,
  useDebounceFn,
  useRequest,
  useMemoizedFn,
  useScroll,
} from 'ahooks';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';
import IconGnosis from 'ui/assets/walletlogo/safe.svg';
import {
  bindApproval,
  useApproval,
  useWallet,
  useCommonPopupView,
  getTimeSpan,
} from '@/ui/utils';
import { WaitingSignComponent, WaitingSignMessageComponent } from './map';
import GnosisDrawer from './TxComponents/GnosisDrawer';
import Loading from './TxComponents/Loading';
import { intToHex } from 'ui/utils/number';
import { FooterBar } from './FooterBar/FooterBar';
import Actions from './Actions';
import { useRabbySelector } from '@/ui/store';
import RuleDrawer from './SecurityEngine/RuleDrawer';
import {
  ContextActionData,
  defaultRules,
} from '@rabby-wallet/rabby-security-engine/dist/rules';
import { TokenDetailPopup } from '@/ui/views/Dashboard/components/TokenDetailPopup';
import { useSignStore } from '@/ui/state/sign';
import {
  useSecurityEngineStore,
  SecurityEngineScopeProvider,
} from '@/ui/state/securityEngine';
import {
  getActionSecurityGate,
  hasActionSecurityError,
} from './SecurityEngine/actionSecurity';
import { CoboDelegatedDrawer } from './TxComponents/CoboDelegatedDrawer';
import { BroadcastMode } from './BroadcastMode';
import {
  MultiAction,
  SendAction,
  TxPushType,
} from '@rabby-wallet/rabby-api/dist/types';
import type {
  GasAccountCheckResult,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import { SafeNonceSelector } from './TxComponents/SafeNonceSelector';
import { useEnterPassphraseModal } from '@/ui/hooks/useEnterPassphraseModal';
import {
  findChain,
  isTestnet,
  getEthChain,
  findChainByEnum,
} from '@/utils/chain';
import { SignTestnetTx } from './SignTestnetTx';
import {
  GasSelectorResponse as AdvancedSettingsResponse,
  SignAdvancedSettings,
} from './SignAdvancedSettings';
import { GasSelectorResponse } from './TxComponents/GasSelectorHeader';
import SignMainnetGasSelectorHeader from './TxComponents/GasSelector/SignMainnetGasSelectorHeader';
import { useEffectiveApprovalGasMethod } from './TxComponents/GasSelector/useEffectiveApprovalGasMethod';
import type { ApprovalGasMethod } from './TxComponents/GasSelector/approvalGasDisplay';
import { GasLessConfig } from './FooterBar/GasLessComponents';
import { getSafeOperation } from '@/ui/utils/gnosis';
import { createSigningOperation } from '@/utils/signEvent';
import { abstractTokenToTokenItem } from '@/ui/utils/token';
import { useGasAccountTxsCheck } from '../../GasAccount/hooks/checkTxs';
import {
  fetchActionRequiredData,
  parseAction,
  formatSecurityEngineContext,
  ActionRequireData,
  ParsedTransactionActionData,
} from '@rabby-wallet/rabby-action';
import { EIP7702Warning } from './EIP7702Warning';
import { shouldBlockEIP7702Tx } from './shouldBlockEIP7702Tx';
import { getEIP7702MiniGasLimit } from '@/background/utils/7702';
import { MultiActionProps } from './TypedDataActions';
import { getCexInfo } from '@/ui/state/exchange';
import {
  buildTempoTransaction,
  calcTempoMaxGasCostRawAmountIn18,
  isTempoBatchSupportedAccountType,
  loadTempoFeeTokenOptionsState,
  isTempoChain,
  listTempoFeeTokenOptionsFromCache,
  shouldUseTempoTransaction,
  TxWithTempoExtras,
} from '@/utils/tempo';
import { supportedDirectSign } from '@/ui/hooks/useMiniApprovalDirectSign';
import { GasAccountDepositPopup } from '@/ui/views/GasAccount/components/GasAccountDepositPopup';
import {
  GasAccountTopUpResult,
  getBumpedNonceAfterTopUp,
} from '@/ui/views/GasAccount/components/topUpContinuation';
import { useGasAccountDepositFlowActive } from '@/ui/views/GasAccount/hooks/runtime';
import { isHyperEvmChain } from '@/utils/hyperEvm';

interface BasicCoboArgusInfo {
  address: string;
  safeModuleAddress: string;
  networkId: string;
  delegates: string[];
}

// Let concurrently started promises land first, and let each original
// boundary decide when to throw.
const settle = <T,>(
  promise: Promise<T>
): Promise<{ value: T } | { error: any }> =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  );

export const normalizeTxParams = (tx, isDapp?: boolean) => {
  try {
    return normalizeTransactionParams(tx, isDapp);
  } catch (e) {
    Sentry.captureException(
      new Error(`normalizeTxParams failed, ${JSON.stringify(e)}`)
    );
    return tx;
  }
};

export const TxTypeComponent = ({
  actionRequireData: requireData,
  actionData: data,
  chain = getEthChain(),
  isReady,
  keepActionEditors = false,
  onChange,
  multiAction,
  ...actionProps
}: {
  actionRequireData: ActionRequireData;
  actionData: ParsedTransactionActionData;
  chain: Chain;
  isReady: boolean;
  keepActionEditors?: boolean;
  txDetail: ExplainTxResponse;
  raw: Record<string, string | number>;
  onChange?(data: Record<string, any>): void;
  isSpeedUp: boolean;
  engineResults: Result[];
  origin?: string;
  originLogo?: string;
  account: Account;
  multiAction?: MultiActionProps;
}) => {
  const evaluatedActions =
    isReady && (multiAction || (data && requireData))
      ? { ...actionProps, data, requireData, chain, multiAction }
      : null;
  const lastEvaluated = useRef<typeof evaluatedActions>(null);
  React.useLayoutEffect(() => {
    if (isReady || !keepActionEditors) lastEvaluated.current = evaluatedActions;
  });
  if (!keepActionEditors) {
    if (!isReady) return <Loading />;
    return (
      evaluatedActions && <Actions {...evaluatedActions} onChange={onChange} />
    );
  }

  // An open approval-amount drawer renders through a portal. Keep its last
  // evaluated props until the new evaluation can be shown.
  const displayed = isReady ? evaluatedActions : lastEvaluated.current;
  return (
    <>
      {!isReady && <Loading />}
      {displayed && (
        <div hidden={!isReady} className={isReady ? 'contents' : undefined}>
          <Actions {...displayed} onChange={onChange} />
        </div>
      )}
    </>
  );
};

const useExplainGas = ({
  gasUsed,
  gasPrice,
  chainId,
  nativeTokenPrice,
  tx,
  wallet,
  gasLimit,
  isReady,
  account,
  gasTokenDecimals,
}: {
  gasUsed: number | string;
  gasPrice: number | string;
  chainId: number;
  nativeTokenPrice: number;
  tx: Tx;
  wallet: ReturnType<typeof useWallet>;
  gasLimit: string | undefined;
  isReady: boolean;
  account: Account;
  gasTokenDecimals: number;
}) => {
  const [result, setResult] = useState({
    gasCostUsd: new BigNumber(0),
    gasCostAmount: new BigNumber(0),
    maxGasCostAmount: new BigNumber(0),
    gasCostRawAmount: new BigNumber(0),
    maxGasCostRawAmount: new BigNumber(0),
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (isReady) {
      explainGas({
        gasUsed,
        gasPrice,
        chainId,
        nativeTokenPrice,
        wallet,
        tx,
        gasLimit,
        account,
        gasTokenDecimals,
      }).then((data) => {
        setResult(data);
        setIsLoading(false);
      });
    }
  }, [
    gasUsed,
    gasPrice,
    chainId,
    nativeTokenPrice,
    wallet,
    tx,
    gasLimit,
    isReady,
    gasTokenDecimals,
  ]);

  return useMemo(() => {
    return {
      ...result,
      isExplainingGas: isLoading,
    };
  }, [result, isLoading]);
};

const useCheckGasAndNonce = ({
  recommendGasLimitRatio,
  recommendGasLimit,
  recommendNonce,
  tx,
  gasLimit,
  nonce,
  isCancel,
  gasExplainResponse,
  isSpeedUp,
  isGnosisAccount,
  nativeTokenBalance,
  gasTokenDecimals,
  gasTokenId,
  tempoPreferredFeeTokenId,
  checkTxValueInBalance,
}: Parameters<typeof checkGasAndNonce>[0]) => {
  return useMemo(
    () =>
      checkGasAndNonce({
        recommendGasLimitRatio,
        recommendGasLimit,
        recommendNonce,
        tx,
        gasLimit,
        nonce,
        isCancel,
        gasExplainResponse,
        isSpeedUp,
        isGnosisAccount,
        nativeTokenBalance,
        gasTokenDecimals,
        gasTokenId,
        tempoPreferredFeeTokenId,
        checkTxValueInBalance,
      }),
    [
      recommendGasLimit,
      recommendNonce,
      tx,
      gasLimit,
      nonce,
      isCancel,
      gasExplainResponse,
      isSpeedUp,
      isGnosisAccount,
      nativeTokenBalance,
      gasTokenDecimals,
      gasTokenId,
      tempoPreferredFeeTokenId,
      checkTxValueInBalance,
      recommendGasLimitRatio,
    ]
  );
};

interface SignTxProps<TData extends any[] = any[]> {
  params: {
    session: {
      origin: string;
      icon: string;
      name: string;
      isFromRabby?: boolean;
    };
    data: TData;
    isGnosis?: boolean;
    account?: Account;
    $ctx?: any;
    signTxPreparationId?: string;
  };
  origin?: string;
  account: Account;
  approvalId?: string;
}

type PreparedTxActions = {
  type: 'single' | 'multi';
  actions: {
    data: ParsedTransactionActionData;
    requireData: ActionRequireData;
    ctx: ContextActionData;
  }[];
};

type PreExecTxRequest = ReturnType<typeof buildPreExecTxRequest>;

type PreExecRetry = {
  request: PreExecTxRequest;
  prepareActions: (
    response: ExplainTxResponse,
    simulatedTx: Tx
  ) => Promise<PreparedTxActions>;
};

const PRE_EXEC_RETRY_INTERVAL = 1000;

const SignTx = ({
  params,
  origin,
  account: $account,
  approvalId,
}: SignTxProps) => {
  const { isGnosis } = params;
  const currentAccount = params.isGnosis ? params.account! : $account;
  const hasResetScrollOnReady = useRef(false);
  const securityEngineCtx = useRef<any>(null);
  const logId = useRef('');
  const explainEpochRef = useRef(0);
  const refreshedPreExecEpochRef = useRef<number>(undefined);
  const hasRefreshedPreExec =
    refreshedPreExecEpochRef.current === explainEpochRef.current;
  const txRevisionRef = useRef(0);
  const renderTxRevision = txRevisionRef.current;
  const preExecRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const gasPriceMedianRequestRef = useRef<Promise<void> | null>(null);
  const preparedBlockPromiseRef = useRef<Promise<BlockInfo | null> | null>(
    null
  );
  const [isReady, setIsReady] = useState(false);
  const [nonceChanged, setNonceChanged] = useState(false);
  const [canProcess, setCanProcess] = useState(true);
  const [cantProcessReason, setCantProcessReason] =
    useState<ReactNode | null>();
  const [gasPriceMedian, setGasPriceMedian] = useState<null | number>(null);
  const [recommendGasLimit, setRecommendGasLimit] = useState<string>('');
  const [gasUsed, setGasUsed] = useState(0);
  const [recommendGasLimitRatio, setRecommendGasLimitRatio] = useState(1); // 1 / 1.5 / 2
  const [recommendNonce, setRecommendNonce] = useState<string>('');
  const [updateId, setUpdateId] = useState(0);
  const [txDetail, setTxDetail] = useState<ExplainTxResponse | null>({
    pre_exec_version: 'v0',
    balance_change: {
      receive_nft_list: [],
      receive_token_list: [],
      send_nft_list: [],
      send_token_list: [],
      success: true,
      usd_value_change: 0,
    },
    trace_id: '',
    native_token: {
      amount: 0,
      chain: '',
      decimals: 18,
      display_symbol: '',
      id: '1',
      is_core: true,
      is_verified: true,
      is_wallet: true,
      is_infinity: true,
      logo_url: '',
      name: '',
      optimized_symbol: '',
      price: 0,
      symbol: '',
      time_at: 0,
      usd_value: 0,
    },
    gas: {
      gas_used: 0,
      gas_limit: 0,
      gas_ratio: 1.5,
      estimated_gas_cost_usd_value: 0,
      estimated_gas_cost_value: 0,
      estimated_gas_used: 0,
      estimated_seconds: 0,
    },
    pre_exec: {
      success: true,
      error: null,
      // err_msg: '',
    },
    recommend: {
      gas: '',
      nonce: '',
    },
    support_balance_change: true,
    type_call: {
      action: '',
      contract: '',
      contract_protocol_logo_url: '',
      contract_protocol_name: '',
    },
  });
  const [preparedActions, setPreparedActions] =
    useState<PreparedTxActions | null>(null);
  const preparedActionsRef = useRef(preparedActions);
  preparedActionsRef.current = preparedActions;
  const actionData = preparedActions?.actions[0]?.data || {};
  const actionRequireData = preparedActions?.actions[0]?.requireData || null;
  const { t } = useTranslation();
  const [preprocessSuccess, setPreprocessSuccess] = useState(true);
  const [chainId, setChainId] = useState<number>(
    params.data[0].chainId && Number(params.data[0].chainId)
  );
  const [chain, setChain] = useState(
    findChain({
      id: chainId,
    })
  );
  const [inited, setInited] = useState(false);
  const [isHardware, setIsHardware] = useState(false);
  const [manuallyChangeGasLimit, setManuallyChangeGasLimit] = useState(false);
  const [selectedGas, setSelectedGas] = useState<GasLevel | null>(null);
  const [gasList, setGasList] = useState<GasLevel[]>([
    {
      level: 'slow',
      front_tx_count: 0,
      price: 0,
      estimated_seconds: 0,
      base_fee: 0,
      priority_price: null,
    },
    {
      level: 'normal',
      front_tx_count: 0,
      price: 0,
      estimated_seconds: 0,
      base_fee: 0,
      priority_price: null,
    },
    {
      level: 'fast',
      front_tx_count: 0,
      price: 0,
      estimated_seconds: 0,
      base_fee: 0,
      priority_price: null,
    },
    {
      level: 'custom',
      price: 0,
      front_tx_count: 0,
      estimated_seconds: 0,
      base_fee: 0,
      priority_price: null,
    },
  ]);
  const [currentAccountType, setCurrentAccountType] = useState<
    undefined | string
  >(currentAccount?.type);
  const [gasLessLoading, setGasLessLoading] = useState(false);
  const [isFirstGasLessLoading, setIsFirstGasLessLoading] = useState(true);
  const [canUseGasLess, setCanUseGasLess] = useState(false);
  const [gasLessFailedReason, setGasLessFailedReason] = useState<
    string | undefined
  >(undefined);
  const [gasLessConfig, setGasLessConfig] = useState<GasLessConfig | undefined>(
    undefined
  );
  const [useGasLess, setUseGasLess] = useState(false);
  const [isGnosisAccount, setIsGnosisAccount] = useState(false);
  const [isCoboArugsAccount, setIsCoboArugsAccount] = useState(false);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [gnosisFooterBarVisible, setGnosisFooterBarVisible] = useState(false);
  const [currentGnosisAdmin, setCurrentGnosisAdmin] = useState<Account | null>(
    null
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollRefSize = useSize(scrollRef);
  const scrollInfo = useScroll(scrollRef);
  const canResolveSecurityRef = useRef<() => boolean>(() => false);
  const evaluationSequence = useRef(0);
  const renderSecurityVersion = evaluationSequence.current;
  const isCurrentSecurityEvaluation = () =>
    renderTxRevision === txRevisionRef.current &&
    renderSecurityVersion === evaluationSequence.current &&
    canResolveSecurityRef.current();
  const [getApproval, resolveApproval, rejectApproval] = useApproval(
    bindApproval(approvalId, 'SignTx', isCurrentSecurityEvaluation)
  );
  const securityEngine = useSecurityEngineStore();
  const wallet = useWallet();
  if (!chain) throw new Error('No support chain found');
  const [support1559, setSupport1559] = useState(
    chain.eip['1559'] &&
      SUPPORT_1559_KEYRING_TYPE.includes(currentAccount.type as any)
  );
  const [support7702, setSupport7702] = useState(chain.eip['7702']);
  const [isLedger, setIsLedger] = useState(false);
  const { userData, rules, currentTx } = securityEngine;
  const cachedTokenList = useRabbySelector((s) => s.account.tokens.list);
  const tokenDetail = useSignStore((state) => state.tokenDetail);
  const closeTokenDetailPopup = useSignStore(
    (state) => state.closeTokenDetailPopup
  );
  const cachedTokenItems = useMemo(
    () => (cachedTokenList || []).map(abstractTokenToTokenItem),
    [cachedTokenList]
  );
  const [footerShowShadow, setFooterShowShadow] = useState(false);

  const recommendNoncePromiseRef = useRef<Promise<string> | null>(null);
  // A failed background gas request makes its parse/pre-exec results stale.
  const preparationGasReadyRef = useRef(false);
  const signTxPreparationId = params.signTxPreparationId;

  const customRPCErrorModalRef = useRef(false);
  const triggerCustomRPCErrorModal = () => {
    if (customRPCErrorModalRef.current) return;
    customRPCErrorModalRef.current = true;
    Modal.error({
      className: 'modal-support-darkmode',
      closable: true,
      title: t('page.signTx.customRPCErrorModal.title'),
      content: t('page.signTx.customRPCErrorModal.content'),
      okText: t('page.signTx.customRPCErrorModal.button'),
      okButtonProps: {
        className: 'w-[280px]',
      },
      async onOk() {
        await wallet.setRPCEnable(chain.enum, false);
        location.reload();
      },
    });
  };

  const normalizedTx = useMemo(() => {
    return normalizeTxParams(
      params.data[0],
      !params.session.isFromRabby && origin !== INTERNAL_REQUEST_ORIGIN
    );
  }, [params.data, origin, params.session.isFromRabby]);

  const {
    data = '0x',
    from,
    type,
    calls,
    gas,
    gasPrice,
    nonce,
    to,
    value,
    feeToken,
    maxFeePerGas,
    isSpeedUp,
    isCancel,
    isSend,
    isSwap,
    isBridge,
    swapPreferMEVGuarded,
    isViewGnosisSafe,
    reqId,
    safeTxGas,
    authorizationList,
    feePayer,
    feePayerSignature,
    nonceKey,
    keyAuthorization,
    validBefore,
    validAfter,
  } = normalizedTx;

  const is7702 = is7702Tx({ authorizationList } as any);

  // EIP-7702 requests that must not be signed never reach this component:
  // SignTxWrap renders EIP7702Warning for them instead (see shouldBlockEIP7702Tx).
  const enable7702 = (is7702 && isSpeedUp) || params?.$ctx?.eip7702Revoke;
  // The local txs the nonce and the pre-exec pending list follow; must match
  // the scope the background preparation resolves in startSignTxPreparation.
  const pendingTxScope = resolveSignTxPendingScope({
    origin,
    ga: params?.$ctx?.ga,
    isSpeedUp,
    isCancel,
  });

  const [pushInfo, setPushInfo] = useState<{
    type: TxPushType;
    lowGasDeadline?: number;
  }>({
    type: swapPreferMEVGuarded ? 'mev' : 'default',
  });

  const updateNonce = shouldUpdateNonce({
    nonce,
    from,
    to,
    isCancel,
    isSpeedUp,
    nonceChanged,
  });

  const [tx, setTx] = useState<Tx>(
    buildSignTx({
      tx: normalizedTx,
      chainId,
      gasLimit: params.data[0].gasLimit,
      enable7702,
      revokeAuthorization: params?.$ctx?.eip7702RevokeAuthorization,
    })
  );
  const [manualGasMethod, setManualGasMethod] = useState<
    ApprovalGasMethod | undefined
  >(undefined);
  const [gasAccountDepositVisible, setGasAccountDepositVisible] =
    useState(false);
  const depositFlowActive = useGasAccountDepositFlowActive();
  const [realNonce, setRealNonce] = useState('');
  const [gasLimit, setGasLimit] = useState<string | undefined>(undefined);
  const [safeInfo, setSafeInfo] = useState<BasicSafeInfo | null>(null);
  const [coboArgusInfo, setCoboArgusInfo] = useState<BasicCoboArgusInfo>();
  const [maxPriorityFee, setMaxPriorityFee] = useState(0);
  const [nativeTokenBalance, setNativeTokenBalance] = useState('0');
  const [gasToken, setGasToken] = useState<GasTokenInfo>({
    tokenId: chain?.nativeTokenAddress || '',
    symbol: chain?.nativeTokenSymbol || '',
    decimals: chain?.nativeTokenDecimals || 18,
    logoUrl: chain?.nativeTokenLogo || '',
  });
  const [tempoGasTokenList, setTempoGasTokenList] = useState<TokenItem[]>([]);
  const [tempoGasTokenLoading, setTempoGasTokenLoading] = useState(false);
  const [tempoCurrentFeeTokenId, setTempoCurrentFeeTokenId] = useState('');
  // Kept with tempoCurrentFeeTokenId: a stored pathUSD preference looks the same
  // as the no-preference default, and only the latter falls back to OUSD.
  const tempoHasUserFeeTokenPreferenceRef = useRef<boolean | undefined>(
    undefined
  );
  const [tempoPreferredFeeTokenId, setTempoPreferredFeeTokenId] = useState('');
  const checkTxValueInBalance = useMemo(
    () => !isTempoChain(chain?.serverId),
    [chain?.serverId]
  );
  const executeEngine = wallet.executeSecurityEngine;
  const [securityReload, setSecurityReload] = useState(0);
  const [securityError, setSecurityError] = useState(false);
  const [securityEvaluation, setSecurityEvaluation] = useState<{
    prepared: PreparedTxActions;
    rules: typeof rules;
    userData: typeof userData;
    reload: number;
    version: number;
    results: Result[][];
  } | null>(null);
  const isSecurityReady =
    !!securityEvaluation &&
    securityEvaluation.prepared === preparedActions &&
    securityEvaluation.rules === rules &&
    securityEvaluation.userData === userData &&
    securityEvaluation.reload === securityReload;
  const securityGroups = useMemo(
    () =>
      isSecurityReady && securityEvaluation
        ? securityEvaluation.results.map((results, index) => ({
            scope: `${approvalId}:${securityEvaluation.version}:${index}`,
            results,
          }))
        : [],
    [isSecurityReady, securityEvaluation, approvalId]
  );
  const securityGate = getActionSecurityGate(
    securityGroups,
    currentTx.processedRules,
    'transaction'
  );
  const { securityLevel, hasUnProcessSecurityResult } = securityGate;
  const securityBlocked = !isSecurityReady || hasUnProcessSecurityResult;
  const engineResults = useMemo(
    () => securityGroups.flatMap((group) => group.results),
    [securityGroups]
  );
  const isMultiActions = preparedActions?.type === 'multi';
  const multiActionList =
    preparedActions?.actions.map((action) => action.data) || [];
  const multiActionRequireDataList =
    preparedActions?.actions.map((action) => action.requireData) || [];
  const multiActionEngineResultList = securityGroups.map(
    (group) => group.results
  );
  canResolveSecurityRef.current = () => {
    const current = useSecurityEngineStore.getState();
    return (
      isReady &&
      isSecurityReady &&
      preparedActionsRef.current === securityEvaluation?.prepared &&
      securityEvaluation?.version === evaluationSequence.current &&
      current.rules === securityEvaluation.rules &&
      current.userData === securityEvaluation.userData &&
      !getActionSecurityGate(
        securityGroups,
        current.currentTx.processedRules,
        'transaction'
      ).hasUnProcessSecurityResult
    );
  };
  const invalidateSecurity = () => {
    evaluationSequence.current += 1;
    canResolveSecurityRef.current = () => false;
    preparedActionsRef.current = null;
    setPreparedActions(null);
    setSecurityEvaluation(null);
    setSecurityError(false);
    securityEngine.resetCurrentTx();
  };
  const executeSecurityEngine = () => {
    evaluationSequence.current += 1;
    canResolveSecurityRef.current = () => false;
    setSecurityEvaluation(null);
    setSecurityError(false);
    setSecurityReload((value) => value + 1);
  };

  const isGasTopUp = tx.to?.toLowerCase() === GAS_TOP_UP_ADDRESS.toLowerCase();
  const isGasAccountTopUpFlow =
    params?.$ctx?.ga?.category === 'GasAccount' &&
    params?.$ctx?.ga?.action === 'deposit';

  const gasExplainResponse = useExplainGas({
    gasUsed,
    gasPrice: selectedGas?.price || 0,
    chainId,
    nativeTokenPrice: txDetail?.native_token.price || 0,
    tx,
    wallet,
    gasLimit,
    isReady,
    account: currentAccount,
    gasTokenDecimals: gasToken.decimals || 18,
  });

  const checkErrors = useCheckGasAndNonce({
    recommendGasLimit,
    recommendNonce,
    gasLimit: Number(gasLimit),
    nonce: Number(realNonce || tx.nonce),
    gasExplainResponse,
    isSpeedUp,
    isCancel,
    tx,
    isGnosisAccount: isGnosisAccount || isCoboArugsAccount,
    nativeTokenBalance,
    recommendGasLimitRatio,
    gasTokenDecimals: gasToken.decimals || 18,
    gasTokenId: gasToken.tokenId,
    tempoPreferredFeeTokenId,
    checkTxValueInBalance,
  });

  const isGasNotEnough = useMemo(() => {
    return checkErrors.some((e) => e.code === 3001);
  }, [checkErrors]);

  const isSupportedAddr = useMemo(() => {
    const isNotWalletConnect =
      currentAccountType !== KEYRING_TYPE.WalletConnectKeyring;
    const isNotWatchAddress =
      currentAccountType !== KEYRING_TYPE.WatchAddressKeyring;

    if (!isNotWalletConnect) {
      setGasLessFailedReason(
        t('page.signFooterBar.gasless.walletConnectUnavailableTip')
      );
    }

    if (!isNotWatchAddress) {
      setGasLessFailedReason(
        t('page.signFooterBar.gasless.watchUnavailableTip')
      );
    }

    return isNotWatchAddress && isNotWalletConnect;
  }, [currentAccountType, t]);

  const [noCustomRPC, setNoCustomRPC] = useState(true);

  const txs = useMemo(() => {
    return [
      {
        ...tx,
        nonce: realNonce || tx.nonce,
        gasPrice: tx.gasPrice || tx.maxFeePerGas,
        gas: gasLimit,
      },
    ] as Tx[];
  }, [tx, realNonce, gasLimit]);
  const gasMethodScopeKey = useMemo(
    () =>
      [
        chainId,
        currentAccount.address,
        currentAccount.type,
        isCancel ? 'cancel' : '',
        isSpeedUp ? 'speedup' : '',
        tx.data,
        tx.from,
        tx.to,
        tx.value,
      ].join('|'),
    [
      chainId,
      currentAccount.address,
      currentAccount.type,
      isCancel,
      isSpeedUp,
      tx.data,
      tx.from,
      tx.to,
      tx.value,
    ]
  );

  useEffect(() => {
    setManualGasMethod(undefined);
  }, [gasMethodScopeKey]);
  const {
    gasAccountCost,
    gasMethod,
    setGasMethod,
    isGasAccountLogin,
    gasAccountCanPay,
    canUseGasAccount,
    canGotoUseGasAccount,
    canDepositUseGasAccount,
    gasAccountCostFn,
    gasAccountAddress,
    sig,
    isFirstGasCostLoading,
  } = useGasAccountTxsCheck({
    isReady,
    txs,
    noCustomRPC,
    isSupportedAddr,
    // The signing account, as in MiniSignTx. The store's current account can
    // still be null in the notification window (RABBY-40P/3Z4), and differs
    // from the signing account when dapp accounts are on.
    currentAccount,
  });
  const effectiveGasMethod = manualGasMethod ?? gasMethod;
  const effectiveGasAccountCanPay =
    effectiveGasMethod === 'gasAccount' && gasAccountCanPay;
  const showTempoGasTokenSelector = useMemo(
    () =>
      isTempoChain(chain?.serverId) &&
      effectiveGasMethod !== 'gasAccount' &&
      isTempoBatchSupportedAccountType(currentAccount.type),
    [chain?.serverId, effectiveGasMethod, currentAccount.type]
  );

  const handleAutoChangeGasMethod = useMemoizedFn(
    (method: ApprovalGasMethod) => {
      setGasMethod(method);
    }
  );

  const handleManualChangeGasMethod = useMemoizedFn(
    (method: ApprovalGasMethod) => {
      setManualGasMethod(method);
      setGasMethod(method);
    }
  );

  const handleChangeGasAccount = useMemoizedFn(async () => {
    setManualGasMethod('gasAccount');
    setGasMethod('gasAccount');
    await gasAccountCostFn();
  });

  const handleTopUpWaitResult = useMemoizedFn(
    async (result: GasAccountTopUpResult) => {
      const nextNonce = await getBumpedNonceAfterTopUp({
        currentNonce: realNonce || tx.nonce,
        originalAccountAddress: currentAccount.address,
        originalChainServerId: chain.serverId,
        topUpResult: result,
        wallet,
      });

      if (nextNonce && nextNonce !== realNonce && nextNonce !== tx.nonce) {
        txRevisionRef.current += 1;
        setRealNonce(nextNonce);
        setNonceChanged(true);
      }

      await gasAccountCostFn();
      setManualGasMethod('gasAccount');
      setGasMethod('gasAccount');
    }
  );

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

  const checkGasLevelIsNotEnough = useMemoizedFn(
    (
      gasLevel: GasSelectorResponse,
      type?: 'gasAccount' | 'native'
    ): Promise<[boolean, number, undefined | GasAccountCheckResult]> => {
      if (!isReady || !chain) {
        return Promise.resolve([true, 0, undefined]);
      }

      const nextTx = {
        ...tx,
        nonce: realNonce || tx.nonce,
        gas: gasLimit,
        ...(support1559
          ? (() => {
              const nextMaxFeePerGas = Math.round(gasLevel.price || 0);

              return {
                maxFeePerGas: intToHex(nextMaxFeePerGas),
                maxPriorityFeePerGas: intToHex(
                  resolve1559MaxPriorityFee(
                    nextMaxFeePerGas,
                    gasLevel.maxPriorityFee
                  )
                ),
              };
            })()
          : { gasPrice: intToHex(Math.round(gasLevel.price)) }),
      };

      return explainGas({
        gasUsed,
        gasPrice: gasLevel.price,
        chainId,
        nativeTokenPrice: txDetail?.native_token.price || 0,
        wallet,
        tx: nextTx,
        gasLimit,
        account: currentAccount,
        gasTokenDecimals: gasToken.decimals || 18,
      }).then((gasCost) => {
        if (type === 'native') {
          const checkResult = checkGasAndNonce({
            recommendGasLimitRatio,
            recommendGasLimit,
            recommendNonce: nextTx.nonce,
            tx: nextTx,
            gasLimit: gasLimit || '0',
            nonce: nextTx.nonce,
            isCancel,
            gasExplainResponse: gasCost,
            isSpeedUp,
            isGnosisAccount,
            nativeTokenBalance,
            gasTokenDecimals: gasToken.decimals || 18,
            gasTokenId: gasToken.tokenId,
            tempoPreferredFeeTokenId,
            checkTxValueInBalance,
          });

          return [checkResult.some((item) => item.code === 3001), 0, undefined];
        }

        return wallet.openapi
          .checkGasAccountTxs({
            sig: sig || '',
            account_id: gasAccountAddress || currentAccount.address,
            tx_list: [
              {
                ...nextTx,
                gas: gasLimit,
                gasPrice: intToHex(gasLevel.price),
              },
            ],
          })
          .then((gasAccountRes) => {
            return [
              !gasAccountRes.balance_is_enough,
              (gasAccountRes.gas_account_cost.estimate_tx_cost || 0) +
                (gasAccountRes.gas_account_cost?.gas_cost || 0),
              gasAccountRes,
            ];
          });
      });
    }
  );

  const gasCalcMethod = useMemoizedFn(async (price: number) => {
    if (!isReady) {
      return {
        gasCostUsd: new BigNumber(0),
        gasCostAmount: new BigNumber(0),
      };
    }

    return explainGas({
      gasUsed,
      gasPrice: price,
      chainId,
      nativeTokenPrice: txDetail?.native_token.price || 0,
      tx,
      wallet,
      gasLimit,
      account: currentAccount,
      gasTokenDecimals: gasToken.decimals || 18,
    });
  });

  const showGasLess =
    !gasLessLoading && isReady && (isGasNotEnough || !!gasLessConfig);
  const gasAccountChainSupported = !!canUseGasAccount;

  useEffectiveApprovalGasMethod({
    isReady: isReady && !hasRefreshedPreExec,
    isFirstGasLessLoading:
      isFirstGasLessLoading ||
      isFirstGasCostLoading ||
      gasExplainResponse.isExplainingGas,
    isGasNotEnough: !!isGasNotEnough,
    gasAccountChainSupported,
    noCustomRPC,
    canUseGasLess,
    manualGasMethod,
    gasMethod,
    setGasMethod: handleAutoChangeGasMethod,
    isWalletConnect: currentAccountType === KEYRING_TYPE.WalletConnectKeyring,
    autoSwitchKey: gasMethodScopeKey,
  });

  const loadLatestBlock = () =>
    wallet
      .requestETHRpc<BlockInfo>(
        {
          method: 'eth_getBlockByNumber',
          params: ['latest', false],
        },
        chain.serverId
      )
      .catch(() => null);

  const getSimulationGas = async (
    res: ExplainTxResponse,
    tx: Tx,
    shouldCalculateGasLimit: boolean,
    transferGas: Promise<number>,
    preparedBlock?: Promise<BlockInfo | null>
  ) => {
    let estimateGas = 0;
    if (res.gas.success) {
      estimateGas = res.gas.gas_limit || res.gas.gas_used;
    }
    const {
      gas: gasRaw,
      needRatio,
      gasUsed,
    } = await wallet.getRecommendGas({
      transferGas: await transferGas,
      gasUsed: res.gas.gas_used,
      gas: estimateGas,
      tx,
      chainId,
    });
    const gas = new BigNumber(gasRaw);
    let nextGasLimit: string | undefined;
    let nextRecommendGasLimitRatio: number | undefined;
    if (
      shouldCalculateGasLimit &&
      tx.gas &&
      origin === INTERNAL_REQUEST_ORIGIN &&
      canKeepGasLimit(tx, tx.gas, gas)
    ) {
      nextGasLimit = intToHex(Number(tx.gas)); // use origin gas as gasLimit when tx is an internal tx with gasLimit(i.e. for SendMax native token)
    } else if (shouldCalculateGasLimit) {
      const { gasLimit, recommendGasLimitRatio } = await calcGasLimit({
        chain,
        tx,
        gas,
        selectedGas,
        nativeTokenBalance,
        explainTx: res,
        needRatio,
        wallet,
        preparedBlock,
        gasTokenDecimals: gasToken.decimals || 18,
        checkTxValueInBalance,
        isGnosisAccount: isGnosisAccount || isCoboArugsAccount,
      });
      nextGasLimit = gasLimit;
      nextRecommendGasLimitRatio = recommendGasLimitRatio;
    }

    return { gasUsed, gas, nextGasLimit, nextRecommendGasLimitRatio };
  };

  const applySimulation = (
    res: ExplainTxResponse,
    {
      gasUsed,
      gas,
      nextGasLimit,
      nextRecommendGasLimitRatio,
    }: Awaited<ReturnType<typeof getSimulationGas>>
  ) => {
    setGasUsed(gasUsed);
    setRecommendGasLimit(`0x${gas.toString(16)}`);
    if (nextGasLimit !== undefined) setGasLimit(nextGasLimit);
    if (nextRecommendGasLimitRatio !== undefined) {
      setRecommendGasLimitRatio(nextRecommendGasLimitRatio);
    }
    setTxDetail(res);
    setPreprocessSuccess(res.pre_exec.success);
  };

  const explainTx = async (address: string, detailEpoch: number) => {
    const shouldCalculateGasLimit =
      !(tx.gas && origin === INTERNAL_REQUEST_ORIGIN) && !gasLimit;
    const preparedBlock =
      shouldCalculateGasLimit &&
      (!isHyperEvmChain(chainId) || isGnosisAccount || isCoboArugsAccount)
        ? preparedBlockPromiseRef.current || loadLatestBlock()
        : undefined;
    preparedBlockPromiseRef.current = null;
    let recommendNonce = updateNonce ? '0x0' : tx.nonce || '0x0';
    const transferGas = prepareTransferGas(tx, (data) =>
      wallet.requestETHRpc<string>(data, chain.serverId)
    );
    // Don't block explain on requests whose results canUsePreparation is
    // already guaranteed to discard - getSignTxPreparation awaits every
    // prepared request, including ones the fallback path has raced past.
    const preparation =
      signTxPreparationId && preparationGasReadyRef.current
        ? await wallet.getSignTxPreparation(signTxPreparationId)
        : null;
    // Only trust the preparation when its nonce actually resolved and it was
    // computed for the same nonce/account path this explain is taking -
    // otherwise the other prepared results may have been built against a
    // fallback nonce that no longer matches the nonce fetched below.
    const canUsePreparation =
      preparationGasReadyRef.current &&
      preparation?.recommendNonce !== undefined &&
      (updateNonce || preparation.recommendNonce === tx.nonce) &&
      !isGnosisAccount &&
      !isCoboArugsAccount;
    const prepared = canUsePreparation ? preparation : undefined;
    const preparedRecommendNonce = prepared?.recommendNonce;
    const preparedPendingTxList = prepared?.pendingTxList;
    const preparedParseTx = prepared?.parseTx;
    const preparedPreExecTx = prepared?.preExecTx;
    if (preparedRecommendNonce !== undefined) {
      recommendNonce = preparedRecommendNonce;
    }
    let shouldSetRecommendNonce = false;
    if (!isGnosisAccount && !isCoboArugsAccount) {
      try {
        if (updateNonce) {
          if (preparedRecommendNonce !== undefined) {
            // Reuse the background preparation instead of starting a second nonce request.
            recommendNoncePromiseRef.current = null;
          } else if (recommendNoncePromiseRef.current) {
            recommendNonce = (await recommendNoncePromiseRef.current) || '0x0';
            recommendNoncePromiseRef.current = null;
          } else {
            recommendNonce = await wallet.getRecommendNonce({
              from: tx.from,
              chainId,
              nonceKey: (tx as TxWithTempoExtras<Tx>).nonceKey as
                | string
                | number
                | bigint
                | undefined,
              scope: pendingTxScope,
            });
          }
        }
        shouldSetRecommendNonce = true;
      } catch (e) {
        if (await wallet.hasCustomRPC(chain.enum)) {
          if (explainEpochRef.current === detailEpoch) {
            triggerCustomRPCErrorModal();
          }
        }
      }
    }
    if (explainEpochRef.current !== detailEpoch) {
      return;
    }
    const explainNonce = (updateNonce ? recommendNonce : tx.nonce) || '0x1';
    const delegateCall = isGnosisAccount
      ? getSafeOperation(params?.data?.[0]?.operation) === 1
      : false;

    const parseTxPromise = preparedParseTx
      ? Promise.resolve(preparedParseTx)
      : wallet.openapi.parseTx(
          buildParseTxRequest({
            tx,
            chainId: chain.serverId,
            nonce: explainNonce,
            origin: origin || '',
            addr: address,
            support1559,
            enable7702,
            authorizationList:
              params?.$ctx?.eip7702RevokeAuthorization || authorizationList,
          })
        );
    const parseTxResultPromise = settle(parseTxPromise);
    const cexInfoResultPromiseListPromise = parseTxResultPromise.then(
      (result) => {
        if ('error' in result || explainEpochRef.current !== detailEpoch) {
          return [];
        }
        const { action } = result.value;
        const actions =
          action?.type === 'multi_actions'
            ? (action.data as MultiAction)
            : [action];
        return actions.map((item) =>
          settle(
            getCexInfo(
              item?.type === 'send_token'
                ? (item.data as SendAction)?.to || ''
                : '',
              wallet
            )
          )
        );
      }
    );

    const buildPreExecRequest = async (): Promise<PreExecTxRequest> =>
      buildPreExecTxRequest({
        tx,
        nonce: explainNonce,
        origin: origin || '',
        address,
        updateNonce,
        pendingTxList:
          preparedPendingTxList ??
          (await getPendingTxs({
            recommendNonce,
            wallet,
            address,
            chainId: tx.chainId,
            scope: pendingTxScope,
          })),
        delegateCall,
      });
    let preExecRequest: PreExecTxRequest | undefined;
    let res: ExplainTxResponse;
    if (preparedPreExecTx) {
      res = preparedPreExecTx;
    } else {
      preExecRequest = await buildPreExecRequest();
      res = await wallet.openapi.preExecTx(preExecRequest);
    }
    if (explainEpochRef.current !== detailEpoch) {
      return;
    }
    // Recover the original request for the prepared path. Retries use the
    // current edits and pending history when building the next request.
    const preExecRetryRequest = res.pre_exec.success
      ? undefined
      : (preExecRequest ?? (await buildPreExecRequest()));
    if (explainEpochRef.current !== detailEpoch) {
      return;
    }
    const prepareActions: PreExecRetry['prepareActions'] = async (
      response,
      simulatedTx
    ) => {
      const actionData = await parseTxPromise;
      const cexInfoResultPromiseList = await cexInfoResultPromiseListPromise;
      const getActionRequiredDataOptions = async (
        parsed: ParsedTransactionActionData,
        index: number
      ) => {
        const cexInfoResult = await cexInfoResultPromiseList[index];
        if ('error' in cexInfoResult) {
          throw cexInfoResult.error;
        }
        return {
          type: 'transaction',
          actionData: parsed,
          contractCall: actionData.contract_call,
          chainId: chain.serverId,
          cex: cexInfoResult.value,
          sender: address,
          walletProvider: {
            ethRpc: wallet.requestETHRpc,
            findChain,
            ALIAS_ADDRESS,
            hasPrivateKeyInWallet: wallet.hasPrivateKeyInWallet,
            hasAddress: wallet.hasAddress,
            getWhitelist: wallet.getWhitelist,
            isWhitelistEnabled: wallet.isWhitelistEnabled,
            getPendingTxsByNonce: wallet.getPendingTxsByNonce,
          },
          tx: simulatedTx,
          apiProvider: isTestnet(chain.serverId)
            ? (wallet.fakeTestnetOpenapi as unknown as any)
            : wallet.openapi,
        } as const;
      };
      const multi = actionData.action?.type === 'multi_actions';
      const actions = multi
        ? (actionData.action.data as MultiAction)
        : [actionData.action];
      if (!actions.length) throw new Error('Empty transaction action batch');
      const prepared = await Promise.all(
        actions.map(async (action, index) => {
          const data = parseAction({
            type: 'transaction',
            data: action,
            balanceChange: response.balance_change,
            tx: simulatedTx,
            preExecVersion: response.pre_exec_version,
            gasUsed: response.gas.gas_used,
            sender: simulatedTx.from,
          });
          const previous = preparedActionsRef.current?.actions[index];
          if (previous && isEqual(previous.data, data)) return previous;

          // A retry reuses the decoded call and its contract/account metadata.
          // A calldata edit starts a new explain and clears preparedActionsRef.
          const requireData = previous
            ? previous.requireData
            : await fetchActionRequiredData(
                await getActionRequiredDataOptions(data, index)
              );
          const ctx = await formatSecurityEngineContext({
            type: 'transaction',
            actionData: data,
            requireData,
            chainId: chain.serverId,
            isTestnet: isTestnet(chain.serverId),
            provider: { getTimeSpan, hasAddress: wallet.hasAddress },
          });
          return { data, requireData, ctx };
        })
      );
      return { type: multi ? 'multi' : 'single', actions: prepared };
    };

    const [actionData, actions, simulationGas] = await Promise.all([
      parseTxPromise,
      prepareActions(res, {
        ...tx,
        gas: '0x0',
        nonce: explainNonce,
        value: tx.value || '0x0',
      }),
      getSimulationGas(
        res,
        tx,
        !gasLimit || !!(tx.gas && origin === INTERNAL_REQUEST_ORIGIN),
        transferGas,
        preparedBlock
      ),
    ]);

    const approval = await getApproval();
    if (
      explainEpochRef.current !== detailEpoch ||
      !approval ||
      approval.id !== approvalId ||
      approval.data.approvalComponent !== 'SignTx'
    ) {
      return;
    }

    if (shouldSetRecommendNonce) {
      setRecommendNonce(recommendNonce);
    }
    if (updateNonce && !isGnosisAccount && !isCoboArugsAccount) {
      setRealNonce(recommendNonce);
    } // do not overwrite nonce if from === to(cancel transaction)
    applySimulation(res, simulationGas);
    logId.current = actionData.log_id;
    const [firstAction] = actions.actions;
    securityEngineCtx.current =
      actions.type === 'single' ? firstAction.ctx : null;
    setPreparedActions(actions);

    approval.signingTxId &&
      (await wallet.updateSigningTx(approval.signingTxId, {
        rawTx: {
          nonce: updateNonce ? recommendNonce : tx.nonce,
        },
        explain: {
          ...res,
          approvalId: approval.id,
          calcSuccess: !(checkErrors.length > 0),
        },
        action: {
          actionData: firstAction.data,
          requiredData: firstAction.requireData,
        },
      }));

    if (preExecRetryRequest) {
      return { request: preExecRetryRequest, prepareActions };
    }
  };

  const clearPreExecRetry = () => {
    if (preExecRetryTimerRef.current) {
      clearTimeout(preExecRetryTimerRef.current);
      preExecRetryTimerRef.current = null;
    }
  };

  const retryPreExec = useMemoizedFn(
    async (retry: PreExecRetry, epoch: number) => {
      // This render supplied the request fields. An edit may have already
      // advanced the revision even if React hasn't committed its render yet.
      const revision = renderTxRevision;
      const isCurrent = () =>
        explainEpochRef.current === epoch && txRevisionRef.current === revision;
      const isActiveApproval = async () => {
        const approval = await getApproval();
        return (
          !!approval &&
          approval.id === approvalId &&
          approval.data.approvalComponent === 'SignTx'
        );
      };
      if (!(await isActiveApproval()) || explainEpochRef.current !== epoch)
        return true;
      if (!isCurrent()) return false;

      const { request } = retry;
      const nonce = realNonce || request.tx.nonce;
      const retryTx = {
        ...tx,
        gas: manuallyChangeGasLimit ? gasLimit : request.tx.gas,
      };
      // Earlier transactions can confirm without changing the selected nonce.
      // Use it only as the upper bound for the latest local pending history.
      const pendingTxList = await getPendingTxs({
        recommendNonce: nonce,
        wallet,
        address: request.address,
        chainId,
        scope: pendingTxScope,
      });
      if (!isCurrent()) return false;
      const nextRequest = buildPreExecTxRequest({
        tx: retryTx,
        nonce,
        origin: request.origin,
        address: request.address,
        updateNonce,
        pendingTxList,
        delegateCall: request.delegate_call,
      });
      const res = await wallet.openapi.preExecTx(nextRequest);
      if (!res.pre_exec.success || !isCurrent()) return false;
      const [actions, simulationGas] = await Promise.all([
        retry.prepareActions(res, { ...nextRequest.tx, gas: '0x0' }),
        // A failed retry should not start another RPC on every timer tick.
        getSimulationGas(
          res,
          nextRequest.tx,
          !manuallyChangeGasLimit,
          prepareTransferGas(nextRequest.tx, (data) =>
            wallet.requestETHRpc<string>(data, chain.serverId)
          )
        ),
      ]);
      if (!(await isActiveApproval()) || explainEpochRef.current !== epoch)
        return true;
      if (!isCurrent()) return false;

      // Only simulation-derived action data can change for this calldata. Keep
      // existing risk acknowledgements when the inputs to the action view match.
      if (!isEqual(actions, preparedActionsRef.current)) {
        invalidateSecurity();
        securityEngineCtx.current =
          actions.type === 'single' ? actions.actions[0].ctx : null;
        setPreparedActions(actions);
      }
      // Rechecking affordability may update warnings, but must not switch the
      // transaction's fee level or payment method when the estimate changes.
      refreshedPreExecEpochRef.current = epoch;
      txRevisionRef.current += 1;
      applySimulation(res, simulationGas);
      return true;
    }
  );

  const schedulePreExecRetry = (retry: PreExecRetry, epoch: number) => {
    clearPreExecRetry();
    preExecRetryTimerRef.current = setTimeout(async () => {
      preExecRetryTimerRef.current = null;
      if (explainEpochRef.current !== epoch) return;
      const done = await retryPreExec(retry, epoch).catch(() => false);
      if (!done && explainEpochRef.current === epoch) {
        schedulePreExecRetry(retry, epoch);
      }
    }, PRE_EXEC_RETRY_INTERVAL);
  };

  const explain = async () => {
    const detailEpoch = ++explainEpochRef.current;
    clearPreExecRetry();
    invalidateSecurity();
    setIsReady(false);
    try {
      const retry = await explainTx(currentAccount.address, detailEpoch);
      if (explainEpochRef.current !== detailEpoch) return;
      setIsReady(true);
      if (retry) schedulePreExecRetry(retry, detailEpoch);
    } catch (e: any) {
      if (explainEpochRef.current !== detailEpoch) return;
      Modal.error({
        title: 'Error',
        content: e.message || JSON.stringify(e),
        className: 'modal-support-darkmode',
      });
      Sentry.captureException(e);
    }
  };

  const canSubmitCurrentApproval = async () => {
    if (!isCurrentSecurityEvaluation()) return false;
    const approval = await getApproval();
    return (
      !!approval &&
      approval.id === approvalId &&
      approval.data.approvalComponent === 'SignTx' &&
      isCurrentSecurityEvaluation()
    );
  };

  const handleGnosisConfirm = async (account: Account) => {
    if (!safeInfo) return;
    setGnosisFooterBarVisible(true);
    setCurrentGnosisAdmin(account);
  };
  const handleGnosisSign = async () => {
    if (!(await canSubmitCurrentApproval())) return;
    const account = currentGnosisAdmin;
    if (!safeInfo || !account) {
      return;
    }
    if (activeApprovalPopup()) {
      return;
    }

    if (account?.type === KEYRING_TYPE.HdKeyring) {
      await invokeEnterPassphrase(account.address);
    }

    let transactionHash = params.data[0].safeTxHash as string | undefined;
    if (!isViewGnosisSafe) {
      const transactionParams: any = {
        from: tx.from,
        to: tx.to,
        data: tx.data,
        value: tx.value,
        safeTxGas: safeTxGas,
        operation: getSafeOperation(params.data[0].operation),
      };
      transactionParams.nonce = realNonce;
      transactionHash = await wallet.buildGnosisTransaction(
        tx.from,
        account,
        transactionParams,
        safeInfo.version,
        chain.network
      );
    }
    if (!transactionHash) {
      throw new Error('Failed to determine the Safe transaction hash');
    }
    const typedData = await wallet.gnosisGenerateTypedData(
      transactionHash,
      approvalId!,
      Number(realNonce)
    );
    if (!typedData) {
      throw new Error('Failed to generate typed data');
    }
    // The stored proposal hash alone cannot detect a change to the preview.
    if (
      isViewGnosisSafe &&
      (typeof tx.data !== 'string' ||
        typeof typedData.message?.data !== 'string' ||
        tx.data.toLowerCase() !== typedData.message.data.toLowerCase())
    ) {
      throw new Error('The Safe proposal changed. Please review it again.');
    }

    if (!(await canSubmitCurrentApproval())) return;
    const signingOperation = createSigningOperation({
      id: approvalId!,
      origin,
      account,
      method: 'eth_signTypedData_v4',
      params: [account.address, JSON.stringify(typedData)],
    });
    if (WaitingSignMessageComponent[account.type]) {
      wallet.signTypedDataWithUI(
        account.type,
        account.address,
        typedData as any,
        {
          brandName: account.brandName,
          version: 'V4',
          sourceApprovalId: approvalId,
          approvalComponent: WaitingSignMessageComponent[account.type],
          signingOperation,
        }
      );
      if (isSend) {
        wallet.clearPageStateCache();
      }
      resolveApproval({
        uiRequestComponent: WaitingSignMessageComponent[account.type],
        type: account.type,
        address: account.address,
        data: [account.address, JSON.stringify(typedData)],
        isGnosis: true,
        sourceApprovalId: approvalId,
        safeTxHash: transactionHash,
        signingOperation,
        account: account,
        $account: account,
        extra: {
          popupProps: {
            styles: { mask: { backgroundColor: 'transparent' } },
          },
        },
      });
    } else {
      throw new Error('Unsupported Safe signer');
    }
    return;
  };

  const { loading: isSubmittingGnosis, runAsync: runHandleGnosisSign } =
    useRequest(handleGnosisSign, {
      manual: true,
      onError: (error) => {
        message.error({
          content: error.message,
          className: 'modal-support-darkmode',
        });
      },
    });
  // The footer drops the promise; a real failure still rejects unhandled.
  const handleGnosisSubmit = useMemoizedFn(() => {
    runHandleGnosisSign().catch(ignoreCancelledError);
  });

  const handleCoboArugsConfirm = async (account: Account) => {
    if (!coboArgusInfo || !(await canSubmitCurrentApproval())) return;

    let newTx;

    try {
      newTx = await wallet.coboSafeBuildTransaction({
        tx: {
          ...tx,
        },
        chainServerId: coboArgusInfo.networkId,
        coboSafeAddress: coboArgusInfo.safeModuleAddress,
        account,
      });
    } catch (e) {
      wallet.coboSafeResetCurrentAccount();
      let content = e.message || JSON.stringify(e);
      if (content.includes('E48')) {
        content = t('page.signTx.coboSafeNotPermission');
      }
      Modal.error({
        title: 'Error',
        content,
      });
      Sentry.captureException(e);
      return;
    }

    const approval = await getApproval();
    if (
      !approval ||
      approval.id !== approvalId ||
      approval.data.approvalComponent !== 'SignTx' ||
      !isCurrentSecurityEvaluation()
    ) {
      if (!approval || approval.id === approvalId) {
        const current = await wallet.getCurrentAccount();
        if (
          current?.address === account.address &&
          current.type === account.type
        ) {
          await wallet.coboSafeResetCurrentAccount();
        }
      }
      return;
    }

    wallet.sendRequest({
      $ctx: params.$ctx,
      method: 'eth_sendTransaction',
      params: [
        {
          gas: tx.gas,
          gasPrice: tx.gasPrice,
          chainId: tx.chainId,
          ...newTx,
          isCoboSafe: true,
        },
      ],
    });
    resolveApproval({
      ...tx,
      nonce: realNonce || tx.nonce,
      gas: gasLimit,
      isSend,
      traceId: txDetail?.trace_id,
      signingTxId: approval.signingTxId,
      pushType: pushInfo.type,
      lowGasDeadline: pushInfo.lowGasDeadline,
      reqId,
      logId: logId.current,
    });
    wallet.clearPageStateCache();
  };

  const { activeApprovalPopup } = useCommonPopupView();
  const invokeEnterPassphrase = useEnterPassphraseModal('address');
  const handleAllow = async () => {
    if (!selectedGas || !(await canSubmitCurrentApproval())) return;

    if (activeApprovalPopup()) {
      return;
    }

    if (currentAccount?.type === KEYRING_TYPE.HdKeyring) {
      await invokeEnterPassphrase(currentAccount.address);
    }

    try {
      validateGasPriceRange(tx);
    } catch (e) {
      Modal.error({
        title: 'Error',
        content: e.message || JSON.stringify(e),
      });
      Sentry.captureException(e);
      return;
    }

    const selected: ChainGas = {
      lastTimeSelect: selectedGas.level === 'custom' ? 'gasPrice' : 'gasLevel',
    };
    if (selectedGas.level === 'custom') {
      if (support1559) {
        selected.gasPrice = parseInt(tx.maxFeePerGas!);
        selected.maxPriorityFee = Math.round(maxPriorityFee);
      } else {
        selected.gasPrice = parseInt(tx.gasPrice!);
        selected.maxPriorityFee = null;
      }
    } else {
      selected.gasLevel = selectedGas.level;
    }
    if (!isSpeedUp && !isCancel && !isSwap) {
      await wallet.updateLastTimeGasSelection(chainId, selected);
    }
    const tempoTx = tx as TxWithTempoExtras<Tx>;
    const shouldUseTempoCallsForGasAccount =
      effectiveGasMethod === 'gasAccount' &&
      isTempoChain(chain.serverId) &&
      (currentAccount.type === KEYRING_TYPE.SimpleKeyring ||
        currentAccount.type === KEYRING_TYPE.HdKeyring);
    const transaction: TxWithTempoExtras<Tx> = {
      from: tempoTx.from,
      to: tempoTx.to,
      data: tempoTx.data,
      nonce: tempoTx.nonce,
      value: tempoTx.value,
      chainId: tempoTx.chainId,
      gas: '',
      type: tempoTx.type,
      calls: tempoTx.calls,
      feeToken: tempoTx.feeToken,
      feePayer: tempoTx.feePayer,
      feePayerSignature:
        tempoTx.feePayerSignature === null
          ? undefined
          : tempoTx.feePayerSignature,
      nonceKey: tempoTx.nonceKey,
      keyAuthorization: tempoTx.keyAuthorization,
      validBefore: tempoTx.validBefore,
      validAfter: tempoTx.validAfter,
    };
    const shouldUseTempoTx = shouldUseTempoTransaction({
      tx: transaction as unknown as Record<string, unknown>,
      chainServerId: chain.serverId,
      isGasAccount: shouldUseTempoCallsForGasAccount,
      accountType: currentAccount.type,
    });

    if (support1559) {
      transaction.maxFeePerGas = tx.maxFeePerGas;
      transaction.maxPriorityFeePerGas = intToHex(
        resolve1559MaxPriorityFee(tx.maxFeePerGas, maxPriorityFee)
      );
    } else {
      (transaction as Tx).gasPrice = tx.gasPrice;
    }
    const submitTransaction: TxWithTempoExtras<Tx> = shouldUseTempoTx
      ? (buildTempoTransaction(transaction as any, {
          stripTopLevelData: true,
          feePayer: shouldUseTempoCallsForGasAccount,
        }) as any)
      : transaction;
    if (!shouldUseTempoTx) {
      delete submitTransaction.calls;
      delete submitTransaction.feePayer;
      delete submitTransaction.feePayerSignature;
      delete submitTransaction.nonceKey;
      delete submitTransaction.keyAuthorization;
      delete submitTransaction.validBefore;
      delete submitTransaction.validAfter;
    }
    const approval = await getApproval();
    if (
      !approval ||
      approval.id !== approvalId ||
      approval.data.approvalComponent !== 'SignTx' ||
      !isCurrentSecurityEvaluation()
    )
      return;

    approval.signingTxId &&
      (await wallet.updateSigningTx(approval.signingTxId, {
        rawTx: {
          nonce: realNonce || tx.nonce,
        },
        explain: {
          ...txDetail!,
          approvalId: approval.id,
          calcSuccess: !(checkErrors.length > 0),
        },
        action: {
          actionData,
          requiredData: actionRequireData,
        },
      }));

    if (currentAccount?.type && WaitingSignComponent[currentAccount.type]) {
      resolveApproval({
        ...submitTransaction,
        isSend,
        nonce: realNonce || tx.nonce,
        gas: gasLimit,
        uiRequestComponent: WaitingSignComponent[currentAccount.type],
        type: currentAccount.type,
        address: currentAccount.address,
        traceId: txDetail?.trace_id,
        extra: {
          brandName: currentAccount.brandName,
        },
        $account: currentAccount,
        $ctx: params.$ctx,
        signingTxId: approval.signingTxId,
        pushType: pushInfo.type,
        lowGasDeadline: pushInfo.lowGasDeadline,
        reqId,
        isGasLess: effectiveGasMethod === 'native' ? useGasLess : false,
        isGasAccount: effectiveGasAccountCanPay,
        logId: logId.current,
        sig,
      });

      return;
    }
    if (isGnosisAccount || isCoboArugsAccount) {
      setDrawerVisible(true);
      return;
    }

    resolveApproval({
      ...submitTransaction,
      nonce: realNonce || tx.nonce,
      gas: gasLimit,
      isSend,
      traceId: txDetail?.trace_id,
      signingTxId: approval.signingTxId,
      pushType: pushInfo.type,
      lowGasDeadline: pushInfo.lowGasDeadline,
      reqId,
      logId: logId.current,
    });
  };

  const handleGasChange = (gas: GasSelectorResponse) => {
    txRevisionRef.current += 1;
    setSelectedGas({
      level: gas.level,
      front_tx_count: gas.front_tx_count,
      estimated_seconds: gas.estimated_seconds,
      base_fee: gas.base_fee,
      price: Math.round(gas.price),
      priority_price: gas.priority_price,
    });
    if (gas.level === 'custom') {
      setGasList(
        (gasList || []).map((item) => {
          if (item.level === 'custom') return gas;
          return item;
        })
      );
    }
    const beforeNonce = realNonce || tx.nonce;
    const afterNonce = intToHex(gas.nonce);
    const gasLimitHex = enable7702
      ? getEIP7702MiniGasLimit(intToHex(gas.gasLimit))
      : intToHex(gas.gasLimit);
    if (support1559) {
      const nextMaxFeePerGas = Math.round(gas.price);
      const nextMaxPriorityFee = resolve1559MaxPriorityFee(
        nextMaxFeePerGas,
        gas.maxPriorityFee
      );

      setTx({
        ...tx,
        maxFeePerGas: intToHex(nextMaxFeePerGas),
        maxPriorityFeePerGas: intToHex(nextMaxPriorityFee),
        gas: gasLimitHex,
        nonce: afterNonce,
      });
      setMaxPriorityFee(nextMaxPriorityFee);
    } else {
      setTx({
        ...tx,
        gasPrice: intToHex(Math.round(gas.price)),
        gas: gasLimitHex,
        nonce: afterNonce,
      });
    }
    setGasLimit(gasLimitHex);
    if (Number(gasLimit) !== new BigNumber(gasLimitHex).toNumber()) {
      setManuallyChangeGasLimit(true);
    }
    if (!isGnosisAccount) {
      setRealNonce(afterNonce);
    } else {
      if (safeInfo && safeInfo.nonce <= gas.nonce) {
        setRealNonce(afterNonce);
      } else {
        safeInfo && setRealNonce(`0x${safeInfo.nonce.toString(16)}`);
      }
    }
    if (beforeNonce !== afterNonce) {
      setNonceChanged(true);
    }
  };

  const handleAdvancedSettingsChange = (gas: AdvancedSettingsResponse) => {
    txRevisionRef.current += 1;
    const beforeNonce = realNonce || tx.nonce;
    const afterNonce = intToHex(gas.nonce);
    const gasLimitHex = enable7702
      ? getEIP7702MiniGasLimit(intToHex(gas.gasLimit))
      : intToHex(gas.gasLimit);
    setTx((prev) => ({ ...prev, gas: gasLimitHex, nonce: afterNonce }));
    setGasLimit(gasLimitHex);
    if (gas.gasLimitEdited || Number(gasLimit) !== Number(gasLimitHex)) {
      setManuallyChangeGasLimit(true);
    }
    if (!isGnosisAccount) {
      setRealNonce(afterNonce);
    } else {
      if (safeInfo && safeInfo.nonce <= gas.nonce) {
        setRealNonce(afterNonce);
      } else {
        safeInfo && setRealNonce(`0x${safeInfo.nonce.toString(16)}`);
      }
    }
    if (beforeNonce !== afterNonce) {
      setNonceChanged(true);
    }
  };

  const handleCancel = () => {
    explainEpochRef.current += 1;
    invalidateSecurity();
    rejectApproval('User rejected the request.');
  };

  const handleDrawerCancel = () => {
    setDrawerVisible(false);
  };

  // A queued Safe proposal already has a fixed hash. Its actions are read-only.
  const handleTxChange = isViewGnosisSafe
    ? undefined
    : (obj: Record<string, any>) => {
        // The background preparation describes the original calldata.
        preparationGasReadyRef.current = false;
        explainEpochRef.current += 1;
        invalidateSecurity();
        setIsReady(false);
        setTx({
          ...tx,
          ...obj,
        });
        // trigger explain
        setUpdateId((id) => id + 1);
      };

  const loadGasMarket = async (
    chain: Chain,
    custom?: number
  ): Promise<GasLevel[]> => {
    const list = await wallet.gasMarketV2({
      chain,
      customGas: custom && custom > 0 ? custom : undefined,
      tx,
    });
    setGasList(list);
    return list;
  };

  const loadGasMedian = useMemoizedFn(() => {
    if (gasPriceMedian !== null || gasPriceMedianRequestRef.current) {
      return;
    }
    gasPriceMedianRequestRef.current = wallet.openapi
      .gasPriceStats(chain.serverId)
      .then(({ median }) => {
        setGasPriceMedian(median);
      })
      .catch(() => undefined)
      .finally(() => {
        gasPriceMedianRequestRef.current = null;
      });
  });

  const checkCanProcess = async () => {
    if (currentAccount.type === KEYRING_TYPE.WatchAddressKeyring) {
      setCanProcess(false);
      setCantProcessReason(
        <div>{t('page.signTx.canOnlyUseImportedAddress')}</div>
      );
      return;
    }
    if (currentAccount.type !== KEYRING_TYPE.GnosisKeyring && !isGnosis) {
      return;
    }
    const networkIds = await wallet.getGnosisNetworkIds(currentAccount.address);
    const site = chainId
      ? undefined
      : await wallet.getConnectedSite(params.session.origin);
    const gnosisChainId = chainId || (site && findChainByEnum(site.chain)?.id);
    if (!gnosisChainId || !networkIds.includes(gnosisChainId.toString())) {
      setCanProcess(false);
      setCantProcessReason(
        <div className="flex items-center gap-6">
          <img src={IconGnosis} alt="" className="w-[24px] shrink-0" />
          {t('page.signTx.multiSigChainNotMatch')}
        </div>
      );
    }
  };

  const checkGasLessStatus = async () => {
    const sendUsdValue =
      txDetail?.balance_change.send_token_list?.reduce((sum, item) => {
        return new BigNumber(item.raw_amount || 0)
          .div(10 ** item.decimals)
          .times(item.price || 0)
          .plus(sum);
      }, new BigNumber(0)) || new BigNumber(0);
    const receiveUsdValue =
      txDetail?.balance_change?.receive_token_list.reduce((sum, item) => {
        return new BigNumber(item.raw_amount || 0)
          .div(10 ** item.decimals)
          .times(item.price || 0)
          .plus(sum);
      }, new BigNumber(0)) || new BigNumber(0);
    try {
      setGasLessLoading(true);
      const res = await wallet.openapi.gasLessTxCheck({
        tx: {
          ...tx,
          nonce: realNonce || tx.nonce,
          gasPrice: tx.gasPrice || tx.maxFeePerGas,
          gas: gasLimit,
        },
        usdValue: Math.max(sendUsdValue.toNumber(), receiveUsdValue.toNumber()),
        preExecSuccess: txDetail?.pre_exec.success || false,
        gasUsed: txDetail?.gas?.gas_used || 0,
      });
      setCanUseGasLess(res.is_gasless);
      setGasLessFailedReason(res.desc);
      setGasLessLoading(false);
      setIsFirstGasLessLoading(false);
      if (res.is_gasless && res?.promotion?.config) {
        setGasLessConfig(
          res.promotion.id === '0ca5aaa5f0c9217e6f45fe1d109c24fb'
            ? {
                ...res.promotion.config,
                dark_color: '',
                theme_color: '',
              }
            : res?.promotion?.config
        );
      }
    } catch (error) {
      console.error('gasLessTxCheck error', error);
      setCanUseGasLess(false);
      setGasLessConfig(undefined);
      setGasLessLoading(false);
      setIsFirstGasLessLoading(false);
    }
  };

  const getSafeInfo = async () => {
    const networkId = '' + chainId;
    let safeInfo: BasicSafeInfo | null = null;
    try {
      safeInfo = await wallet.getBasicSafeInfo({
        address: currentAccount.address,
        networkId,
      });
    } catch (e) {
      let networkIds: string[] = [];
      try {
        networkIds = await wallet.getGnosisNetworkIds(currentAccount.address);
      } catch (e) {
        console.error(e);
      }
      if (!networkIds.includes(networkId)) {
        throw new Error(
          t('page.signTx.safeAddressNotSupportChain', [chain.name])
        );
      } else {
        throw e;
      }
    }
    try {
      const pendingTxs = await wallet.getSafePendingTransactions(
        currentAccount.address,
        networkId,
        safeInfo.nonce
      );
      const maxNonceTx = maxBy(pendingTxs.results, (item) =>
        Number(item.nonce)
      );
      let recommendSafeNonce = maxNonceTx
        ? Number(maxNonceTx.nonce) + 1
        : safeInfo.nonce;
      setSafeInfo(safeInfo);
      setRecommendNonce(`0x${recommendSafeNonce.toString(16)}`);

      if (
        tx.nonce !== undefined &&
        tx.nonce !== null &&
        Number(tx.nonce || '0') >= safeInfo.nonce &&
        origin === INTERNAL_REQUEST_ORIGIN
      ) {
        recommendSafeNonce = Number(tx.nonce || '0');
        setRecommendNonce(tx.nonce || '0x0');
      }
      if (Number(tx.nonce || 0) < safeInfo.nonce) {
        setTx({
          ...tx,
          nonce: `0x${recommendSafeNonce.toString(16)}`,
        });
        setRealNonce(`0x${recommendSafeNonce.toString(16)}`);
      } else {
        setRealNonce(`0x${Number(tx.nonce).toString(16)}`);
      }
      if (tx.nonce === undefined || tx.nonce === null) {
        setTx({
          ...tx,
          nonce: `0x${recommendSafeNonce.toString(16)}`,
        });
        setRealNonce(`0x${recommendSafeNonce.toString(16)}`);
      }
    } catch (e) {
      throw new Error(t('page.signTx.safeServiceNotAvailable'));
    }
  };

  const getCoboDelegates = async () => {
    const accountDetail = await wallet.coboSafeGetAccountDetail(
      currentAccount.address
    );
    if (!accountDetail) {
      return;
    }
    const delegates = await wallet.coboSafeGetAllDelegates({
      coboSafeAddress: accountDetail.safeModuleAddress,
      chainServerId: chain.serverId,
    });
    setCoboArgusInfo({
      ...accountDetail,
      delegates,
    });
  };

  const handleIgnoreAllRules = () => {
    if (!isSecurityReady) return;
    securityEngine.processAllRules([
      ...currentTx.processedRules,
      ...securityGate.pendingRuleKeys,
    ]);
  };

  const handleIgnoreRule = (id: string) => {
    securityEngine.processRule(id, currentTx.ruleDrawer.selectRule?.scope);
    securityEngine.closeRuleDrawer();
  };

  const handleUndoIgnore = (id: string) => {
    securityEngine.unProcessRule(id, currentTx.ruleDrawer.selectRule?.scope);
    securityEngine.closeRuleDrawer();
  };

  const handleRuleEnableStatusChange = async (id: string, value: boolean) => {
    securityEngine.unProcessRule(id, currentTx.ruleDrawer.selectRule?.scope);
    await wallet.ruleEnableStatusChange(id, value);
    securityEngine.init();
  };

  const handleRuleDrawerClose = (update: boolean) => {
    if (update) {
      executeSecurityEngine();
    }
    securityEngine.closeRuleDrawer();
  };

  const { run: reportLogId } = useDebounceFn(
    (rules) => {
      wallet.openapi.postActionLog({
        id: logId.current,
        type: 'tx',
        rules,
      });
    },
    { wait: 1000 }
  );

  const checkBlockedAddress = useMemoizedFn(async () => {
    try {
      // Goes through the background cache, so the sign-time check in
      // ethSendTransaction reuses these lookups instead of asking again.
      if (await wallet.hasBlockedAddress([tx.from, tx.to])) {
        Modal.error({
          title: t('page.sendToken.blockedTransaction'),
          content: t('page.sendToken.blockedTransactionContent'),
          okText: t('page.sendToken.blockedTransactionCancelText'),
          onCancel: async () => {
            await wallet.clearPageStateCache();
            rejectApproval('User rejected the request.');
          },
          onOk: async () => {
            await wallet.clearPageStateCache();
            rejectApproval('User rejected the request.');
          },
        });
      }
    } catch (e) {
      // NOTHING
    }
  });

  const syncTempoGasTokenState = useMemoizedFn((token: TokenItem) => {
    const tokenId = token.id;
    setGasToken({
      tokenId,
      symbol: token.display_symbol || token.symbol,
      decimals: token.decimals || 18,
      logoUrl: token.logo_url,
    });
    setNativeTokenBalance(
      new BigNumber(token.raw_amount_hex_str || 0).toFixed(0)
    );
  });

  const handleSelectTempoGasToken = useMemoizedFn((token: TokenItem) => {
    txRevisionRef.current += 1;
    const tokenId = token.id;
    syncTempoGasTokenState(token);
    setTempoPreferredFeeTokenId(tokenId);
    setTx((prev) => ({
      ...prev,
      feeToken: tokenId,
    }));
  });

  const init = async () => {
    const isGnosisAccountType =
      currentAccount.type === KEYRING_TYPE.GnosisKeyring;
    const isCoboArgusAccountType =
      currentAccount.type === KEYRING_TYPE.CoboArgusKeyring;
    const syncDefaultRPCPromise = wallet.syncDefaultRPC().catch((error) => {
      console.error('before submit sync default rpc error', error);
    });
    if (
      !(tx.gas && origin === INTERNAL_REQUEST_ORIGIN) &&
      !gasLimit &&
      (!isHyperEvmChain(chainId) ||
        isGnosisAccountType ||
        isCoboArgusAccountType)
    ) {
      preparedBlockPromiseRef.current =
        syncDefaultRPCPromise.then(loadLatestBlock);
    }
    const hasCustomRPCResultPromise = wallet.hasCustomRPC(chain.enum).then(
      (value) => {
        setNoCustomRPC(!value);
        if (value) {
          setGasLessFailedReason(
            t('page.signFooterBar.gasless.customRpcUnavailableTip')
          );
        }
        return { value };
      },
      (error) => ({ error })
    );
    securityEngine.init();
    securityEngine.resetCurrentTx();
    checkBlockedAddress();
    if (
      !isGnosisAccountType &&
      !isCoboArgusAccountType &&
      !signTxPreparationId
    ) {
      recommendNoncePromiseRef.current = wallet.getRecommendNonce({
        from: tx.from,
        chainId,
        nonceKey: (tx as TxWithTempoExtras<Tx>).nonceKey as
          | string
          | number
          | bigint
          | undefined,
        scope: pendingTxScope,
      });
    }
    const is1559 =
      support1559 &&
      SUPPORT_1559_KEYRING_TYPE.includes(currentAccount.type as any);
    const preparationGasPromise = signTxPreparationId
      ? wallet.getSignTxPreparationGas(signTxPreparationId).catch(() => null)
      : Promise.resolve(null);
    const loadInitialGasSelection = () =>
      preparationGasPromise.then(async (prepared) => {
        if (prepared) {
          preparationGasReadyRef.current = true;
          return prepared;
        }
        const lastTimeGas = await wallet.getLastTimeGasSelection(chainId);
        return prepareInitialGasSelection({
          tx,
          chainId,
          support1559: is1559,
          enable7702,
          lastTimeGas,
          loadGasMarket: (customGasPrice) =>
            loadGasMarket(chain, customGasPrice),
          isSpeedUp,
          isCancel,
          isSend,
          isSwap,
          isBridge,
        });
      });
    const loadInitialGasTokenState = async () => {
      try {
        const balanceInfo = await getGasTokenBalance({
          wallet,
          chainId,
          address: currentAccount.address,
        });

        setNativeTokenBalance(balanceInfo.rawBalance);
        setGasToken(balanceInfo.token);
        if (isTempoChain(chain.serverId)) {
          const {
            options,
            currentFeeTokenId,
            hasUserFeeTokenPreference,
            preferredTokenId,
            selectedOption,
          } = await loadTempoFeeTokenOptionsState({
            wallet,
            userAddress: currentAccount.address,
            chainServerId: chain.serverId,
            tokenList: cachedTokenItems,
            txFeeToken: (tx as TxWithTempoExtras<Tx>).feeToken as
              | string
              | undefined,
            maxGasCostRawAmount: gasExplainResponse.maxGasCostRawAmount,
            maxGasCostRawAmountDecimals: gasToken.decimals || 18,
            maxGasCostRawAmountIn18: calcTempoMaxGasCostRawAmountIn18([tx]),
          });
          tempoHasUserFeeTokenPreferenceRef.current = hasUserFeeTokenPreference;
          setTempoCurrentFeeTokenId(currentFeeTokenId);
          setTempoPreferredFeeTokenId(preferredTokenId);
          setTempoGasTokenLoading(true);
          setTempoGasTokenList(options);
          if (selectedOption) {
            syncTempoGasTokenState(selectedOption);
          }
        }
      } catch (e) {
        const hasCustomRPCResult = await hasCustomRPCResultPromise;
        if ('error' in hasCustomRPCResult) {
          throw hasCustomRPCResult.error;
        }
        if (hasCustomRPCResult.value) {
          triggerCustomRPCErrorModal();
        }
      } finally {
        setTempoGasTokenLoading(false);
      }
    };
    try {
      setIsLedger(currentAccount?.type === KEYRING_CLASS.HARDWARE.LEDGER);
      setIsHardware(
        !!Object.values(HARDWARE_KEYRING_TYPES).find(
          (item) => item.type === currentAccount.type
        )
      );
      const initialGasSelectionResultPromise = settle(
        loadInitialGasSelection()
      );
      let accountInitPromise = Promise.resolve();
      if (isGnosisAccountType) {
        setIsGnosisAccount(true);
        accountInitPromise = getSafeInfo();
      } else if (isCoboArgusAccountType) {
        setIsCoboArugsAccount(true);
        accountInitPromise = getCoboDelegates();
      }
      const accountInitResultPromise = settle(accountInitPromise);
      await Promise.all([syncDefaultRPCPromise, loadInitialGasTokenState()]);

      const accountInitResult = await accountInitResultPromise;
      if ('error' in accountInitResult) {
        throw accountInitResult.error;
      }
      checkCanProcess();

      const initialGasSelection = await initialGasSelectionResultPromise.then(
        (result) => {
          if ('error' in result) {
            throw result.error;
          }
          return result.value;
        }
      );
      const { gasList, gas, fee, tx: selectedTx } = initialGasSelection;
      setGasList(gasList);

      setMaxPriorityFee(fee);

      setSelectedGas(gas);
      setSupport1559(is1559);
      // Prepared path: adopt the tx the background pre-executed, so the tx we
      // render and sign is that exact tx rather than a second construction
      // that has to agree with it - a silent disagreement would show the user
      // the asset change of a different transaction. Safe here because
      // rpcFlow skips preparation for Gnosis and CoboArgus, so getSafeInfo /
      // getCoboDelegates never run alongside this init, and every other setTx
      // caller is gated behind isReady.
      //
      // Fallback path: there is no background pre-execution to agree with, so
      // adopting selectedTx buys nothing. Keep transforming the latest tx -
      // getSafeInfo() does run in this init for Gnosis and fixes a missing or
      // stale Safe nonce through setTx, and overwriting that would leave
      // pre-exec simulating the old nonce while the signature uses realNonce.
      setTx((prev) =>
        preparationGasReadyRef.current
          ? selectedTx
          : (applySelectedGasToTx({
              tx: prev,
              gasPrice: intToHex(gas.price),
              support1559: is1559,
              enable7702: is7702Tx(prev as any),
            }) as any)
      );
      setInited(true);
    } catch (e) {
      Modal.error({
        className: 'modal-support-darkmode',
        title: 'Error',
        content: e.message || JSON.stringify(e),
      });
      Sentry.captureException(e);
    }
  };

  const handleIsGnosisAccountChange = async () => {
    if (!isViewGnosisSafe) {
      await wallet.clearGnosisTransaction();
    }
    // if (SELF_HOST_SAFE_NETWORKS.includes(chainId.toString())) {
    //   const hasConfirmed = await wallet.hasConfirmSafeSelfHost(
    //     chainId.toString()
    //   );
    //   const sigs = await wallet.getGnosisTransactionSignatures();
    //   const isNewTx = sigs.length <= 0;
    //   if (isNewTx && !hasConfirmed) {
    //     Modal.info({
    //       closable: false,
    //       centered: true,
    //       width: 320,
    //       className: 'modal-support-darkmode external-link-alert-modal',
    //       title: t('page.signTx.safeTx.selfHostConfirm.title'),

    //       content: (
    //         <Trans i18nKey={'page.signTx.safeTx.selfHostConfirm.content'} />
    //       ),
    //       okText: t('page.signTx.safeTx.selfHostConfirm.button'),
    //       okButtonProps: {
    //         className: 'w-full',
    //       },
    //       cancelText: null,
    //       onOk() {
    //         wallet.setConfirmSafeSelfHost(chainId.toString());
    //       },
    //       onCancel() {
    //         wallet.setConfirmSafeSelfHost(chainId.toString());
    //       },
    //     });
    //   }
    // }
  };

  useEffect(() => {
    init();
  }, []);

  useEffect(() => {
    if (!isTempoChain(chain.serverId)) return;
    if (!currentAccount?.address) return;

    let mounted = true;
    const cachedOptions = listTempoFeeTokenOptionsFromCache({
      tokenList: cachedTokenItems,
      chainServerId: chain.serverId,
      maxGasCostRawAmount: gasExplainResponse.maxGasCostRawAmount,
      maxGasCostRawAmountDecimals: gasToken.decimals || 18,
      maxGasCostRawAmountIn18: calcTempoMaxGasCostRawAmountIn18([tx]),
    });
    if (cachedOptions.length) {
      setTempoGasTokenList(cachedOptions);
    }
    loadTempoFeeTokenOptionsState({
      wallet,
      userAddress: currentAccount.address,
      chainServerId: chain.serverId,
      tokenList: cachedTokenItems,
      txFeeToken: (tx as TxWithTempoExtras<Tx>).feeToken as string | undefined,
      currentFeeTokenId: tempoCurrentFeeTokenId,
      hasUserFeeTokenPreference: tempoCurrentFeeTokenId
        ? tempoHasUserFeeTokenPreferenceRef.current
        : undefined,
      maxGasCostRawAmount: gasExplainResponse.maxGasCostRawAmount,
      maxGasCostRawAmountDecimals: gasToken.decimals || 18,
      maxGasCostRawAmountIn18: calcTempoMaxGasCostRawAmountIn18([tx]),
    }).then(
      ({
        options,
        currentFeeTokenId,
        hasUserFeeTokenPreference,
        preferredTokenId,
        selectedOption,
      }) => {
        if (!mounted) return;
        tempoHasUserFeeTokenPreferenceRef.current = hasUserFeeTokenPreference;
        setTempoCurrentFeeTokenId(currentFeeTokenId);
        setTempoPreferredFeeTokenId(preferredTokenId);
        setTempoGasTokenList(options);
        if (
          selectedOption &&
          gasToken.tokenId.toLowerCase() !== selectedOption.id.toLowerCase()
        ) {
          syncTempoGasTokenState(selectedOption);
        }
      }
    );

    return () => {
      mounted = false;
    };
  }, [
    wallet,
    chain.serverId,
    currentAccount?.address,
    cachedTokenItems,
    gasExplainResponse.maxGasCostRawAmount,
    gasToken.decimals,
    tempoCurrentFeeTokenId,
    tx,
    handleSelectTempoGasToken,
  ]);

  useEffect(() => {
    if (isReady && !hasResetScrollOnReady.current) {
      if (scrollRef.current && scrollRef.current.scrollTop > 0) {
        scrollRef.current && (scrollRef.current.scrollTop = 0);
      }
      hasResetScrollOnReady.current = true;
    }
  }, [isReady]);

  useEffect(() => {
    if (
      isReady &&
      !gasExplainResponse.isExplainingGas &&
      !isGnosisAccount &&
      !isCoboArugsAccount
    ) {
      if (isSupportedAddr && noCustomRPC) {
        checkGasLessStatus();
      } else {
        setGasLessLoading(false);
        setIsFirstGasLessLoading(false);
      }
    }
  }, [
    isReady,
    nativeTokenBalance,
    gasLimit,
    tx,
    realNonce,
    txDetail,
    isSupportedAddr,
    noCustomRPC,
    gasExplainResponse,
    isGnosisAccount,
    isCoboArugsAccount,
  ]);

  useEffect(() => {
    if (isGnosisAccount) {
      handleIsGnosisAccountChange();
    }
  }, [isGnosisAccount]);

  useEffect(() => {
    if (!inited) return;
    explain();
  }, [inited, updateId]);

  useEffect(() => {
    if (!preparedActions) return;
    let cancelled = false;
    const version = ++evaluationSequence.current;
    setSecurityEvaluation(null);
    setSecurityError(false);
    securityEngine.resetCurrentTx();
    Promise.all(
      preparedActions.actions.map((action) => executeEngine(action.ctx))
    )
      .then((results) => {
        if (cancelled || evaluationSequence.current !== version) return;
        if (hasActionSecurityError(results)) {
          setSecurityError(true);
          return;
        }
        setSecurityEvaluation({
          prepared: preparedActions,
          rules,
          userData,
          reload: securityReload,
          version,
          results,
        });
      })
      .catch((error) => {
        if (cancelled || evaluationSequence.current !== version) return;
        Sentry.captureException(error);
        setSecurityError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [preparedActions, userData, rules, securityReload]);

  useEffect(
    () => () => {
      explainEpochRef.current += 1;
      clearPreExecRetry();
      evaluationSequence.current += 1;
      canResolveSecurityRef.current = () => false;
    },
    []
  );

  useEffect(() => {
    if (
      logId.current &&
      isReady &&
      isSecurityReady &&
      securityEngineCtx.current
    ) {
      try {
        const keys = Object.keys(securityEngineCtx.current);
        const key: any = keys[0];
        const notTriggeredRules = defaultRules.filter((rule) => {
          return (
            rule.requires.includes(key) &&
            !engineResults.some((item) => item.id === rule.id)
          );
        });
        reportLogId([
          ...notTriggeredRules.map((rule) => ({
            id: rule.id,
            level: null,
          })),
          ...engineResults.map((result) => ({
            id: result.id,
            level: result.level,
          })),
        ]);
      } catch (e) {
        // IGNORE
      }
    }
  }, [isReady, isSecurityReady, engineResults]);

  useEffect(() => {
    if (scrollRef.current && scrollRefSize) {
      const avaliableHeight =
        scrollRef.current.scrollHeight - scrollRefSize.height;
      if (avaliableHeight <= 0) {
        setFooterShowShadow(false);
      } else {
        setFooterShowShadow(avaliableHeight - 20 > (scrollInfo?.top ?? 0));
      }
    }
  }, [scrollInfo, scrollRefSize]);

  return (
    <SecurityEngineScopeProvider scope={securityGroups[0]?.scope}>
      <div
        className={clsx('approval-tx', {
          'pre-process-failed': !preprocessSuccess,
        })}
        ref={scrollRef}
      >
        {txDetail && (
          <>
            {securityError ? (
              <div className="py-24 text-center text-r-neutral-body">
                <p>{t('global.failed')}</p>
                <button
                  type="button"
                  className="mt-8 text-r-blue-default"
                  onClick={executeSecurityEngine}
                >
                  {t('global.refresh')}
                </button>
              </div>
            ) : (
              <TxTypeComponent
                account={currentAccount}
                isReady={isReady && isSecurityReady}
                keepActionEditors={isReady}
                actionData={actionData}
                actionRequireData={actionRequireData}
                chain={chain}
                txDetail={txDetail}
                raw={{
                  ...tx,
                  nonce: realNonce || tx.nonce,
                  gas: gasLimit!,
                }}
                onChange={handleTxChange}
                isSpeedUp={isSpeedUp}
                engineResults={engineResults}
                origin={origin}
                originLogo={params.session.icon}
                multiAction={
                  isMultiActions
                    ? {
                        actionList: multiActionList,
                        requireDataList: multiActionRequireDataList,
                        engineResultList: multiActionEngineResultList,
                        securityScopes: securityGroups.map(
                          (group) => group.scope
                        ),
                      }
                    : undefined
                }
              />
            )}

            {isGnosisAccount && isReady && (
              <SafeNonceSelector
                account={currentAccount}
                disabled={isViewGnosisSafe}
                isReady={isReady}
                chainId={chainId}
                value={realNonce}
                safeInfo={safeInfo}
                onChange={(v) => {
                  if (v === realNonce && nonceChanged) return;
                  txRevisionRef.current += 1;
                  setRealNonce(v);
                  setNonceChanged(true);
                }}
              />
            )}
          </>
        )}
        {!isGnosisAccount &&
        !isCoboArugsAccount &&
        swapPreferMEVGuarded &&
        isReady ? (
          <BroadcastMode
            account={currentAccount}
            chain={chain.enum}
            value={pushInfo}
            isCancel={isCancel}
            isSpeedUp={isSpeedUp}
            isGasTopUp={isGasTopUp}
            onChange={(value) => {
              setPushInfo(value);
            }}
          />
        ) : null}

        {!isGnosisAccount && !isCoboArugsAccount && txDetail && isReady ? (
          <SignAdvancedSettings
            minimumGasLimit={gasLimitFloor(tx, recommendGasLimit)}
            disabled={isGnosisAccount || isCoboArugsAccount}
            isReady={isReady}
            gasLimit={gasLimit}
            recommendGasLimit={recommendGasLimit}
            recommendNonce={recommendNonce}
            onChange={handleAdvancedSettingsChange}
            nonce={realNonce || tx.nonce}
            disableNonce={isSpeedUp || isCancel}
            manuallyChangeGasLimit={manuallyChangeGasLimit}
          />
        ) : null}

        {isGnosisAccount && safeInfo && (
          <Drawer
            placement="bottom"
            size="400px"
            rootClassName="gnosis-drawer custom-popup is-support-darkmode"
            open={drawerVisible}
            onClose={() => setDrawerVisible(false)}
            mask={{ closable: true }}
          >
            <GnosisDrawer
              safeInfo={safeInfo}
              onCancel={handleDrawerCancel}
              onConfirm={handleGnosisConfirm}
            />
          </Drawer>
        )}

        {isGnosisAccount && safeInfo && currentGnosisAdmin && (
          <Drawer
            placement="bottom"
            size="fit-content"
            rootClassName="gnosis-footer-bar is-support-darkmode"
            open={gnosisFooterBarVisible}
            onClose={() => setGnosisFooterBarVisible(false)}
            mask={{ closable: true }}
            closable={false}
            styles={{
              body: {
                padding: 0,
              },
            }}
          >
            <FooterBar
              origin={params.session.origin}
              originLogo={params.session.icon}
              chain={chain}
              gnosisAccount={currentGnosisAdmin}
              account={currentGnosisAdmin}
              onCancel={handleCancel}
              securityLevel={securityLevel}
              hasUnProcessSecurityResult={hasUnProcessSecurityResult}
              securityBlocked={securityBlocked}
              onSubmit={handleGnosisSubmit}
              // the tooltip is forced open while disabled; hide it with the drawer
              enableTooltip={
                gnosisFooterBarVisible &&
                currentGnosisAdmin?.type === KEYRING_TYPE.WatchAddressKeyring
              }
              tooltipContent={
                currentGnosisAdmin?.type ===
                KEYRING_TYPE.WatchAddressKeyring ? (
                  <div>{t('page.signTx.canOnlyUseImportedAddress')}</div>
                ) : null
              }
              disabledProcess={
                currentGnosisAdmin?.type === KEYRING_TYPE.WatchAddressKeyring
              }
              isSubmitting={isSubmittingGnosis}
              isTestnet={chain?.isTestnet}
              onIgnoreAllRules={handleIgnoreAllRules}
            />
          </Drawer>
        )}

        {isCoboArugsAccount && coboArgusInfo && (
          <Drawer
            placement="bottom"
            size="260px"
            rootClassName="gnosis-drawer is-support-darkmode"
            open={drawerVisible}
            onClose={() => setDrawerVisible(false)}
            mask={{ closable: true }}
          >
            <CoboDelegatedDrawer
              owners={coboArgusInfo.delegates}
              onCancel={handleDrawerCancel}
              onConfirm={handleCoboArugsConfirm}
              networkId={chain.network}
            />
          </Drawer>
        )}
        <RuleDrawer
          selectRule={currentTx.ruleDrawer.selectRule}
          visible={currentTx.ruleDrawer.visible}
          onIgnore={handleIgnoreRule}
          onUndo={handleUndoIgnore}
          onRuleEnableStatusChange={handleRuleEnableStatusChange}
          onClose={handleRuleDrawerClose}
        />
      </div>
      {txDetail && (
        <>
          <FooterBar
            Header={
              !isGnosisAccount ? (
                <div className="mb-8">
                  <SignMainnetGasSelectorHeader
                    onSignTx
                    preserveManualGasLevel
                    tx={tx}
                    gasAccountCost={gasAccountCost}
                    gasMethod={effectiveGasMethod}
                    onChangeGasMethod={handleManualChangeGasMethod}
                    onAutoChangeGasMethod={handleAutoChangeGasMethod}
                    disableAutoGasLevelSwitch={
                      !!manualGasMethod || hasRefreshedPreExec
                    }
                    noCustomRPC={noCustomRPC}
                    isWalletConnect={
                      currentAccountType === KEYRING_TYPE.WalletConnectKeyring
                    }
                    nativeTokenInsufficient={isGasNotEnough}
                    freeGasAvailable={canUseGasLess}
                    pushType={pushInfo.type}
                    disabled={isGnosisAccount || isCoboArugsAccount}
                    isReady={isReady}
                    gasLimit={gasLimit}
                    noUpdate={isCancel || isSpeedUp}
                    gasList={gasList}
                    selectedGas={selectedGas}
                    selectedMaxPriorityFee={maxPriorityFee}
                    version={txDetail.pre_exec_version}
                    gas={{
                      error: txDetail.gas.error,
                      success: txDetail.gas.success,
                      gasCostUsd: gasExplainResponse.gasCostUsd,
                      gasCostAmount: gasExplainResponse.gasCostAmount,
                    }}
                    gasCalcMethod={gasCalcMethod}
                    recommendGasLimit={recommendGasLimit}
                    recommendNonce={recommendNonce}
                    chainId={chainId}
                    onChange={handleGasChange}
                    nonce={realNonce || tx.nonce}
                    disableNonce={isSpeedUp || isCancel}
                    isSpeedUp={isSpeedUp}
                    isCancel={isCancel}
                    is1559={support1559}
                    isHardware={isHardware}
                    manuallyChangeGasLimit={manuallyChangeGasLimit}
                    errors={checkErrors}
                    engineResults={engineResults}
                    nativeTokenBalance={nativeTokenBalance}
                    gasToken={gasToken}
                    showTempoGasTokenSelector={showTempoGasTokenSelector}
                    tempoGasTokenList={tempoGasTokenList}
                    tempoPreferredFeeTokenId={tempoPreferredFeeTokenId}
                    onSelectTempoGasToken={handleSelectTempoGasToken}
                    tempoGasTokenLoading={tempoGasTokenLoading}
                    checkTxValueInBalance={checkTxValueInBalance}
                    gasPriceMedian={gasPriceMedian}
                    onCustomGasSheetOpen={loadGasMedian}
                    checkGasLevelIsNotEnough={checkGasLevelIsNotEnough}
                  />
                </div>
              ) : null
            }
            isWatchAddr={
              currentAccountType === KEYRING_TYPE.WatchAddressKeyring
            }
            noCustomRPC={noCustomRPC}
            gasMethod={effectiveGasMethod}
            gasAccountCost={gasAccountCost}
            gasAccountCanPay={effectiveGasAccountCanPay}
            canGotoUseGasAccount={canGotoUseGasAccount}
            canDepositUseGasAccount={canDepositUseGasAccount}
            gasAccountAddress={gasAccountAddress}
            preserveApprovalContext={supportedDirectSign(
              currentAccountType || ''
            )}
            isGasAccountLogin={isGasAccountLogin}
            isWalletConnect={
              currentAccountType === KEYRING_TYPE.WalletConnectKeyring
            }
            onChangeGasAccount={handleChangeGasAccount}
            gasLessConfig={gasLessConfig}
            gasLessFailedReason={gasLessFailedReason}
            canUseGasLess={canUseGasLess}
            showGasLess={showGasLess}
            useGasLess={
              (isGasNotEnough || !!gasLessConfig) && canUseGasLess && useGasLess
            }
            isGasNotEnough={isGasNotEnough}
            enableGasLess={() => setUseGasLess(true)}
            hasShadow={footerShowShadow}
            origin={origin}
            originLogo={params.session.icon}
            onOpenGasAccountDeposit={handleOpenGasAccountDeposit}
            disableGasAccountDeposit={
              isGasAccountTopUpFlow ||
              gasAccountDepositVisible ||
              depositFlowActive
            }
            gasTipsApprovalUiStyle
            hasUnProcessSecurityResult={hasUnProcessSecurityResult}
            securityLevel={securityLevel}
            securityBlocked={securityBlocked}
            gnosisAccount={isGnosis ? params.account : undefined}
            account={currentAccount}
            chain={chain}
            isTestnet={chain.isTestnet}
            onCancel={handleCancel}
            onSubmit={() => handleAllow()}
            onIgnoreAllRules={handleIgnoreAllRules}
            enableTooltip={
              // 3001 use gasless tip
              checkErrors && checkErrors?.[0]?.code === 3001
                ? false
                : !canProcess ||
                  !!checkErrors.find((item) => item.level === 'forbidden')
            }
            tooltipContent={
              checkErrors && checkErrors?.[0]?.code === 3001
                ? undefined
                : checkErrors.find((item) => item.level === 'forbidden')
                  ? checkErrors.find((item) => item.level === 'forbidden')!.msg
                  : cantProcessReason
            }
            disabledProcess={
              !isReady ||
              (selectedGas ? selectedGas.price < 0 : true) ||
              (isGnosisAccount ? !safeInfo : false) ||
              (isCoboArugsAccount ? !coboArgusInfo : false) ||
              !canProcess ||
              !!checkErrors.find((item) => item.level === 'forbidden') ||
              securityBlocked ||
              (isGnosisAccount &&
                new BigNumber(realNonce || 0).isLessThan(safeInfo?.nonce || 0))
            }
          />
          <GasAccountDepositPopup
            visible={gasAccountDepositVisible}
            onCancel={() => setGasAccountDepositVisible(false)}
            onWaitDepositResult={handleTopUpWaitResult}
            minDepositPrice={gasAccountCost?.gas_account_cost?.total_cost}
            disableDirectDeposit
          />
        </>
      )}
      <TokenDetailPopup
        token={tokenDetail.selectToken}
        visible={tokenDetail.popupVisible}
        onClose={closeTokenDetailPopup}
        canClickToken={false}
        hideOperationButtons
        variant="add"
        account={currentAccount}
      />
    </SecurityEngineScopeProvider>
  );
};

const SignTxWrap = (props: SignTxProps) => {
  const { params, origin, approvalId } = props;
  const chainId = params?.data?.[0]?.chainId;
  const chain = chainId ? findChain({ id: +chainId }) : undefined;

  if (chain?.isTestnet) {
    return <SignTestnetTx {...props} />;
  }
  // This gate used to be an early return inside SignTx, between its hook calls
  // (rules of hooks). On an unsupported chain it is skipped so SignTx still throws
  // first, as before.
  if (
    chain &&
    shouldBlockEIP7702Tx({
      tx: normalizeTxParams(
        params.data[0],
        !params.session.isFromRabby && origin !== INTERNAL_REQUEST_ORIGIN
      ),
      origin,
      isEIP7702Revoke: params?.$ctx?.eip7702Revoke,
    })
  ) {
    return <EIP7702Warning approvalId={approvalId} />;
  }
  return <SignTx {...props} />;
};

export default SignTxWrap;
