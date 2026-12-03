import React, { useState } from 'react';
import { Button, message, Modal, Switch } from 'antd';
import { useTranslation } from 'react-i18next';
import { ReactComponent as RcIconClearCC } from 'ui/assets/icon-clear-cc.svg';
import { ReactComponent as RcIconServerCC } from 'ui/assets/server-cc.svg';
import { ReactComponent as RcIconSettingsGitForkCC } from 'ui/assets/dashboard/settings/git-fork-cc.svg';
import { ReactComponent as RcIconSettingsCodeCC } from 'ui/assets/dashboard/settings/code-cc.svg';
import { ReactComponent as RCIconBiometric } from 'ui/assets/dashboard/settings/biometric.svg';
import { useWallet } from 'ui/utils';
import { sendPersonalMessage } from '@/ui/utils/sendPersonalMessage';
import { useMakeMockDataForRateGuideExposure } from '@/ui/component/RateModal/hooks';
import { PERPS_TEST_INCLUDE_WATCH_KEY } from '@/ui/views/Perps/components/SelectAddressList';
import type { BiometricUnlock } from '../hooks/useBiometricUnlock';
import type { OpenSettingsPanel, SettingGroup } from '../types';

const { confirm } = Modal;

/**
 * Developer tools. The settings list only shows this group when
 * `process.env.DEBUG` is set.
 */
export const useDebugKitsGroup = ({
  openPanel,
  biometric,
}: {
  openPanel: OpenSettingsPanel;
  biometric: BiometricUnlock;
}): SettingGroup => {
  const { t } = useTranslation();
  const wallet = useWallet();

  const [perpsIncludeWatchForTest, setPerpsIncludeWatchForTest] = useState(
    () => localStorage.getItem(PERPS_TEST_INCLUDE_WATCH_KEY) === '1'
  );

  const {
    mockExposureRateGuide,
    resetExposureRateGuide,
  } = useMakeMockDataForRateGuideExposure();

  const handleClickClearWatchMode = () => {
    confirm({
      className: 'modal-support-darkmode',
      title: t('page.dashboard.settings.warning'),
      content: t('page.dashboard.settings.clearWatchAddressContent'),
      onOk() {
        wallet.clearWatchMode();
      },
    });
  };

  return {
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
          wallet.syncMainnetChainList({
            force: true,
          });
          message.success('success');
        },
      },
      {
        leftIcon: RcIconClearCC,
        content: <span>{t('page.dashboard.settings.clearWatchMode')}</span>,
        onClick: handleClickClearWatchMode,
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
          <>
            <span className="text-14 mr-[8px]">
              {process.env.RABBY_BUILD_GIT_HASH}
            </span>
          </>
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
          setTimeout(() => {
            window.close();
          }, 1500);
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
};
