/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useEffect, useMemo } from 'react';
import { Switch } from 'antd';
import { useMemoizedFn } from 'ahooks';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { CUSTOM_RPC_ENABLED, LANGS, ThemeModes } from 'consts';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { ReactComponent as RcIconCustomRPC } from 'ui/assets/dashboard/custom-rpc.svg';
import { ReactComponent as RcIconCustomTestnet } from 'ui/assets/dashboard/icon-custom-testnet.svg';
import { ReactComponent as RcIconPreferMetamask } from 'ui/assets/dashboard/icon-prefer-metamask.svg';
import { ReactComponent as RcIconAutoLock } from 'ui/assets/dashboard/settings/icon-auto-lock.svg';
import { ReactComponent as RcIconSwitchPwdForNonWhitelistedTx } from 'ui/assets/dashboard/settings/switch-password-non-whitelisted-tx.svg';
import { ReactComponent as RcIconDappSwitchAddress } from 'ui/assets/dashboard/dapp-switch-address.svg';
import { ReactComponent as RcIconThemeMode } from 'ui/assets/settings/theme-mode.svg';
import { ReactComponent as RcIconCurrency } from 'ui/assets/settings/currency.svg';
import { ReactComponent as RCIconBiometric } from 'ui/assets/dashboard/settings/biometric.svg';
import { ReactComponent as RcIconPerps } from 'ui/assets/dashboard/panel/perps-float-cc.svg';
import { ReactComponent as RcIconClear } from 'ui/assets/icon-clear.svg';
import { ReactComponent as RcIconI18n } from 'ui/assets/dashboard/settings/i18n.svg';
import { ReactComponent as RcIconRemovedToken } from 'ui/assets/settings/removed-token.svg';
import { ReactComponent as RcIconClearSigningCC } from 'ui/assets/dashboard/settings/clear-signing-cc.svg';
import { ReactComponent as RcIconDataAnalysisCC } from 'ui/assets/dashboard/settings/data-analysis-cc.svg';
import { ReactComponent as RcIconExtraFeeProtectionCC } from 'ui/assets/dashboard/settings/extra-fee-protection-cc.svg';
import { isExtraFeeProtectionOn } from '@/utils/extraFeeProtection';
import { useCurrency } from '@/ui/hooks/useCurrency';
import {
  SettingValueWithArrow,
  TitleWithInfoTooltip,
} from '../components/SettingRowParts';
import { useAutoLockOptions } from '../hooks/useAutoLockOptions';
import { useAsyncSwitch } from '../hooks/useAsyncSwitch';
import type { BiometricUnlock } from '../hooks/useBiometricUnlock';
import { usePerpsWidgetSwitch } from '../hooks/usePerpsWidgetSwitch';
import type { OpenSettingsPanel, SettingGroup, SettingItem } from '../types';

/** The "Settings" group: security switches and display preferences. */
export const usePreferenceGroup = ({
  visible,
  openPanel,
  biometric,
  onOpenNonWhitelistedTxPwdModal,
  removedTokenCount,
  openRemovedTokenPopup,
}: {
  visible?: boolean;
  openPanel: OpenSettingsPanel;
  biometric: BiometricUnlock;
  onOpenNonWhitelistedTxPwdModal: () => void;
  removedTokenCount: number;
  openRemovedTokenPopup: () => void;
}): SettingGroup => {
  const { t } = useTranslation();
  const history = useHistory();
  const dispatch = useRabbyDispatch();

  const perpsWidgetSwitch = usePerpsWidgetSwitch();

  const autoLockTime = useRabbySelector(
    (state) => state.preference.autoLockTime || 0
  );
  const isEnabledPwdForNonWhitelistedTx = useRabbySelector(
    (state) => state.preference.isEnabledPwdForNonWhitelistedTx
  );
  const isEnabledDappAccount = useRabbySelector(
    (state) => state.preference.isEnabledDappAccount
  );
  const isLedgerClearSigningEnabled = useRabbySelector(
    (state) => !!state.preference.isLedgerClearSigningEnabled
  );
  const isExtraFeeProtectionEnabled = useRabbySelector((state) =>
    isExtraFeeProtectionOn(state.preference.isExtraFeeProtectionEnabled)
  );
  const userDataTrackingOptOut = useRabbySelector(
    (state) => state.preference.userDataTrackingOptOut
  );
  const locale = useRabbySelector((state) => state.preference.locale);
  const themeMode = useRabbySelector((state) => state.preference.themeMode);

  const { currency, syncCurrencyList } = useCurrency();

  useEffect(() => {
    if (!visible) return;
    syncCurrencyList();
  }, [visible, syncCurrencyList]);

  const AUTO_LOCK_OPTIONS = useAutoLockOptions();
  const autoLockTimeLabel = useMemo(() => {
    return (
      AUTO_LOCK_OPTIONS.find((item) => item.value === autoLockTime)?.label ||
      `${autoLockTime} minutes`
    );
  }, [autoLockTime, AUTO_LOCK_OPTIONS]);

  const langLabel = useMemo(() => {
    return LANGS.find((item) => item.code === locale)?.name;
  }, [locale]);

  const [extraFeePending, toggleExtraFeeProtection] = useAsyncSwitch(
    async () => {
      if (isExtraFeeProtectionEnabled) {
        await dispatch.preference.disableExtraFeeProtection();
      } else {
        await dispatch.preference.enableExtraFeeProtection();
      }
    }
  );

  const [
    clearSigningPending,
    toggleLedgerClearSigning,
  ] = useAsyncSwitch((checked: boolean) =>
    dispatch.preference.setIsLedgerClearSigningEnabled(checked)
  );

  const [
    dataAnalysisPending,
    toggleDataAnalysis,
  ] = useAsyncSwitch((checked: boolean) =>
    dispatch.preference.setUserDataTrackingOptOut(!checked)
  );

  const handleEnableDappAccount = useMemoizedFn(() => {
    if (isEnabledDappAccount) {
      dispatch.preference.enableDappAccount(false);
    } else {
      openPanel('dappAccount');
    }
  });

  const items: SettingItem[] = [
    // Biometric unlock is being sunset: only shown to users who already
    // enabled it, so they can turn it off.
    ...(biometric.enabled
      ? [
          {
            leftIcon: RCIconBiometric,
            leftIconClassName: 'text-r-neutral-body',
            // Target of `autoScrollToBiometric` in ../index.tsx.
            className: 'js-setting-biometric',
            content: t('page.dashboard.settings.settings.biometricUnlock'),
            rightIcon: (
              <Switch
                checked
                disabled={biometric.busy}
                loading={biometric.busy}
                onChange={biometric.onSettingsChange}
              />
            ),
          },
        ]
      : []),
    {
      leftIcon: RcIconPerps,
      leftIconClassName: 'text-r-neutral-body',
      className: 'js-setting-perps-widget',
      content: t('page.dashboard.settings.settings.perpsFloatWidget'),
      rightIcon: <Switch {...perpsWidgetSwitch} />,
    },
    {
      leftIcon: RcIconSwitchPwdForNonWhitelistedTx,
      // Password for non-whitelisted transfers. The switch never flips the
      // preference itself: both directions go through the password modal.
      content: t(
        'page.dashboard.settings.settings.switchPasswordForNonWhitelistedTx'
      ),
      rightIcon: (
        <Switch
          checked={isEnabledPwdForNonWhitelistedTx}
          onChange={onOpenNonWhitelistedTxPwdModal}
        />
      ),
    },
    {
      leftIcon: RcIconExtraFeeProtectionCC,
      leftIconClassName: 'text-r-neutral-body',
      content: (
        <TitleWithInfoTooltip
          title={t('page.dashboard.settings.settings.extraFeeProtection')}
          tooltip={t('page.dashboard.settings.settings.extraFeeProtectionDesc')}
        />
      ),
      rightIcon: (
        <Switch
          checked={isExtraFeeProtectionEnabled}
          onChange={toggleExtraFeeProtection}
          loading={extraFeePending}
          disabled={extraFeePending}
        />
      ),
    },
    {
      leftIcon: RcIconClearSigningCC,
      leftIconClassName: 'text-r-neutral-body',
      content: t('page.dashboard.settings.settings.ledgerClearSigning'),
      rightIcon: (
        <Switch
          checked={isLedgerClearSigningEnabled}
          onChange={toggleLedgerClearSigning}
          loading={clearSigningPending}
          disabled={clearSigningPending}
        />
      ),
    },
    {
      leftIcon: RcIconDappSwitchAddress,
      content: t('page.dashboard.settings.settings.enableDappAccount'),
      rightIcon: (
        <Switch
          checked={isEnabledDappAccount}
          onChange={handleEnableDappAccount}
        />
      ),
    },
    {
      leftIcon: RcIconDataAnalysisCC,
      leftIconClassName: 'text-r-neutral-body',
      content: (
        <TitleWithInfoTooltip
          title={t('page.dashboard.settings.settings.helpImproveRabby')}
          tooltip={t('page.dashboard.settings.settings.helpImproveRabbyDesc')}
        />
      ),
      rightIcon: (
        <Switch
          checked={!userDataTrackingOptOut}
          onChange={toggleDataAnalysis}
          loading={dataAnalysisPending}
          disabled={dataAnalysisPending}
        />
      ),
    },
    {
      leftIcon: RcIconCustomTestnet,
      content: t('page.dashboard.settings.settings.customTestnet'),
      onClick: () => {
        history.push('/custom-testnet');
      },
    },
    ...(CUSTOM_RPC_ENABLED
      ? [
          {
            leftIcon: RcIconCustomRPC,
            content: t('page.dashboard.settings.settings.customRpc'),
            onClick: () => {
              history.push('/custom-rpc');
            },
          },
        ]
      : []),
    {
      leftIcon: RcIconI18n,
      content: t('page.dashboard.settings.settings.currentLanguage'),
      onClick: () => {
        openPanel('lang');
      },
      rightIcon: <SettingValueWithArrow value={langLabel} />,
    },
    ...(removedTokenCount
      ? [
          {
            leftIcon: RcIconRemovedToken,
            leftIconClassName: 'text-r-neutral-body [&_path]:stroke-current',
            content: t('page.dashboard.settings.removedToken.title'),
            onClick: () => {
              openRemovedTokenPopup();
            },
            rightIcon: (
              <SettingValueWithArrow
                value={removedTokenCount}
                asButton={false}
              />
            ),
          },
        ]
      : []),
    {
      leftIcon: RcIconCurrency,
      content: t('page.dashboard.settings.settings.currency'),
      onClick: () => {
        openPanel('currency');
      },
      rightIcon: <SettingValueWithArrow value={currency.code} />,
    },
    {
      leftIcon: RcIconThemeMode,
      content: t('page.dashboard.settings.settings.toggleThemeMode'),
      onClick: () => {
        openPanel('themeMode');
      },
      rightIcon: (
        <SettingValueWithArrow
          value={
            ThemeModes.find((item) => item.code === themeMode)?.name || '-'
          }
        />
      ),
    },
    {
      leftIcon: RcIconPreferMetamask,
      content: (
        <div className="text-[13px]">
          {t('page.dashboard.settings.settings.metamaskMode')}
        </div>
      ),
      onClick: () => {
        history.push('/metamask-mode-dapps');
      },
    },
    {
      leftIcon: RcIconAutoLock,
      content: t('page.dashboard.settings.autoLockTime'),
      onClick: () => {
        openPanel('autoLock');
      },
      rightIcon: <SettingValueWithArrow value={autoLockTimeLabel} />,
    },
    {
      leftIcon: RcIconClear,
      content: t('page.dashboard.settings.clearPending'),
      onClick: () => {
        openPanel('resetAccount');
      },
    },
  ];

  return {
    label: t('page.dashboard.settings.settings.label'),
    items,
  };
};
