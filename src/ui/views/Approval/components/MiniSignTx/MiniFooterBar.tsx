import { Account } from '@/background/service/preference';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { useSecurityEngineStore } from '@/ui/state/securityEngine';
import { useShallow } from 'zustand/react/shallow';
import { BunkerSealedTip, useBunkerSealed } from '@/ui/hooks/useBunkerSealed';
import { useWallet } from '@/ui/utils';
import { findChain, getEthChain } from '@/utils/chain';
import { Chain } from '@/types/chain';
import { Result } from '@rabby-wallet/rabby-security-engine';
import { Level } from '@rabby-wallet/rabby-security-engine/dist/rules';
import { ConnectedSite } from 'background/service/permission';
import clsx from 'clsx';
import {
  INTERNAL_REQUEST_ORIGIN,
  KEYRING_CLASS,
  SecurityEngineLevel,
} from 'consts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Props as ActionGroupProps } from '../FooterBar/ActionGroup';
import {
  GasAccountTips,
  GasLessActivityToSign,
  GasLessConfig,
  GasLessNotEnough,
} from '../FooterBar/GasLessComponents';
import {
  shouldAutoSwitchToGasAccountFromGasless,
  shouldShowGasLessNotEnough,
} from '../FooterBar/gasAccountDecision';
import { MiniCommonAction } from './MiniCommonAction';
import { MiniLedgerAction } from './MiniLedgerAction';
import { BatchSignTxTaskType } from './useBatchSignTxTask';
import { GasAccountCheckResult } from '@/background/service/openapi';
import { DrawerProps } from 'antd';
import { MiniOneKeyAction } from './MiniOneKeyAction';
import { GAS_ACCOUNT_INSUFFICIENT_TIP } from '@/ui/views/GasAccount/hooks/checkTxs';
import { supportedDirectSign } from '@/ui/hooks/useMiniApprovalDirectSign';
import { cn } from '@/ui/utils/cn';
import styles from './MiniFooterBar.module.css';

interface Props extends Omit<ActionGroupProps, 'account'> {
  chain?: Chain;
  gnosisAccount?: Account;
  securityLevel?: Level;
  origin?: string;
  originLogo?: string;
  hasUnProcessSecurityResult?: boolean;
  hasShadow?: boolean;
  isTestnet?: boolean;
  engineResults?: Result[];
  onIgnoreAllRules(): void;
  useGasLess?: boolean;
  showGasLess?: boolean;
  enableGasLess?: () => void;
  canUseGasLess?: boolean;
  Header?: React.ReactNode;
  Main?: React.ReactNode;
  gasLessFailedReason?: string;
  isWatchAddr?: boolean;
  gasLessConfig?: GasLessConfig;
  isGasNotEnough?: boolean;
  task: BatchSignTxTaskType;
  gasMethod?: 'native' | 'gasAccount';
  gasAccountCost?: GasAccountCheckResult;
  onChangeGasAccount?: () => void | Promise<void>;
  isGasAccountLogin?: boolean;
  isWalletConnect?: boolean;
  gasAccountCanPay?: boolean;
  noCustomRPC?: boolean;
  canGotoUseGasAccount?: boolean;
  canDepositUseGasAccount?: boolean;
  gasAccountAddress?: string;
  onOpenGasAccountDeposit?: () => void;
  disableGasAccountDeposit?: boolean;
  getContainer?: DrawerProps['getContainer'];
  isFirstGasCostLoading?: boolean;
  isFirstGasLessLoading?: boolean;
  disableAutoGasAccountSwitch?: boolean;
  directSubmit?: boolean;
  account?: Account;
  disableSignBtn?: boolean;
  onRedirectToDeposit?: () => void;
  className?: string;
}

const SecurityLevelTipColor = {
  [Level.FORBIDDEN]: {
    bg: 'var(--r-red-light-2, #EFD4D1)',
    text: 'var(--r-red-dark, #AE2A19)',
    icon: SecurityEngineLevel[Level.FORBIDDEN].icon,
  },
  [Level.DANGER]: {
    bg: 'var(--r-red-light, #FFDFDB)',
    text: 'var(--r-red-default, #E34935)',
    icon: SecurityEngineLevel[Level.DANGER].icon,
  },
  [Level.WARNING]: {
    bg: 'var(--r-orange-light, #FFEDCB)',
    text: 'var(--r-orange-default, #FFB020)',
    icon: SecurityEngineLevel[Level.WARNING].icon,
  },
};

export const MiniFooterBar: React.FC<Props> = ({
  origin,
  originLogo,
  gnosisAccount,
  securityLevel,
  engineResults = [],
  hasUnProcessSecurityResult,
  hasShadow = false,
  showGasLess = false,
  useGasLess = false,
  canUseGasLess = false,
  onIgnoreAllRules,
  enableGasLess,
  Header,
  Main,
  gasLessFailedReason,
  isWatchAddr,
  gasLessConfig,
  gasAccountCost,
  gasMethod,
  onChangeGasAccount,
  isGasAccountLogin,
  isWalletConnect,
  gasAccountCanPay,
  noCustomRPC,
  canGotoUseGasAccount,
  canDepositUseGasAccount,
  gasAccountAddress,
  onOpenGasAccountDeposit,
  disableGasAccountDeposit,
  task,
  getContainer,
  isFirstGasCostLoading,
  isFirstGasLessLoading,
  disableAutoGasAccountSwitch = false,
  isGasNotEnough,
  directSubmit,
  account: propsAccount,
  disableSignBtn = false,
  onRedirectToDeposit,
  className,
  ...props
}) => {
  const [account, setAccount] = React.useState<Account>();
  const [
    connectedSite,
    setConnectedSite,
  ] = React.useState<ConnectedSite | null>(null);
  const wallet = useWallet();
  const { t } = useTranslation();
  const bunkerSealed = useBunkerSealed(account);

  const { rules, processedRules, openRuleDrawer } = useSecurityEngineStore(
    useShallow((s) => ({
      rules: s.rules,
      processedRules: s.currentTx.processedRules,
      openRuleDrawer: s.openRuleDrawer,
    }))
  );

  const currentChain = useMemo(() => {
    if (origin === INTERNAL_REQUEST_ORIGIN) {
      return props.chain || getEthChain();
    } else {
      if (!connectedSite) return getEthChain();
      return findChain({
        enum: connectedSite.chain,
      })!;
    }
  }, [props.chain, origin, connectedSite]);

  const engineResultMap = useMemo(() => {
    const map: Record<string, Result> = {};
    engineResults.forEach((item) => {
      map[item.id] = item;
    });
    return map;
  }, [engineResults]);

  const payGasByGasAccount = gasMethod === 'gasAccount';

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

  const init = async () => {
    const currentAccount =
      propsAccount || gnosisAccount || (await wallet.syncGetCurrentAccount());
    if (currentAccount) setAccount(currentAccount);
  };

  const isSetGasMethodRef = useRef(false);
  const [isInited, setIsInited] = useState(false);

  useEffect(() => {
    if (origin) {
      wallet.getConnectedSite(origin).then((site) => {
        site && setConnectedSite(site);
      });
    }
  }, [origin, wallet]);

  React.useEffect(() => {
    init();
  }, []);

  useEffect(() => {
    if (disableAutoGasAccountSwitch) {
      return;
    }
    if (isSetGasMethodRef.current) {
      return;
    }
    if (!isFirstGasCostLoading && !isFirstGasLessLoading) {
      isSetGasMethodRef.current = true;

      if (
        shouldAutoSwitchToGasAccountFromGasless({
          showGasLess,
          isGasNotEnough: !!isGasNotEnough,
          canUseGasLess,
          canGotoUseGasAccount: !!canGotoUseGasAccount,
        })
      ) {
        onChangeGasAccount?.();
      }

      const otherGasAccountError =
        !!gasAccountCost?.err_msg &&
        gasAccountCost?.err_msg?.toLowerCase() !==
          GAS_ACCOUNT_INSUFFICIENT_TIP?.toLowerCase();

      if (
        showGasLess &&
        directSubmit &&
        (canGotoUseGasAccount || otherGasAccountError)
      ) {
        onChangeGasAccount?.();
      }

      setIsInited(true);
    }
  }, [
    directSubmit,
    canGotoUseGasAccount,
    canUseGasLess,
    disableAutoGasAccountSwitch,
    isFirstGasCostLoading,
    isFirstGasLessLoading,
    onChangeGasAccount,
    showGasLess,
    gasAccountCost?.err_msg,
  ]);

  const { isDarkTheme } = useThemeMode();
  const showGasLessNotEnoughTip =
    showGasLess &&
    !payGasByGasAccount &&
    (!securityLevel || !hasUnProcessSecurityResult) &&
    !canUseGasLess &&
    !isWatchAddr &&
    shouldShowGasLessNotEnough({
      showGasLess,
      isGasNotEnough: !!isGasNotEnough,
      payGasByGasAccount,
      canUseGasLess,
    });
  const showNativePendingHardwareGasAccountTip =
    showGasLess &&
    !payGasByGasAccount &&
    (!securityLevel || !hasUnProcessSecurityResult) &&
    !canUseGasLess &&
    !isWatchAddr &&
    !!isGasNotEnough;

  if (!account) {
    return null;
  }

  const footer = (
    <>
      {securityLevel && hasUnProcessSecurityResult && (
        <div
          className="security-level-tip"
          style={{
            color: SecurityLevelTipColor[securityLevel].bg,
            backgroundColor: SecurityLevelTipColor[securityLevel].bg,
          }}
        >
          <img
            src={SecurityLevelTipColor[securityLevel].icon}
            className="icon icon-level"
          />
          <span
            className="flex-1"
            style={{
              color: SecurityLevelTipColor[securityLevel].text,
            }}
          >
            {t('page.signFooterBar.processRiskAlert')}
          </span>
          <span
            className="underline text-13 font-medium cursor-pointer"
            style={{
              color: SecurityLevelTipColor[securityLevel].text,
            }}
            onClick={onIgnoreAllRules}
          >
            {t('page.signFooterBar.ignoreAll')}
          </span>
        </div>
      )}
      {showGasLess &&
      !payGasByGasAccount &&
      (!securityLevel || !hasUnProcessSecurityResult) ? (
        canUseGasLess ? (
          <GasLessActivityToSign
            gasLessEnable={useGasLess}
            handleFreeGas={() => {
              enableGasLess?.();
            }}
            gasLessConfig={gasLessConfig}
          />
        ) : showGasLessNotEnoughTip ? (
          <GasLessNotEnough
            approvalUiStyle
            nativeTokenInsufficient={!!isGasNotEnough}
            gasAccountCost={gasAccountCost}
            gasAccountAddress={gasAccountAddress}
            canGotoUseGasAccount={canGotoUseGasAccount}
            onChangeGasAccount={onChangeGasAccount}
            canDepositUseGasAccount={canDepositUseGasAccount}
            onRedirectToDeposit={onRedirectToDeposit}
            onOpenGasAccountDeposit={onOpenGasAccountDeposit}
            disableGasAccountDeposit={disableGasAccountDeposit}
            preserveApprovalContext={supportedDirectSign(account.type)}
          />
        ) : null
      ) : null}

      {showNativePendingHardwareGasAccountTip ? (
        <GasAccountTips
          approvalUiStyle
          gasAccountCost={gasAccountCost}
          gasAccountAddress={gasAccountAddress}
          isWalletConnect={isWalletConnect}
          noCustomRPC={noCustomRPC}
          nativeTokenInsufficient={!!isGasNotEnough}
          onRedirectToDeposit={onRedirectToDeposit}
          onOpenGasAccountDeposit={onOpenGasAccountDeposit}
          disableGasAccountDeposit={disableGasAccountDeposit}
          onChangeGasAccount={onChangeGasAccount}
          preserveApprovalContext={supportedDirectSign(account.type)}
          pendingHardwareOnly
        />
      ) : null}

      {payGasByGasAccount && !gasAccountCanPay ? (
        <GasAccountTips
          approvalUiStyle
          gasAccountCost={gasAccountCost}
          gasAccountAddress={gasAccountAddress}
          isWalletConnect={isWalletConnect}
          noCustomRPC={noCustomRPC}
          nativeTokenInsufficient={!!isGasNotEnough}
          onRedirectToDeposit={onRedirectToDeposit}
          onOpenGasAccountDeposit={onOpenGasAccountDeposit}
          disableGasAccountDeposit={disableGasAccountDeposit}
          onChangeGasAccount={onChangeGasAccount}
          preserveApprovalContext={supportedDirectSign(account.type)}
        />
      ) : null}
    </>
  );

  const MiniHardwareAction =
    account.type === KEYRING_CLASS.HARDWARE.LEDGER
      ? MiniLedgerAction
      : MiniOneKeyAction;

  const overWriteDisabledProcess =
    disableSignBtn || bunkerSealed
      ? true
      : payGasByGasAccount
      ? !gasAccountCanPay
      : useGasLess
      ? false
      : props.disabledProcess;

  return (
    <div className="relative">
      {!isDarkTheme && (
        <div className={clsx(styles.shadow, hasShadow && styles.shadowShow)} />
      )}
      <section
        className={cn(
          styles.wrapper,
          {
            'is-darkmode': hasShadow,
          },
          className
        )}
      >
        {Header}
        <div className="pt-[10px]">
          {[
            KEYRING_CLASS.HARDWARE.LEDGER,
            KEYRING_CLASS.HARDWARE.ONEKEY,
          ].includes(account.type) ? (
            <MiniHardwareAction
              directSubmit={directSubmit}
              isMiniSignTx
              key={gasMethod}
              task={task}
              account={account}
              gasLess={useGasLess && !payGasByGasAccount}
              {...props}
              disabledProcess={overWriteDisabledProcess}
              enableTooltip={
                payGasByGasAccount
                  ? false
                  : useGasLess
                  ? false
                  : props.enableTooltip
              }
              gasLessThemeColor={
                isDarkTheme
                  ? gasLessConfig?.dark_color
                  : gasLessConfig?.theme_color
              }
              footer={footer}
              getContainer={getContainer}
            ></MiniHardwareAction>
          ) : (
            <MiniCommonAction
              directSubmit={directSubmit}
              isMiniSignTx
              key={gasMethod}
              task={task}
              account={account}
              gasLess={useGasLess && !payGasByGasAccount}
              {...props}
              disabledProcess={overWriteDisabledProcess}
              enableTooltip={
                payGasByGasAccount
                  ? false
                  : useGasLess
                  ? false
                  : props.enableTooltip
              }
              gasLessThemeColor={
                isDarkTheme
                  ? gasLessConfig?.dark_color
                  : gasLessConfig?.theme_color
              }
              footer={footer}
            />
          )}
          {bunkerSealed ? <BunkerSealedTip account={account} /> : null}
        </div>
      </section>
    </div>
  );
};
