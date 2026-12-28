import { Account } from '@/background/service/preference';
import { useSecurityEngineStore } from '@/ui/state/securityEngine';
import { useShallow } from 'zustand/react/shallow';
import { useWallet } from '@/ui/utils';
import { Chain } from '@/types/chain';
import { Result } from '@rabby-wallet/rabby-security-engine';
import { Level } from '@rabby-wallet/rabby-security-engine/dist/rules';
import { ConnectedSite } from 'background/service/permission';
import clsx from 'clsx';
import { INTERNAL_REQUEST_ORIGIN, SecurityEngineLevel } from 'consts';
import React, { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AccountInfo } from './AccountInfo';
import { ActionGroup, Props as ActionGroupProps } from './ActionGroup';
import { useThemeMode } from '@/ui/hooks/usePreference';
import { findChain, getEthChain } from '@/utils/chain';
import {
  GasLessNotEnough,
  GasLessActivityToSign,
  GasLessConfig,
  GasAccountTips,
} from './GasLessComponents';
import { GasAccountCheckResult } from '@/background/service/openapi';
import { shouldShowGasLessNotEnough } from './gasAccountDecision';
import { isApprovalProcessDisabled } from './securityGate';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconTerminal } from '@/ui/assets/dashboard/panel/terminal-cc.svg';
import { ReactComponent as RcIconExternal } from '@/ui/assets/open-external-cc.svg';
import { useApprovalUtils } from '../../hooks/useApprovalUtils';
import styles from './FooterBar.module.css';

interface Props extends Omit<ActionGroupProps, 'account'> {
  chain?: Chain;
  gnosisAccount?: Account;
  account: Account;
  securityLevel?: Level;
  origin?: string;
  originLogo?: string;
  hasUnProcessSecurityResult?: boolean;
  securityBlocked?: boolean;
  hasShadow?: boolean;
  isTestnet?: boolean;
  engineResults?: Result[];
  onIgnoreAllRules(): void;
  useGasLess?: boolean;
  showGasLess?: boolean;
  enableGasLess?: () => void;
  canUseGasLess?: boolean;
  Header?: React.ReactNode;
  gasLessFailedReason?: string;
  isWatchAddr?: boolean;
  gasLessConfig?: GasLessConfig;
  isGasNotEnough?: boolean;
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
  preserveApprovalContext?: boolean;
  gasTipsApprovalUiStyle?: boolean;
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

export const FooterBar: React.FC<Props> = ({
  origin,
  originLogo,
  gnosisAccount,
  account: currentAccount,
  securityLevel,
  engineResults = [],
  hasUnProcessSecurityResult,
  securityBlocked = false,
  hasShadow = false,
  showGasLess = false,
  useGasLess = false,
  canUseGasLess = false,
  onIgnoreAllRules,
  enableGasLess,
  Header,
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
  preserveApprovalContext = false,
  gasTipsApprovalUiStyle = false,
  ...props
}) => {
  const [
    connectedSite,
    setConnectedSite,
  ] = React.useState<ConnectedSite | null>(null);
  const account = gnosisAccount || currentAccount;
  const wallet = useWallet();
  const { t } = useTranslation();
  const { onOpenTerminal, transferringTerminal } = useApprovalUtils() || {};
  const showTerminal = !gnosisAccount && !!onOpenTerminal;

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

  useEffect(() => {
    if (origin) {
      wallet.getConnectedSite(origin).then((site) => {
        site && setConnectedSite(site);
      });
    }
  }, [origin, wallet]);

  const { isDarkTheme } = useThemeMode();
  const showGasLessNotEnoughTip =
    showGasLess &&
    !payGasByGasAccount &&
    (!securityLevel || !hasUnProcessSecurityResult) &&
    !canUseGasLess &&
    !isWatchAddr &&
    shouldShowGasLessNotEnough({
      showGasLess,
      isGasNotEnough: !!props.isGasNotEnough,
      payGasByGasAccount,
      canUseGasLess,
    });
  const showNativePendingHardwareGasAccountTip =
    showGasLess &&
    !payGasByGasAccount &&
    (!securityLevel || !hasUnProcessSecurityResult) &&
    !canUseGasLess &&
    !isWatchAddr &&
    !!props.isGasNotEnough;

  const processDisabled = isApprovalProcessDisabled({
    securityBlocked,
    hasUnprocessedSecurityResult:
      !!securityLevel && !!hasUnProcessSecurityResult,
    payGasByGasAccount,
    gasAccountCanPay,
    useGasLess,
    disabledProcess: props.disabledProcess,
  });
  // Secure Terminal runs its own Security Engine for external requests (failing
  // closed during loading/errors and requiring per-approval acknowledgement for
  // DANGER/WARNING). Forward a hard background block only for unprocessed
  // FORBIDDEN risks.
  const popupSecurityBlocked =
    securityLevel === Level.FORBIDDEN && !!hasUnProcessSecurityResult;
  const tooltipEnabled =
    payGasByGasAccount || useGasLess ? false : props.enableTooltip;
  // Keep the disabled reason tooltip open instead of showing it on hover.
  const showDisabledReason =
    processDisabled && !!tooltipEnabled && !!props.tooltipContent;

  if (!account) {
    return null;
  }

  return (
    <div className="relative">
      {!isDarkTheme && (
        <div className={clsx(styles.shadow, hasShadow && styles.shadowShow)} />
      )}
      <section
        className={cn(styles.wrapper, {
          'is-darkmode': hasShadow,
          'pt-[20px]': !Header && !showTerminal,
          'pt-6': showTerminal,
        })}
      >
        {showTerminal && (
          <div className="mb-12 border-b border-solid border-r-neutral-line pb-6">
            <button
              type="button"
              disabled={transferringTerminal}
              aria-busy={transferringTerminal}
              onClick={() =>
                void onOpenTerminal(
                  popupSecurityBlocked ? { securityBlocked: true } : undefined
                )
              }
              className="flex min-h-[32px] w-full cursor-pointer items-center justify-center gap-6 rounded-[8px] px-8 py-6 text-13 font-medium leading-[18px] text-r-blue-default transition-colors enabled:hover:bg-r-blue-light-1 enabled:active:bg-r-blue-light-2 focus-visible:outline-2 focus-visible:outline-r-blue-default disabled:cursor-wait disabled:opacity-60"
            >
              <RcIconTerminal
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="h-18 w-18 shrink-0"
              />
              <span className="min-w-0 text-center">
                {t('page.terminal.openInTerminal')}
              </span>
              {transferringTerminal ? (
                <span
                  aria-hidden="true"
                  className="h-12 w-12 shrink-0 rounded-full border-2 border-solid border-current border-t-transparent motion-safe:animate-spin"
                />
              ) : (
                <RcIconExternal
                  aria-hidden="true"
                  className="h-12 w-12 shrink-0"
                />
              )}
            </button>
          </div>
        )}
        {Header}
        <AccountInfo
          chain={props.chain}
          account={account}
          isTestnet={props.isTestnet}
        />
        <ActionGroup
          key={gasMethod}
          account={account}
          gasLess={useGasLess && !payGasByGasAccount}
          {...props}
          disabledProcess={processDisabled}
          enableTooltip={tooltipEnabled}
          tooltipVisible={showDisabledReason}
          gasLessThemeColor={
            isDarkTheme ? gasLessConfig?.dark_color : gasLessConfig?.theme_color
          }
        />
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
              approvalUiStyle={gasTipsApprovalUiStyle}
              nativeTokenInsufficient={!!props.isGasNotEnough}
              gasAccountCost={gasAccountCost}
              gasAccountAddress={gasAccountAddress}
              canGotoUseGasAccount={canGotoUseGasAccount}
              onChangeGasAccount={onChangeGasAccount}
              canDepositUseGasAccount={canDepositUseGasAccount}
              onOpenGasAccountDeposit={onOpenGasAccountDeposit}
              disableGasAccountDeposit={disableGasAccountDeposit}
              preserveApprovalContext={preserveApprovalContext}
            />
          ) : null
        ) : null}

        {showNativePendingHardwareGasAccountTip ? (
          <GasAccountTips
            approvalUiStyle={gasTipsApprovalUiStyle}
            gasAccountCost={gasAccountCost}
            gasAccountAddress={gasAccountAddress}
            isWalletConnect={isWalletConnect}
            noCustomRPC={noCustomRPC}
            nativeTokenInsufficient={!!props.isGasNotEnough}
            onOpenGasAccountDeposit={onOpenGasAccountDeposit}
            disableGasAccountDeposit={disableGasAccountDeposit}
            onChangeGasAccount={onChangeGasAccount}
            preserveApprovalContext={preserveApprovalContext}
            pendingHardwareOnly
          />
        ) : null}

        {payGasByGasAccount && !gasAccountCanPay ? (
          <GasAccountTips
            approvalUiStyle={gasTipsApprovalUiStyle}
            gasAccountCost={gasAccountCost}
            gasAccountAddress={gasAccountAddress}
            isWalletConnect={isWalletConnect}
            noCustomRPC={noCustomRPC}
            nativeTokenInsufficient={!!props.isGasNotEnough}
            onOpenGasAccountDeposit={onOpenGasAccountDeposit}
            disableGasAccountDeposit={disableGasAccountDeposit}
            onChangeGasAccount={onChangeGasAccount}
            preserveApprovalContext={preserveApprovalContext}
          />
        ) : null}
      </section>
    </div>
  );
};
