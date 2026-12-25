import { gasLimitFloor } from '@/utils/transferGas';
import {
  Button,
  ConfigProvider,
  DrawerProps,
  Input,
  InputRef,
  Skeleton,
  Tooltip,
} from 'antd';
import { NO_SLOT_CLASSES } from '@/ui/style/antdTheme';
import { ValidateStatus } from 'antd/es/form/FormItem';
import {
  GasAccountCheckResult,
  GasLevel,
  Tx,
  TxPushType,
} from 'background/service/openapi';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import { CAN_ESTIMATE_L1_FEE_CHAINS } from 'consts';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useDebounceEffect } from 'ahooks';
import { ReactComponent as IconInfoSVG } from 'ui/assets/info-cc.svg';
import { Popup } from 'ui/component';
import {
  formatTokenAmount,
  formatGasHeaderUsdValue,
  formatGasAccountUSDValue,
} from '@/ui/utils/number';
import { calcMaxPriorityFee, GasTokenInfo } from '@/utils/transaction';
import { Result } from '@rabby-wallet/rabby-security-engine';
import { useSecurityEngineStore } from '@/ui/state/securityEngine';
import { useShallow } from 'zustand/react/shallow';
import SecurityLevelTagNoText from '../SecurityEngine/SecurityLevelTagNoText';
import IconQuestionMark from 'ui/assets/sign/tx/question-mark.svg';
import { getGasLevelI18nKey } from '@/ui/utils/trans';
import { findChain } from '@/utils/chain';
import { INPUT_NUMBER_RE, filterNumber } from '@/constant/regexp';
import { ReactComponent as GasLogoSVG } from 'ui/assets/sign/tx/gas-logo-cc.svg';
import { ReactComponent as RcIconGasActive } from 'ui/assets/sign/tx/gas-active.svg';
import { ReactComponent as RcIconGasBlurCC } from 'ui/assets/sign/tx/gas-blur-cc.svg';

import { ReactComponent as RcIconGasAccountBlurCC } from 'ui/assets/sign/tx/gas-account-blur-cc.svg';
import { ReactComponent as RcIconGasAccountActive } from 'ui/assets/sign/tx/gas-account-active.svg';

import { GasMenuButton } from './GasMenuButton';
import { Divide } from '../Divide';
import { ReactComponent as RcIconAlert } from 'ui/assets/sign/tx/alert-currentcolor.svg';
import { calcGasEstimated } from '@/utils/time';
import {
  GasCardBody,
  GasPriceDesc as SharedGasPriceDesc,
  GasPriceBold as SharedGasPriceBold,
  useExplainGas,
} from './GasSelector/gasCardStyles';
import { getUiType, useHover, useWallet } from '@/ui/utils';
import IconUnknown from '@/ui/assets/token-default.svg';
import { APPROVAL_TOOLTIP_ALIGN } from '@/ui/views/Approval/components/tooltipAlign';

export interface GasSelectorResponse extends GasLevel {
  gasLimit: number;
  nonce: number;
  maxPriorityFee: number;
}

interface GasSelectorProps {
  tx: Tx;
  gasLimit: string | undefined;
  gas: {
    gasCostUsd: number | string | BigNumber;
    gasCostAmount: number | string | BigNumber;
    success?: boolean;
    error?: null | {
      msg: string;
      code: number;
    };
  };
  version: 'v0' | 'v1' | 'v2';
  chainId: number;
  onChange(gas: GasSelectorResponse): void;
  isReady: boolean;
  recommendGasLimit: number | string | BigNumber;
  recommendNonce: number | string | BigNumber;
  nonce: string;
  disableNonce: boolean;
  noUpdate: boolean;
  gasList: GasLevel[];
  selectedGas: GasLevel | null;
  is1559: boolean;
  isHardware: boolean;
  isCancel: boolean;
  isSpeedUp: boolean;
  // gas is the level being priced, so a 1559 estimate can use its own tip
  gasCalcMethod: (
    price: number,
    gas?: GasLevel | null
  ) => Promise<{
    gasCostUsd: BigNumber;
    gasCostAmount: BigNumber;
  }>;
  disabled?: boolean;
  manuallyChangeGasLimit: boolean;
  errors: {
    code: number;
    msg: string;
    level?: 'warn' | 'danger' | 'forbidden';
  }[];
  engineResults?: Result[];
  nativeTokenBalance: string;
  gasToken?: GasTokenInfo;
  checkTxValueInBalance?: boolean;
  gasPriceMedian: number | null;
  pushType?: TxPushType;
  gasMethod?: 'native' | 'gasAccount';
  onChangeGasMethod?(value: 'native' | 'gasAccount'): void;
  gasAccountCost?: {
    gas_account_cost: {
      total_cost: number;
      tx_cost: number;
      gas_cost: number;
      estimate_tx_cost: number;
    };
    is_gas_account: boolean;
    balance_is_enough: boolean;
    chain_not_support: boolean;
  };
  directSubmit?: boolean;
  checkGasLevelIsNotEnough?: (
    gas: GasSelectorResponse,
    gasType: 'native' | 'gasAccount'
  ) => Promise<[boolean, number, undefined | GasAccountCheckResult]>;
  getContainer?: DrawerProps['getContainer'];
}

const CardBody = GasCardBody;

const GasPriceDesc = SharedGasPriceDesc;
const GasPriceBold = SharedGasPriceBold;

const GasSelectorHeader = ({
  gasLimit,
  gas,
  chainId,
  onChange,
  isReady,
  recommendNonce,
  nonce,
  disableNonce,
  gasList,
  selectedGas: rawSelectedGas,
  is1559,
  isHardware,
  version,
  gasCalcMethod,
  disabled,
  engineResults = [],
  isCancel,
  isSpeedUp,
  nativeTokenBalance,
  gasPriceMedian,
  pushType,
  gasMethod,
  gasAccountCost,
  onChangeGasMethod,
  tx,
  recommendGasLimit,
  checkGasLevelIsNotEnough,
  directSubmit,
  gasToken,
  getContainer,
}: GasSelectorProps) => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const customerInputRef = useRef<InputRef>(null);
  const hasCustomPriorityFee = useRef(false);
  const [afterGasLimit, setGasLimit] = useState<string | number>(
    Number(gasLimit)
  );
  const [modalVisible, setModalVisible] = useState(false);
  const [customGas, setCustomGas] = useState<string | number | undefined>();
  const [selectedGas, setSelectedGas] = useState<GasLevel | null>(
    rawSelectedGas
  );
  const [maxPriorityFee, setMaxPriorityFee] = useState<number | undefined>(
    selectedGas
      ? (selectedGas.priority_price === null
          ? selectedGas.price
          : selectedGas.priority_price) / 1e9
      : 0
  );
  const [isReal1559, setIsReal1559] = useState(false);
  const [customNonce, setCustomNonce] = useState(Number(nonce));
  const [isFirstTimeLoad, setIsFirstTimeLoad] = useState(true);
  const [validateStatus, setValidateStatus] = useState<
    Record<string, { status: ValidateStatus; message: string | null }>
  >({
    customGas: {
      status: 'success',
      message: null,
    },
    gasLimit: {
      status: 'success',
      message: null,
    },
    nonce: {
      status: 'success',
      message: null,
    },
  });
  const chain = findChain({
    id: chainId,
  })!;
  const resolvedGasToken = useMemo(
    () =>
      gasToken || {
        tokenId: chain.nativeTokenAddress,
        symbol: chain.nativeTokenSymbol,
        decimals: chain.nativeTokenDecimals || 18,
        logoUrl: chain.nativeTokenLogo,
      },
    [gasToken, chain]
  );
  const [customGasEstimated, setCustomGasEstimated] = useState<number>(0);

  const {
    rules,
    processedRules,
    openRuleDrawer,
    initSecurityEngine,
  } = useSecurityEngineStore(
    useShallow((s) => ({
      rules: s.rules,
      processedRules: s.currentTx.processedRules,
      openRuleDrawer: s.openRuleDrawer,
      initSecurityEngine: s.init,
    }))
  );

  const loadCustomGasData = useCallback(
    async (custom?: number): Promise<GasLevel> => {
      const customGas = custom && custom > 0 ? custom : undefined;
      // custom networks are unknown to the Rabby gas market API
      const list: GasLevel[] = chain.isTestnet
        ? await wallet.getCustomTestnetGasMarket({
            chainId: chain.id,
            custom: customGas,
          })
        : await wallet.gasMarketV2({
            chain,
            customGas,
            tx,
          });
      return list.find((item) => item.level === 'custom')!;
    },
    [chain, tx, wallet]
  );

  const engineResultMap = useMemo(() => {
    const map: Record<string, Result> = {};
    engineResults.forEach((item) => {
      map[item.id] = item;
    });
    return map;
  }, [engineResults]);

  const minimumGasLimit = gasLimitFloor(tx, recommendGasLimit);
  const formValidator = () => {
    if (!afterGasLimit) {
      setValidateStatus({
        ...validateStatus,
        gasLimit: {
          status: 'error',
          message: t('page.signTx.gasLimitEmptyAlert'),
        },
      });
    } else if (
      !Number.isSafeInteger(Number(afterGasLimit)) ||
      Number(afterGasLimit) < minimumGasLimit
    ) {
      setValidateStatus({
        ...validateStatus,
        gasLimit: {
          status: 'error',
          message: t('page.signTx.gasLimitMinValueAlert', {
            min: minimumGasLimit,
          }),
        },
      });
    } else if (new BigNumber(customNonce).lt(recommendNonce) && !disableNonce) {
      setValidateStatus({
        ...validateStatus,
        nonce: {
          status: 'error',
          message: t('page.signTx.nonceLowerThanExpect', [
            new BigNumber(recommendNonce).toString(),
          ]),
        },
      });
    } else {
      setValidateStatus({
        ...validateStatus,
        gasLimit: {
          status: 'success',
          message: null,
        },
        nonce: {
          status: 'success',
          message: null,
        },
      });
    }
  };

  // Memoized: useExplainGas re-runs on every new method, and its result
  // re-renders this component.
  const explainSelectedGas = useCallback(
    (price: number) =>
      gasCalcMethod(
        price,
        selectedGas && {
          ...selectedGas,
          priority_price:
            is1559 && maxPriorityFee !== undefined
              ? maxPriorityFee * 1e9
              : selectedGas.priority_price,
        }
      ),
    [gasCalcMethod, selectedGas, is1559, maxPriorityFee]
  );

  const explainLevelGas = useMemo(() => {
    const byLevel = (level: string) => (price: number) =>
      gasCalcMethod(
        price,
        gasList.find((e) => e.level === level)
      );
    return {
      slow: byLevel('slow'),
      normal: byLevel('normal'),
      fast: byLevel('fast'),
    };
  }, [gasCalcMethod, gasList]);

  const modalExplainGas = useExplainGas({
    price: selectedGas?.price || 0,
    method: explainSelectedGas,
    value: {
      gasCostAmount: new BigNumber(gas.gasCostAmount),
      gasCostUsd: new BigNumber(gas.gasCostUsd),
    },
  });

  const gasSlowUsd = useExplainGas({
    price: gasList.find((e) => e.level === 'slow')?.price || 0,
    method: explainLevelGas.slow,
    value: {
      gasCostAmount: new BigNumber(gas.gasCostAmount),
      gasCostUsd: new BigNumber(gas.gasCostUsd),
    },
  }).gasCostUsd;

  const gasNormalUsd = useExplainGas({
    price: gasList.find((e) => e.level === 'normal')?.price || 0,
    method: explainLevelGas.normal,
    value: {
      gasCostAmount: new BigNumber(gas.gasCostAmount),
      gasCostUsd: new BigNumber(gas.gasCostUsd),
    },
  }).gasCostUsd;

  const gasFastUsd = useExplainGas({
    price: gasList.find((e) => e.level === 'fast')?.price || 0,
    method: explainLevelGas.fast,
    value: {
      gasCostAmount: new BigNumber(gas.gasCostAmount),
      gasCostUsd: new BigNumber(gas.gasCostUsd),
    },
  }).gasCostUsd;

  const [gasIsNotEnough, setGasIsNotEnough] = useState({
    slow: false,
    normal: false,
    fast: false,
  });
  const calcGasAccountUsd = useCallback((n: number | string) => {
    const v = Number(n);
    if (!Number.isNaN(v) && v < 0.0001) {
      return `$${n}`;
    }
    return formatGasAccountUSDValue(n || '0');
  }, []);

  useDebounceEffect(
    () => {
      if (
        checkGasLevelIsNotEnough &&
        gasList.length &&
        directSubmit &&
        isReady
      ) {
        ['slow', 'normal', 'fast'].forEach((level) => {
          const selectedGas = gasList.find((e) => e.level === level);
          checkGasLevelIsNotEnough(
            {
              ...gasList.find((e) => e.level === level),
              gasLimit: Number(afterGasLimit),
              nonce: Number(customNonce),
              level: selectedGas!.level,
              maxPriorityFee: calcMaxPriorityFee(
                gasList,
                selectedGas!,
                chainId,
                isCancel || isSpeedUp
              ),
            } as GasSelectorResponse,
            'native'
          )
            .then((arr) => {
              setGasIsNotEnough((pre) => ({ ...pre, [level]: arr[0] }));
            })
            .catch((e) => {
              console.log('checkGasLevelIsNotEnough native gas error', e);
            });
        });
      }
    },
    [
      isReady,
      directSubmit,
      afterGasLimit,
      checkGasLevelIsNotEnough,
      customNonce,
      gasList,
      chainId,
      isCancel,
      isSpeedUp,
    ],
    { wait: 100 }
  );

  const handleConfirmGas = () => {
    if (!selectedGas) return;
    const nextGas = {
      ...selectedGas,
      priority_price: is1559
        ? (maxPriorityFee ?? 0) * 1e9
        : selectedGas.priority_price,
    };
    if (selectedGas.level === 'custom') {
      onChange({
        ...nextGas,
        price: Number(customGas) * 1e9,
        gasLimit: Number(afterGasLimit),
        nonce: Number(customNonce),
        level: nextGas.level,
        maxPriorityFee: (maxPriorityFee ?? 0) * 1e9,
      });
    } else {
      onChange({
        ...nextGas,
        gasLimit: Number(afterGasLimit),
        nonce: Number(customNonce),
        level: nextGas.level,
        maxPriorityFee: (maxPriorityFee ?? 0) * 1e9,
      });
    }
  };

  const handleModalConfirmGas = () => {
    handleConfirmGas();
    setModalVisible(false);
  };

  const [changedCustomGas, setChangedCustomGas] = useState(false);

  const handleCustomGasChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (INPUT_NUMBER_RE.test(e.target.value)) {
      setCustomGas(filterNumber(e.target.value));
      setChangedCustomGas(e.target.value === '' ? false : true);
    }
  };

  const hiddenCustomGas = useMemo(() => {
    return customGas === '0' && !changedCustomGas;
  }, [customGas, changedCustomGas]);

  const [isSelectCustom, setIsSelectCustom] = useState(false);
  const handleClickEdit = useCallback(() => {
    setModalVisible(true);
    if (rawSelectedGas?.level !== 'custom') {
      setSelectedGas(rawSelectedGas);
      setGasLimit(Number(gasLimit));
      setCustomNonce(Number(nonce));
      setIsSelectCustom(true);
    }
    setTimeout(
      () => {
        customerInputRef.current?.focus();
      },
      getContainer ? 1000 : 50
    );
  }, [chain?.serverId, gasLimit, nonce, rawSelectedGas]);

  const panelSelection = (e, gas: GasLevel) => {
    e.stopPropagation();
    const target = gas;

    // if (gas.level === selectedGas?.level) return;
    setIsSelectCustom(gas.level === 'custom');

    if (gas.level === 'custom') {
      setTimeout(() => {
        customerInputRef.current?.focus();
      }, 50);

      if (!changedCustomGas) {
        return;
      }

      setSelectedGas({
        ...target,
        level: 'custom',
        price: Number(customGas) * 1e9,
      });
    } else {
      setSelectedGas({
        ...gas,
        level: gas?.level,
      });
    }
  };

  const handlePanelSelection = (e, gas: GasLevel) => {
    if (disabled) return;
    return panelSelection(e, gas);
  };

  const externalPanelSelection = useCallback(
    (gas: GasLevel) => {
      const target = gas;

      if (gas.level === 'custom') {
        if (!changedCustomGas) return;
        onChange({
          ...target,
          level: 'custom',
          price: Number(target.price),
          gasLimit: Number(afterGasLimit),
          nonce: Number(customNonce),
          maxPriorityFee: calcMaxPriorityFee(
            gasList,
            target,
            chainId,
            isCancel || isSpeedUp
          ),
        });
      } else {
        onChange({
          ...gas,
          gasLimit: Number(afterGasLimit),
          nonce: Number(customNonce),
          level: gas?.level,
          maxPriorityFee: calcMaxPriorityFee(
            gasList,
            target,
            chainId,
            isCancel || isSpeedUp
          ),
        });
      }
    },
    [
      afterGasLimit,
      chainId,
      changedCustomGas,
      customNonce,
      gasList,
      isCancel,
      isSpeedUp,
      onChange,
    ]
  );

  const customGasConfirm = (e) => {
    const customGas = gasList.find((item) => item.level === 'custom')!;
    const gas = {
      ...customGas,
      price: Number(e?.target?.value),
    };
    setSelectedGas({
      ...gas,
      price: Number(gas.price),
      level: gas.level,
    });
  };

  let priorityFeeMax = selectedGas ? selectedGas.price / 1e9 : 0;
  const handleMaxPriorityFeeChange = (val: any) => {
    if (
      selectedGas?.level === 'custom' &&
      changedCustomGas &&
      customGas !== undefined
    ) {
      priorityFeeMax = Number(customGas);
    }
    if (val === '') {
      setMaxPriorityFee(undefined);
      return;
    }
    const number = Number(val);
    if (number < 0) return;
    if (number > priorityFeeMax) {
      setMaxPriorityFee(priorityFeeMax);
      return;
    }
    hasCustomPriorityFee.current = true; // flag user has customized priorityFee
    setMaxPriorityFee(val);
  };

  const handleClickRule = (id: string) => {
    const rule = rules.find((item) => item.id === id);
    if (!rule) return;
    const result = engineResultMap[id];
    openRuleDrawer({
      ruleConfig: rule,
      value: result?.value,
      level: result?.level,
      ignored: processedRules.includes(id),
    });
  };
  const [loadingGasEstimated, setLoadingGasEstimated] = useState(false);
  // The customGas currently in the input. A gas-market response for a value
  // the user has since changed is dropped, so it cannot overwrite the
  // estimate, base fee or loading state of the current value.
  const latestCustomGasRef = useRef(customGas);

  // reset loading state when custom gas change
  useEffect(() => {
    latestCustomGasRef.current = customGas;
    setLoadingGasEstimated(true);
  }, [customGas]);

  useDebounceEffect(
    () => {
      if (isReady || !isFirstTimeLoad) {
        if (customGas === undefined) return;
        const requestedCustomGas = customGas;
        loadCustomGasData(Number(requestedCustomGas) * 1e9).then((data) => {
          if (latestCustomGasRef.current !== requestedCustomGas) return;
          if (data) setCustomGasEstimated(data.estimated_seconds);
          setSelectedGas((gas) => ({
            ...gas,
            level: 'custom',
            price: Number(requestedCustomGas) * 1e9,
            front_tx_count: 0,
            estimated_seconds: data?.estimated_seconds ?? 0,
            priority_price: gas?.priority_price ?? null,
            base_fee: data?.base_fee ?? 0,
          }));
          setLoadingGasEstimated(false);
        });
      }
    },
    [customGas],
    { wait: 200 }
  );

  useEffect(() => {
    setGasLimit(Number(gasLimit));
  }, [gasLimit]);

  useEffect(() => {
    formValidator();
  }, [minimumGasLimit, afterGasLimit, selectedGas, gasList, customNonce]);

  useEffect(() => {
    if (!rawSelectedGas) return;
    setSelectedGas(rawSelectedGas);
    if (rawSelectedGas?.level !== 'custom') return;
    setCustomGas((e) =>
      Number(e) * 1e9 === rawSelectedGas.price ? e : rawSelectedGas.price / 1e9
    );
    setChangedCustomGas(true);
    setLoadingGasEstimated(false);
  }, [rawSelectedGas]);

  useEffect(() => {
    setCustomNonce(Number(nonce));
  }, [nonce]);

  useEffect(() => {
    if (isReady && isFirstTimeLoad) {
      setIsFirstTimeLoad(false);
    }
  }, [isReady]);

  useEffect(() => {
    initSecurityEngine();
  }, []);

  useEffect(() => {
    if (!is1559) return;
    if (selectedGas?.level === 'custom') {
      if (Number(customGas) !== maxPriorityFee) {
        setIsReal1559(true);
      } else {
        setIsReal1559(false);
      }
    } else if (selectedGas) {
      if (selectedGas?.price / 1e9 !== maxPriorityFee) {
        setIsReal1559(true);
      } else {
        setIsReal1559(false);
      }
    }
  }, [maxPriorityFee, selectedGas, customGas, is1559]);

  const isNilCustomGas = customGas === undefined || customGas === '';
  const notSelectCustomGasAndIsNil = !isSelectCustom && isNilCustomGas;
  const isLoadingGas = loadingGasEstimated || isNilCustomGas;

  useEffect(() => {
    if (!isReady || !selectedGas) {
      return;
    }

    // reset maxPriorityFee when user select custom gas and not input
    if (isSelectCustom && isNilCustomGas && !hasCustomPriorityFee.current) {
      setMaxPriorityFee(undefined);
      return;
    }

    const priorityPrice = calcMaxPriorityFee(
      gasList,
      selectedGas,
      chainId,
      isSpeedUp || isCancel
    );

    setMaxPriorityFee((prevFee = priorityPrice / 1e9) => {
      // Compare with selectedGas.price to avoid customMaxPriorityFee is more than maxGasFee
      const nextPriorityPrice = hasCustomPriorityFee.current
        ? Math.min(selectedGas.price, prevFee * 1e9)
        : priorityPrice;
      return nextPriorityPrice / 1e9;
    });
  }, [gasList, selectedGas, isReady, chainId, isSelectCustom, isNilCustomGas]);

  useEffect(() => {
    const customGas = gasList.find((item) => item.level === 'custom');
    if (customGas) {
      setCustomGasEstimated(customGas.estimated_seconds);
    }
  }, [gasList]);

  const gasCostUsdStr = useMemo(() => {
    const bn = new BigNumber(modalExplainGas?.gasCostUsd);

    return formatGasHeaderUsdValue(bn.toString(10));
  }, [modalExplainGas?.gasCostUsd]);

  const gasCostAmountStr = useMemo(() => {
    return `${formatTokenAmount(
      new BigNumber(modalExplainGas.gasCostAmount).toString(10),
      6,
      true
    )} ${resolvedGasToken.symbol}`;
  }, [modalExplainGas?.gasCostAmount, resolvedGasToken.symbol]);

  const [isGasHovering, gasHoverProps] = useHover();

  const [isGasAccountHovering, gasAccountHoverProps] = useHover();

  const handleClosePopup = () => {
    setCustomGas(undefined);
    setChangedCustomGas(false);
    setSelectedGas(rawSelectedGas);
    setModalVisible(false);
  };

  const uiType = useMemo(() => getUiType(), []);

  if (!isReady && isFirstTimeLoad) {
    return (
      <div className="flex items-center justify-between mb-10 h-24">
        <Skeleton.Input
          classNames={{
            root: 'rounded w-[130px] h-[20px]',
            content: 'rounded w-[130px] h-[20px]',
          }}
          active
        />
        <Skeleton.Input
          classNames={{
            root: 'rounded w-[100px] h-[20px]',
            content: 'rounded w-[100px] h-[20px]',
          }}
          active
        />
      </div>
    );
  }

  if (disabled) {
    return null;
  }

  return (
    <>
      <div className="flex items-center justify-between mb-10 h-24">
        <div className="flex items-center relative flex-1" {...gasHoverProps}>
          {gasMethod ? (
            <div
              className={clsx(
                'p-2 rounded-md flex items-center relative',
                'border-[0.5px] border-solid border-rabby-neutral-line'
              )}
            >
              <GasMethod
                active={gasMethod === 'native'}
                onChange={() => {
                  onChangeGasMethod?.('native');
                }}
                ActiveComponent={RcIconGasActive}
                BlurComponent={RcIconGasBlurCC}
                tips={t('page.signTx.nativeTokenForGas', {
                  tokenName: resolvedGasToken.symbol,
                  chainName: chain.name,
                })}
              />

              <GasMethod
                active={gasMethod === 'gasAccount'}
                onChange={() => {
                  onChangeGasMethod?.('gasAccount');
                }}
                ActiveComponent={RcIconGasAccountActive}
                BlurComponent={RcIconGasAccountBlurCC}
                tips={t('page.signTx.gasAccountForGas')}
              />
            </div>
          ) : (
            <GasLogoSVG className="shrink-0 text-r-neutral-foot" />
          )}
          <div className="ml-8 gas-selector-card-content">
            {disabled ? (
              <div className="font-semibold">
                {t('page.signTx.noGasRequired')}
              </div>
            ) : gas.error || !gas.success ? (
              <>
                <div className="gas-selector-card-error">
                  {t('page.signTx.failToFetchGasCost')}
                </div>
              </>
            ) : gasMethod === 'gasAccount' ? (
              <div className="relative gas-selector-card-content-item">
                <div
                  className={clsx(
                    'gas-selector-card-amount translate-y-1 flex items-center'
                  )}
                  {...gasAccountHoverProps}
                >
                  <div className="truncate max-w-[170px] group text-r-neutral-body">
                    <span className="text-[16px] font-medium text-r-blue-default">
                      {formatGasAccountUSDValue(
                        (gasAccountCost?.gas_account_cost.estimate_tx_cost ||
                          0) + (gasAccountCost?.gas_account_cost.gas_cost || 0)
                      )}
                    </span>
                    <span className="text-14 text-r-neutral-body font-normal pl-4">
                      ~
                      {calcGasAccountUsd(
                        (gasAccountCost?.gas_account_cost.estimate_tx_cost ||
                          0) + (gasAccountCost?.gas_account_cost.gas_cost || 0)
                      )?.replace('$', '')}{' '}
                      USD
                    </span>
                  </div>
                  <Tooltip
                    classNames={{ root: 'max-w-max' }}
                    open={isGasAccountHovering}
                    title={
                      <>
                        <div>{t('page.signTx.gasAccount.description')}</div>
                        <div>
                          {t('page.signTx.gasAccount.estimatedGas')}{' '}
                          {calcGasAccountUsd(
                            gasAccountCost?.gas_account_cost.estimate_tx_cost ||
                              0
                          )}
                        </div>
                        <div>
                          {t('page.signTx.gasAccount.maxGas')}{' '}
                          {calcGasAccountUsd(
                            gasAccountCost?.gas_account_cost.total_cost || '0'
                          )}
                        </div>
                        <div>
                          {t('page.signTx.gasAccount.sendGas')}{' '}
                          {calcGasAccountUsd(
                            gasAccountCost?.gas_account_cost.total_cost || '0'
                          )}
                        </div>
                        <div>
                          {t('page.signTx.gasAccount.gasCost')}{' '}
                          {calcGasAccountUsd(
                            gasAccountCost?.gas_account_cost.gas_cost || '0'
                          )}
                        </div>
                      </>
                    }
                  >
                    <IconInfoSVG className="ml-4 text-r-neutral-foot" />
                  </Tooltip>
                </div>
              </div>
            ) : (
              <div className="relative gas-selector-card-content-item">
                <div
                  className={clsx(
                    'gas-selector-card-amount translate-y-1 flex items-center',
                    {
                      'text-r-red-default':
                        !processedRules.includes('1118') &&
                        engineResultMap['1118']?.level === 'danger',
                      'text-r-orange-default':
                        !processedRules.includes('1118') &&
                        engineResultMap['1118']?.level === 'warning',
                    }
                  )}
                >
                  {gasMethod ? (
                    <div className="truncate max-w-[210px] group text-r-neutral-body">
                      <span className="text-[16px] font-medium text-r-blue-default">
                        {gasCostUsdStr}
                      </span>

                      <span className="text-14 text-r-neutral-body font-normal pl-4">{`~${gasCostAmountStr}`}</span>
                    </div>
                  ) : (
                    <span
                      className="truncate max-w-[110px]"
                      title={gasCostUsdStr}
                    >
                      {gasCostUsdStr}
                    </span>
                  )}
                  {chain.needEstimateGas &&
                    !CAN_ESTIMATE_L1_FEE_CHAINS.includes(chain.enum) && (
                      <span className="relative ml-6">
                        <Tooltip
                          align={APPROVAL_TOOLTIP_ALIGN}
                          title={t('page.signTx.l2GasEstimateTooltip')}
                          classNames={{ root: 'w-[max-content]' }}
                        >
                          <img
                            src={IconQuestionMark}
                            className="cursor-pointer w-14"
                          />
                        </Tooltip>
                      </span>
                    )}
                </div>
              </div>
            )}
          </div>
          {!gasMethod && gas.success ? (
            <div className="mt-2 shrink-1 text-r-neutral-body text-14 gas-amount text-ellipsis whitespace-nowrap overflow-hidden">
              {isGasHovering
                ? calcGasEstimated(selectedGas?.estimated_seconds)
                : `~${gasCostAmountStr}`}
            </div>
          ) : null}
          {engineResultMap['1118'] && (
            <SecurityLevelTagNoText
              enable={engineResultMap['1118'].enable}
              level={
                processedRules.includes('1118')
                  ? 'proceed'
                  : engineResultMap['1118'].level
              }
              onClick={() => handleClickRule('1118')}
              right="-46px"
              className="security-level-tag"
            />
          )}
        </div>
        <GasMenuButton
          gasList={gasList}
          selectedGas={selectedGas}
          onSelect={externalPanelSelection}
          onCustom={handleClickEdit}
          showCustomGasPrice={changedCustomGas}
        />
      </div>
      <Popup
        isNew
        size={'auto'}
        open={modalVisible}
        title={t('page.signTx.gasSelectorTitle')}
        className={clsx('gas-modal', uiType.isPop && 'is-popup')}
        onCancel={handleClosePopup}
        destroyOnHidden
        closable
        isSupportDarkMode
        getContainer={getContainer}
      >
        <div className="mb-20 -mt-4">
          {disabled ? (
            <div className="gas-selector-modal-amount">
              {t('page.signTx.noGasRequired')}
            </div>
          ) : gas.error || !gas.success ? (
            <>
              <div className="gas-selector-modal-error">
                {t('page.signTx.failToFetchGasCost')}
              </div>
              {version === 'v2' && gas.error ? (
                <div className="gas-selector-modal-error-desc mt-[8px] flex items-center justify-center">
                  <RcIconAlert className="w-16 mr-6 text-r-neutral-body" />
                  {gas.error.msg}{' '}
                  <span className="number">#{gas.error.code}</span>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="gas-selector-modal-amount">{gasCostUsdStr}</div>
              <div className="gas-selector-modal-usd">
                <img
                  src={
                    resolvedGasToken.logoUrl ||
                    chain.nativeTokenLogo ||
                    IconUnknown
                  }
                  className="w-16 h-16 rounded-full"
                />
                {gasCostAmountStr}
              </div>
            </>
          )}
        </div>
        <div className="card-container">
          <div
            className={clsx('card-container-title', {
              disabled: disabled,
            })}
          >
            {t('page.signTx.gasPriceTitle')}
          </div>
          <Tooltip
            title={
              disabled ? t('page.signTx.gasNotRequireForSafeTransaction') : null
            }
          >
            <CardBody $disabled={disabled}>
              {gasList.map((item, idx) => (
                <div
                  key={`gas-item-${item.level}-${idx}`}
                  className={clsx('card', {
                    active: isSelectCustom
                      ? item.level === 'custom'
                      : selectedGas?.level === item.level,
                  })}
                  onClick={(e) => handlePanelSelection(e, item)}
                >
                  <div className="gas-level">
                    {t(getGasLevelI18nKey(item.level))}
                  </div>
                  <div
                    className={clsx('cardTitle', {
                      'custom-input': item.level === 'custom',
                      active: selectedGas?.level === item.level,
                    })}
                  >
                    {item.level === 'custom' ? (
                      notSelectCustomGasAndIsNil ? (
                        '-'
                      ) : (
                        <Input
                          value={hiddenCustomGas ? '' : customGas}
                          defaultValue={hiddenCustomGas ? '' : customGas}
                          onChange={handleCustomGasChange}
                          onClick={(e) => handlePanelSelection(e, item)}
                          // onPressEnter={customGasConfirm}
                          ref={customerInputRef}
                          autoFocus={
                            getContainer
                              ? false
                              : selectedGas?.level === item.level
                          }
                          min={0}
                          variant="borderless"
                          disabled={disabled}
                        />
                      )
                    ) : (
                      <Tooltip
                        title={new BigNumber(item.price / 1e9).toFixed()}
                      >
                        <div>
                          {new BigNumber(item.price / 1e9)
                            .toFixed()
                            .slice(0, 8)}
                        </div>
                      </Tooltip>
                    )}
                  </div>
                  <div className="cardTime">
                    {item.level === 'custom' ? (
                      notSelectCustomGasAndIsNil ? null : isLoadingGas ? (
                        <Skeleton.Input
                          classNames={{
                            root: 'w-[44px] h-[12px] rounded',
                            content: 'w-[44px] h-[12px] rounded',
                          }}
                          active
                        />
                      ) : (
                        calcGasEstimated(customGasEstimated)
                      )
                    ) : (
                      calcGasEstimated(item.estimated_seconds)
                    )}
                  </div>
                </div>
              ))}
            </CardBody>
          </Tooltip>
        </div>

        <GasPriceDesc>
          <div>
            {t('page.signTx.myNativeTokenBalance')}
            <GasPriceBold>
              {formatTokenAmount(
                new BigNumber(nativeTokenBalance)
                  .div(new BigNumber(10).pow(resolvedGasToken.decimals || 18))
                  .toFixed(),
                4,
                true
              )}{' '}
              {resolvedGasToken.symbol}
            </GasPriceBold>
          </div>
          {gasPriceMedian !== null && (
            <div>
              {t('page.signTx.gasPriceMedian')}
              <GasPriceBold>
                {new BigNumber(gasPriceMedian).div(1e9).toFixed()} Gwei
              </GasPriceBold>
            </div>
          )}
        </GasPriceDesc>

        <div>
          {is1559 && (
            <>
              <Divide className="my-20 bg-r-neutral-line" />

              <div
                className={clsx('priority-slider', {
                  'opacity-50': maxPriorityFee === undefined,
                })}
              >
                <p className="priority-slider-header">
                  {t('page.signTx.maxPriorityFee')}
                  <Tooltip
                    title={
                      <ol className="list-decimal list-outside pl-[12px] mb-0">
                        <li>{t('page.signTx.eip1559Desc1')}</li>
                        <li>{t('page.signTx.eip1559Desc2')}</li>
                      </ol>
                    }
                  >
                    <IconInfoSVG className="mt-2 ml-2 text-r-neutral-foot" />
                  </Tooltip>
                </p>
                <Tooltip
                  title={
                    isSelectCustom && isNilCustomGas
                      ? t('page.signTx.maxPriorityFeeDisabledAlert')
                      : undefined
                  }
                >
                  <div className="priority-slider-body">
                    {/* Its own prefixCls keeps this input out of antd's and the project's input styles, so it drops the global input classes too. */}
                    <ConfigProvider input={NO_SLOT_CLASSES}>
                      <Input
                        onFocus={(e) => e.target.select()}
                        value={
                          maxPriorityFee && typeof maxPriorityFee === 'number'
                            ? new BigNumber(maxPriorityFee).toFormat({
                                decimalSeparator: '.',
                              })
                            : maxPriorityFee
                        }
                        onChange={(e) =>
                          handleMaxPriorityFeeChange(e.target.value)
                        }
                        prefixCls="priority-slider-input h-[52px]"
                        type="number"
                        min={0}
                        max={priorityFeeMax}
                        step={0.01}
                        disabled={isSelectCustom && isNilCustomGas}
                      />
                    </ConfigProvider>
                  </div>
                </Tooltip>
              </div>
            </>
          )}
          {/* custom networks never fall back to legacy, every 1559 tx is type-2 */}
          {(isReal1559 || (is1559 && chain.isTestnet)) && isHardware && (
            <div className="hardware-1559-tip">
              {t('page.signTx.hardwareSupport1559Alert')}
            </div>
          )}
        </div>

        <div className="flex justify-center mt-32 popup-footer">
          <Button
            type="primary"
            className="w-full mx-20"
            size="large"
            onClick={handleModalConfirmGas}
            disabled={
              !isReady ||
              validateStatus.gasLimit.status === 'error' ||
              validateStatus.customGas.status === 'error' ||
              maxPriorityFee === undefined
            }
          >
            {t('global.confirm')}
          </Button>
        </div>
      </Popup>
    </>
  );
};

export const GasMethod = (props: {
  active: boolean;
  onChange: React.MouseEventHandler<HTMLDivElement>;
  ActiveComponent: React.FC<React.SVGProps<SVGSVGElement>>;
  BlurComponent: React.FC<React.SVGProps<SVGSVGElement>>;
  tips?: React.ReactNode;
  title?: React.ReactNode;
}) => {
  const {
    title,
    active,
    onChange,
    ActiveComponent,
    BlurComponent,
    tips,
  } = props;
  return (
    <Tooltip
      title={tips}
      open={tips ? undefined : false}
      placement="topLeft"
      align={{
        offset: [-4, -8],
      }}
    >
      <div
        className={clsx(
          title ? 'w-[114px] h-[28px]' : 'w-32 h-24',
          'relative rounded gap-[4px]',
          'flex items-center justify-center',
          'group cursor-pointer',
          active ? 'bg-r-blue-light1' : 'bg-transparent'
        )}
        onClick={onChange}
      >
        <ActiveComponent className={clsx(active ? '' : 'hidden')} />
        <BlurComponent
          className={clsx(
            active
              ? 'hidden'
              : 'text-r-neutral-foot group-hover:text-r-neutral-body'
          )}
        />
        {title ? (
          <div
            className={clsx(
              'text-[13px] font-medium',
              active ? 'text-r-blue-default' : 'text-r-neutral-body'
            )}
          >
            {title}
          </div>
        ) : null}
      </div>
    </Tooltip>
  );
};

export default GasSelectorHeader;
