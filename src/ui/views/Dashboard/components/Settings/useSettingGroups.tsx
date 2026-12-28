/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useEffect, useState } from 'react';
import { Button, message, Modal, Switch } from 'antd';
import { useMemoizedFn } from 'ahooks';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { CUSTOM_RPC_ENABLED, LANGS, ThemeModes } from 'consts';
import { useChainsStore } from '@/ui/state/chains';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import IconTwitterHover from 'ui/assets/twitter-hover.svg';
import { ReactComponent as RcIconTwitter } from 'ui/assets/twitter.svg';
import { ReactComponent as RcIconActivities } from 'ui/assets/dashboard/activities.svg';
import { ReactComponent as RcIconAddresses } from 'ui/assets/dashboard/addresses.svg';
import { ReactComponent as RcIconLockWallet } from 'ui/assets/dashboard/settings/lock.svg';
import { ReactComponent as RcIconEcosystemCC } from 'ui/assets/settings/echosystem-cc.svg';
import { ReactComponent as RcIconRabbyMobileCC } from 'ui/assets/settings/IconMobileSync-cc.svg';
import { ReactComponent as RcIconSettingsSearchDapps } from 'ui/assets/dashboard/settings/search.svg';
import { ReactComponent as RcIconSettingsFeatureConnectedDapps } from 'ui/assets/dashboard/settings/connected-dapps.svg';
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
import { ReactComponent as RcIconClearCC } from 'ui/assets/icon-clear-cc.svg';
import { ReactComponent as RcIconServerCC } from 'ui/assets/server-cc.svg';
import { ReactComponent as RcIconSettingsGitForkCC } from 'ui/assets/dashboard/settings/git-fork-cc.svg';
import { ReactComponent as RcIconSettingsCodeCC } from 'ui/assets/dashboard/settings/code-cc.svg';
import { ReactComponent as RcIconSettingsAboutFollowUs } from 'ui/assets/dashboard/settings/follow-us.svg';
import { ReactComponent as RcIconSettingsAboutSupporetedChains } from 'ui/assets/dashboard/settings/supported-chains.svg';
import { ReactComponent as RcIconSettingsAboutVersion } from 'ui/assets/dashboard/settings/version.svg';
import { ReactComponent as RcIconFeedback } from 'ui/assets/dashboard/settings/feedback.svg';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import {
  detectClientOS,
  openInTab,
  openInternalPageInTab,
  useWallet,
} from 'ui/utils';
import { isExtraFeeProtectionOn } from '@/utils/extraFeeProtection';
import { useCurrency } from '@/ui/hooks/useCurrency';
import { sendPersonalMessage } from '@/ui/utils/sendPersonalMessage';
import { useMakeMockDataForRateGuideExposure } from '@/ui/component/RateModal/hooks';
import { PERPS_TEST_INCLUDE_WATCH_KEY } from '@/ui/views/Perps/components/SelectAddressList';
import {
  SettingArrowIcon,
  SettingValueWithArrow,
  TitleWithInfoTooltip,
} from './components/SettingRowParts';
import { useAutoLockOptions } from './components/OptionPanels';
import { useBiometricUnlock } from './hooks/useBiometricUnlock';
import type { SettingGroup, SettingsPanelKey } from './types';

const { confirm } = Modal;

const useAsyncSwitch = <Args extends unknown[]>(
  action: (...args: Args) => unknown
) => {
  const [pending, setPending] = useState(false);

  const onChange = useMemoizedFn(async (...args: Args) => {
    try {
      setPending(true);
      await action(...args);
    } catch (error) {
      message.error((error as Error)?.message || 'Failed to update setting');
    } finally {
      setPending(false);
    }
  });

  return { loading: pending, disabled: pending, onChange };
};

export const useSettingGroups = ({
  visible,
  openPanel,
  onOpenNonWhitelistedTxPwdModal,
  removedTokenCount,
  openRemovedTokenPopup,
  hasNewVersion,
  onCheckUpdate,
}: {
  visible?: boolean;
  openPanel: (key: SettingsPanelKey) => void;
  onOpenNonWhitelistedTxPwdModal: () => void;
  removedTokenCount: number;
  openRemovedTokenPopup: () => void;
  hasNewVersion: boolean;
  onCheckUpdate: () => void;
}): SettingGroup[] => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();
  const biometric = useBiometricUnlock();

  const [perpsWidgetEnabled, setPerpsWidgetEnabled] = useState(false);
  const perpsWidgetSwitch = useAsyncSwitch(async (checked: boolean) => {
    await wallet.setPerpsWidgetEnabled(checked);
    setPerpsWidgetEnabled(checked);
  });
  useEffect(() => {
    wallet
      .getPerpsWidgetEnabled()
      .then((v) => setPerpsWidgetEnabled(!!v))
      .catch(() => {});
  }, [wallet]);

  const chainCount = useChainsStore((state) => state.mainnetList.length);
  const preference = useRabbySelector((state) => state.preference);
  const autoLockTime = preference.autoLockTime || 0;
  const isLedgerClearSigningEnabled = !!preference.isLedgerClearSigningEnabled;
  const isExtraFeeProtectionEnabled = isExtraFeeProtectionOn(
    preference.isExtraFeeProtectionEnabled
  );

  const { currency, syncCurrencyList } = useCurrency();
  useEffect(() => {
    if (!visible) return;
    syncCurrencyList();
  }, [visible, syncCurrencyList]);

  const autoLockOptions = useAutoLockOptions();
  const autoLockTimeLabel =
    autoLockOptions.find((item) => item.value === autoLockTime)?.label ||
    `${autoLockTime} minutes`;

  const extraFeeSwitch = useAsyncSwitch(async () => {
    if (isExtraFeeProtectionEnabled) {
      await dispatch.preference.disableExtraFeeProtection();
    } else {
      await dispatch.preference.enableExtraFeeProtection();
    }
  });
  const clearSigningSwitch = useAsyncSwitch((checked: boolean) =>
    dispatch.preference.setIsLedgerClearSigningEnabled(checked)
  );
  const dataAnalysisSwitch = useAsyncSwitch((checked: boolean) =>
    dispatch.preference.setUserDataTrackingOptOut(!checked)
  );

  const [perpsIncludeWatchForTest, setPerpsIncludeWatchForTest] = useState(
    () => localStorage.getItem(PERPS_TEST_INCLUDE_WATCH_KEY) === '1'
  );
  const {
    mockExposureRateGuide,
    resetExposureRateGuide,
  } = useMakeMockDataForRateGuideExposure();

  const featureGroup: SettingGroup = {
    label: t('page.dashboard.settings.features.label'),
    items: [
      {
        leftIcon: RcIconLockWallet,
        content: t('page.dashboard.settings.features.lockWallet'),
        rightIcon: (
          <div className="flex items-center gap-4">
            {(detectClientOS() === 'darwin' ? ['⌘', 'L'] : ['Ctrl', 'L']).map(
              (label) => (
                <span
                  key={label}
                  className="w-20 h-20 rounded-[4px] bg-rb-neutral-line text-r-neutral-body text-14 leading-[20px] text-center whitespace-nowrap"
                >
                  {label}
                </span>
              )
            )}
            <SettingArrowIcon />
          </div>
        ),
        onClick: async () => {
          await wallet.lockWallet();
          navigate('/unlock');
        },
      },
      {
        leftIcon: RcIconActivities,
        content: t('page.dashboard.settings.features.signatureRecord'),
        onClick: () => navigate('/activities'),
      },
      {
        leftIcon: RcIconAddresses,
        content: t('page.dashboard.settings.features.manageAddress'),
        onClick: () => navigate('/settings/address'),
      },
      {
        leftIcon: RcIconEcosystemCC,
        leftIconClassName: 'text-r-neutral-body',
        content: t('page.dashboard.settings.features.ecosystem'),
        onClick: () => openPanel('ecosystem'),
      },
      {
        leftIcon: RcIconRabbyMobileCC,
        leftIconClassName: 'text-r-neutral-body w-24 h-24',
        leftIconStyle: { marginRight: '-2px', marginLeft: '-2px' },
        content: t('page.dashboard.home.panel.mobile'),
        onClick: () => openInternalPageInTab('sync'),
      },
      {
        leftIcon: RcIconSettingsSearchDapps,
        content: t('page.dashboard.settings.features.searchDapps'),
        onClick: () => openInternalPageInTab('dapp-search'),
      },
      {
        leftIcon: RcIconSettingsFeatureConnectedDapps,
        content: t('page.dashboard.settings.features.connectedDapp'),
        onClick: () => openPanel('connectedDapps'),
      },
    ],
  };

  const preferenceGroup: SettingGroup = {
    label: t('page.dashboard.settings.settings.label'),
    items: [
      // Biometric unlock is being sunset: only shown to users who already
      // enabled it, so they can turn it off.
      ...(biometric.enabled
        ? [
            {
              leftIcon: RCIconBiometric,
              leftIconClassName: 'text-r-neutral-body',
              // Target of `autoScrollToBiometric` in ./index.tsx.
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
        rightIcon: (
          <Switch checked={perpsWidgetEnabled} {...perpsWidgetSwitch} />
        ),
      },
      {
        leftIcon: RcIconSwitchPwdForNonWhitelistedTx,
        content: t(
          'page.dashboard.settings.settings.switchPasswordForNonWhitelistedTx'
        ),
        rightIcon: (
          <Switch
            checked={preference.isEnabledPwdForNonWhitelistedTx}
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
            tooltip={t(
              'page.dashboard.settings.settings.extraFeeProtectionDesc'
            )}
          />
        ),
        rightIcon: (
          <Switch checked={isExtraFeeProtectionEnabled} {...extraFeeSwitch} />
        ),
      },
      {
        leftIcon: RcIconClearSigningCC,
        leftIconClassName: 'text-r-neutral-body',
        content: t('page.dashboard.settings.settings.ledgerClearSigning'),
        rightIcon: (
          <Switch
            checked={isLedgerClearSigningEnabled}
            {...clearSigningSwitch}
          />
        ),
      },
      {
        leftIcon: RcIconDappSwitchAddress,
        content: t('page.dashboard.settings.settings.enableDappAccount'),
        rightIcon: (
          <Switch
            checked={preference.isEnabledDappAccount}
            onChange={() => {
              if (preference.isEnabledDappAccount) {
                dispatch.preference.enableDappAccount(false);
              } else {
                openPanel('dappAccount');
              }
            }}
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
            checked={!preference.userDataTrackingOptOut}
            {...dataAnalysisSwitch}
          />
        ),
      },
      {
        leftIcon: RcIconCustomTestnet,
        content: t('page.dashboard.settings.settings.customTestnet'),
        onClick: () => navigate('/custom-testnet'),
      },
      ...(CUSTOM_RPC_ENABLED
        ? [
            {
              leftIcon: RcIconCustomRPC,
              content: t('page.dashboard.settings.settings.customRpc'),
              onClick: () => navigate('/custom-rpc'),
            },
          ]
        : []),
      {
        leftIcon: RcIconI18n,
        content: t('page.dashboard.settings.settings.currentLanguage'),
        onClick: () => openPanel('lang'),
        rightIcon: (
          <SettingValueWithArrow
            value={LANGS.find((item) => item.code === preference.locale)?.name}
          />
        ),
      },
      ...(removedTokenCount
        ? [
            {
              leftIcon: RcIconRemovedToken,
              leftIconClassName: 'text-r-neutral-body [&_path]:stroke-current',
              content: t('page.dashboard.settings.removedToken.title'),
              onClick: () => openRemovedTokenPopup(),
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
        onClick: () => openPanel('currency'),
        rightIcon: <SettingValueWithArrow value={currency.code} />,
      },
      {
        leftIcon: RcIconThemeMode,
        content: t('page.dashboard.settings.settings.toggleThemeMode'),
        onClick: () => openPanel('themeMode'),
        rightIcon: (
          <SettingValueWithArrow
            value={
              ThemeModes.find((item) => item.code === preference.themeMode)
                ?.name || '-'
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
        onClick: () => navigate('/metamask-mode-dapps'),
      },
      {
        leftIcon: RcIconAutoLock,
        content: t('page.dashboard.settings.autoLockTime'),
        onClick: () => openPanel('autoLock'),
        rightIcon: <SettingValueWithArrow value={autoLockTimeLabel} />,
      },
      {
        leftIcon: RcIconClear,
        content: t('page.dashboard.settings.clearPending'),
        onClick: () => openPanel('resetAccount'),
      },
    ],
  };

  const debugKitsGroup: SettingGroup = {
    label: 'Debug Kits (Not present on production)',
    items: [
      {
        leftIcon: RCIconBiometric,
        leftIconClassName: 'text-r-neutral-body',
        content: <span>Biometric Unlock (for testing)</span>,
        rightIcon: (
          <Switch
            checked={biometric.enabled}
            disabled={biometric.busy}
            loading={biometric.busy}
            onChange={biometric.onDebugChange}
          />
        ),
      },
      {
        leftIcon: RcIconServerCC,
        content: <span>{t('page.dashboard.settings.backendServiceUrl')}</span>,
        onClick: () => openPanel('openApi'),
      },
      {
        leftIcon: RcIconServerCC,
        content: <span>Sync chain list</span>,
        onClick: () => {
          wallet.syncMainnetChainList({ force: true });
          message.success('success');
        },
      },
      {
        leftIcon: RcIconClearCC,
        content: <span>{t('page.dashboard.settings.clearWatchMode')}</span>,
        onClick: () => {
          confirm({
            className: 'modal-support-darkmode',
            title: t('page.dashboard.settings.warning'),
            content: t('page.dashboard.settings.clearWatchAddressContent'),
            onOk() {
              wallet.clearWatchMode();
            },
          });
        },
      },
      {
        leftIcon: RcIconSettingsCodeCC,
        content: <div className="shrink-0">Mock Exposure Rate Guidance</div>,
        rightIcon: (
          <div className="flex items-center justify-end gap-8">
            <Button
              type="link"
              danger
              onClick={(evt) => {
                evt.preventDefault();
                mockExposureRateGuide();
                message.success({
                  className: 'toast-message-2025',
                  content: 'Mock exposure rate guide data',
                });
              }}
            >
              Mock
            </Button>
            <Button
              type="primary"
              ghost
              onClick={(evt) => {
                evt.preventDefault();
                resetExposureRateGuide();
                message.success({
                  className: 'toast-message-2025',
                  content: 'Reset exposure rate guide mock data',
                });
              }}
            >
              Reset
            </Button>
          </div>
        ),
      },
      {
        leftIcon: RcIconSettingsGitForkCC,
        content: <span>Git Build Hash</span>,
        rightIcon: (
          <span className="text-14 mr-[8px]">
            {process.env.RABBY_BUILD_GIT_HASH}
          </span>
        ),
      },
      {
        leftIcon: RcIconSettingsGitForkCC,
        content: <span>CreateAgent Wallet</span>,
        onClick: async () => {
          const currentAddress =
            (await wallet.getCurrentAccount())?.address || '';
          await wallet.createPerpsAgentWallet(currentAddress);
        },
      },
      {
        leftIcon: RcIconSettingsGitForkCC,
        content: 'Test sendPersonalMessage',
        onClick: async () => {
          const currentAddress =
            (await wallet.getCurrentAccount())?.address || '';
          const result = await sendPersonalMessage({
            data: [
              '0x4578616d706c652060706572736f6e616c5f7369676e60206d657373616765',
              currentAddress,
              'Example password',
            ],
            wallet,
            onProgress: (progress) => {
              message.success('sendPersonalMessage progress: ' + progress);
            },
          });
          message.success('sendPersonalMessage result: ' + result.txHash);
        },
      },
      {
        leftIcon: RcIconSettingsGitForkCC,
        content: 'Reset Perps Store',
        onClick: async () => {
          await wallet.resetPerpsStore();
          message.success('Perps Store reset successfully');
          setTimeout(() => window.close(), 1500);
        },
      },
      {
        leftIcon: RcIconSettingsCodeCC,
        content: <span>Perps Accounts Include Watch Address</span>,
        rightIcon: (
          <Switch
            checked={perpsIncludeWatchForTest}
            onChange={(checked) => {
              if (checked) {
                localStorage.setItem(PERPS_TEST_INCLUDE_WATCH_KEY, '1');
              } else {
                localStorage.removeItem(PERPS_TEST_INCLUDE_WATCH_KEY);
              }
              setPerpsIncludeWatchForTest(checked);
            }}
          />
        ),
      },
    ],
  };

  const aboutGroup: SettingGroup = {
    label: t('page.dashboard.settings.aboutUs'),
    items: [
      {
        leftIcon: RcIconFeedback,
        content: t('page.dashboard.home.panel.feedback'),
        onClick: () => openInTab('https://support.rabby.io/en/'),
      },
      {
        leftIcon: RcIconSettingsAboutVersion,
        content: t('page.dashboard.settings.currentVersion'),
        onClick: () => onCheckUpdate(),
        rightIcon: (
          <>
            <span
              className="text-14 mr-[8px] text-r-neutral-foot"
              role="button"
              onClick={(evt) => {
                evt.stopPropagation();
                onCheckUpdate();
              }}
            >
              {process.env.release}
              <span
                className={clsx(
                  'text-r-red-default ml-2',
                  !hasNewVersion && 'hidden'
                )}
              >
                (
                <span
                  className="underline"
                  role="button"
                  onClick={(evt) => {
                    evt.stopPropagation();
                    onCheckUpdate();
                  }}
                >
                  {t('page.dashboard.settings.updateAvailable')}
                </span>
                )
              </span>
            </span>
            <SettingArrowIcon />
          </>
        ),
      },
      {
        leftIcon: RcIconSettingsAboutSupporetedChains,
        content: t('page.dashboard.settings.supportedChains'),
        onClick: () => navigate('/settings/chain-list'),
        rightIcon: <SettingValueWithArrow value={chainCount} />,
      },
      {
        leftIcon: RcIconSettingsAboutFollowUs,
        content: t('page.dashboard.settings.followUs'),
        rightIcon: (
          <a
            href="https://twitter.com/rabby_io"
            target="_blank"
            rel="noreferrer"
            className="ml-12 group"
          >
            <ThemeIcon
              src={RcIconTwitter}
              className="w-20 group-hover:w-0 group-hover:h-0 group-hover:overflow-hidden"
            />
            <ThemeIcon
              src={IconTwitterHover}
              className="w-0 h-0 overflow-hidden group-hover:w-20 group-hover:h-20"
            />
          </a>
        ),
      },
    ],
  };

  return [
    featureGroup,
    preferenceGroup,
    ...(process.env.DEBUG ? [debugKitsGroup] : []),
    aboutGroup,
  ];
};
