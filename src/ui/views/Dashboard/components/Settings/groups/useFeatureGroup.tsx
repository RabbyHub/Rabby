import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { ReactComponent as RcIconActivities } from 'ui/assets/dashboard/activities.svg';
import { ReactComponent as RcIconAddresses } from 'ui/assets/dashboard/addresses.svg';
import { ReactComponent as RcIconLockWallet } from 'ui/assets/dashboard/settings/lock.svg';
import { ReactComponent as RcIconEcosystemCC } from 'ui/assets/settings/echosystem-cc.svg';
import { ReactComponent as RcIconRabbyMobileCC } from 'ui/assets/settings/IconMobileSync-cc.svg';
import { ReactComponent as RcIconSettingsSearchDapps } from 'ui/assets/dashboard/settings/search.svg';
import { ReactComponent as RcIconSettingsFeatureConnectedDapps } from 'ui/assets/dashboard/settings/connected-dapps.svg';
import { detectClientOS, openInternalPageInTab, useWallet } from 'ui/utils';
import { SettingArrowIcon } from '../components/SettingRowParts';
import type { OpenSettingsPanel, SettingGroup } from '../types';

export const useFeatureGroup = ({
  openPanel,
}: {
  openPanel: OpenSettingsPanel;
}): SettingGroup => {
  const { t } = useTranslation();
  const history = useHistory();
  const wallet = useWallet();

  const lockShortcutLabel = useMemo(() => {
    return detectClientOS() === 'darwin' ? '⌘ + L' : 'Ctrl + L';
  }, []);

  const lockWallet = async () => {
    await wallet.lockWallet();
    history.push('/unlock');
  };

  return {
    label: t('page.dashboard.settings.features.label'),
    items: [
      {
        leftIcon: RcIconLockWallet,
        content: t('page.dashboard.settings.features.lockWallet'),
        rightIcon: (
          <div className="flex items-center gap-4">
            {lockShortcutLabel.split(' + ').map((label) => (
              <span
                key={label}
                className="w-20 h-20 rounded-[4px] bg-rb-neutral-line text-r-neutral-body text-14 leading-[20px] text-center whitespace-nowrap"
              >
                {label}
              </span>
            ))}
            <SettingArrowIcon />
          </div>
        ),
        onClick: () => {
          lockWallet();
        },
      },
      {
        leftIcon: RcIconActivities,
        content: t('page.dashboard.settings.features.signatureRecord'),
        onClick: () => {
          history.push('/activities');
        },
      },
      {
        leftIcon: RcIconAddresses,
        content: t('page.dashboard.settings.features.manageAddress'),
        onClick: () => {
          history.push('/settings/address');
        },
      },
      {
        leftIcon: RcIconEcosystemCC,
        leftIconClassName: 'text-r-neutral-body',
        content: t('page.dashboard.settings.features.ecosystem'),
        onClick: () => {
          openPanel('ecosystem');
        },
      },
      {
        leftIcon: RcIconRabbyMobileCC,
        leftIconClassName: 'text-r-neutral-body w-24 h-24',
        leftIconStyle: { marginRight: '-2px', marginLeft: '-2px' },
        content: t('page.dashboard.home.panel.mobile'),
        onClick: () => {
          openInternalPageInTab('sync');
        },
      },
      {
        leftIcon: RcIconSettingsSearchDapps,
        content: t('page.dashboard.settings.features.searchDapps'),
        onClick: () => {
          openInternalPageInTab('dapp-search');
        },
      },
      {
        leftIcon: RcIconSettingsFeatureConnectedDapps,
        content: t('page.dashboard.settings.features.connectedDapp'),
        onClick: () => {
          openPanel('connectedDapps');
        },
      },
    ],
  };
};
