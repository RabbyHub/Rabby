import React from 'react';
import { INITIAL_OPENAPI_URL } from 'consts';
import LogoRabby from 'ui/assets/logo-rabby-large.svg';
import { openInTab } from 'ui/utils';
import RateModalTriggerOnSettings from '@/ui/component/RateModal/RateModalTriggerOnSettings';
import { useOpenapiStore } from '@/ui/state/openapi';

import RecentConnections from '../RecentConnections';
import SwitchThemeModal from './components/SwitchThemeModal';
import { CurrencyModal } from './components/CurrencyModal';
import { useRemovedTokenPopup } from './components/RemovedTokenPopup';
import { EcosystemBanner } from './components/EcosystemBanner';
import { ExtensionUpdateCard } from './components/ExtensionUpdateCard';
import { ExtensionUpdateDialog } from './components/ExtensionUpdateDialog';
import { SettingGroupBlock } from './components/SettingGroupBlock';
import { DappAccountModal } from './components/DappAccountModal';
import { OpenApiModal } from './components/OpenApiModal';
import { ResetAccountModal } from './components/ResetAccountModal';
import { AutoLockModal } from './components/AutoLockModal';
import { SwitchLangModal } from './components/SwitchLangModal';
import { useSettingsPanels } from './hooks/useSettingsPanels';
import { useSettingsExtensionUpdate } from './hooks/useSettingsExtensionUpdate';
import { useBiometricUnlock } from './hooks/useBiometricUnlock';
import { useFeatureGroup } from './groups/useFeatureGroup';
import { usePreferenceGroup } from './groups/usePreferenceGroup';
import { useDebugKitsGroup } from './groups/useDebugKitsGroup';
import { useAboutGroup } from './groups/useAboutGroup';
import type { SettingsPanelKey } from './types';

export const SettingsInner = ({
  visible,
  onOpenNonWhitelistedTxPwdModal,
}: {
  visible?: boolean;
  onOpenNonWhitelistedTxPwdModal: () => void;
}) => {
  const panels = useSettingsPanels();
  const {
    removedTokenCount,
    openRemovedTokenPopup,
    removedTokenPopup,
  } = useRemovedTokenPopup();
  const extensionUpdate = useSettingsExtensionUpdate();
  const openapiStore = useOpenapiStore();
  // Shared by the settings switch and the Debug Kits one.
  const biometric = useBiometricUnlock();

  const featureGroup = useFeatureGroup({ openPanel: panels.open });
  const preferenceGroup = usePreferenceGroup({
    visible,
    openPanel: panels.open,
    biometric,
    onOpenNonWhitelistedTxPwdModal,
    removedTokenCount,
    openRemovedTokenPopup,
  });
  const debugKitsGroup = useDebugKitsGroup({
    openPanel: panels.open,
    biometric,
  });
  const aboutGroup = useAboutGroup({
    hasNewVersion: extensionUpdate.hasNewVersion,
    onCheckUpdate: extensionUpdate.checkUpdate,
  });

  // Props for a panel that is rendered only while it is open.
  const panelProps = (key: SettingsPanelKey) => ({
    visible: true,
    onFinish: () => panels.close(key),
    onCancel: () => panels.close(key),
  });

  const groups = [
    featureGroup,
    preferenceGroup,
    ...(process.env.DEBUG ? [debugKitsGroup] : []),
    aboutGroup,
  ];

  return (
    // `popup-settings` scopes SlidePanel's paragraph reset.
    <div className="popup-settings flex flex-col h-full overflow-auto bg-r-neutral-bg-1">
      <div
        className={
          'absolute top-0 right-0 bottom-0 left-0 overflow-auto px-[20px] pt-[20px]'
        }
      >
        <div className="flex-1">
          {extensionUpdate.showExtensionUpdateCard ? (
            <ExtensionUpdateCard
              version={extensionUpdate.pendingVersion}
              changelog={extensionUpdate.changelog}
              onUpdate={extensionUpdate.reloadForUpdate}
              onClose={extensionUpdate.dismissSettingsCard}
            />
          ) : (
            <RateModalTriggerOnSettings className="mb-[16px]" />
          )}

          {groups.map((group, idx) => (
            <SettingGroupBlock key={`g-${idx}`} group={group} />
          ))}
        </div>
        <footer className="py-18 text-center text-12 leading-[16px] text-r-neutral-foot">
          <div className="px-8 py-2 rounded hover:bg-r-blue-light-1 inline-block">
            <img
              className="inline-block w-[100px] cursor-pointer"
              src={LogoRabby}
              alt="https://rabby.io"
              onClick={() => {
                openInTab('https://rabby.io', false);
              }}
            />
          </div>
        </footer>
      </div>

      {/*
        The panels below slide over the list, so they stay outside the
        scrolling container above. Each one is rendered only while it is open:
        a panel reports itself closed only after its slide-out has finished,
        so unmounting it then does not cut the animation short.
      */}
      {panels.isOpen('ecosystem') && (
        <EcosystemBanner isVisible onClose={() => panels.close('ecosystem')} />
      )}
      {panels.isOpen('dappAccount') && (
        <DappAccountModal {...panelProps('dappAccount')} />
      )}
      {panels.isOpen('openApi') && (
        <OpenApiModal
          visible
          value={openapiStore.host}
          defaultValue={INITIAL_OPENAPI_URL}
          onFinish={(host) => {
            openapiStore.setHost(host);
            panels.close('openApi');
          }}
          onCancel={() => panels.close('openApi')}
        />
      )}
      {panels.isOpen('resetAccount') && (
        <ResetAccountModal {...panelProps('resetAccount')} />
      )}
      {panels.isOpen('autoLock') && (
        <AutoLockModal {...panelProps('autoLock')} />
      )}
      <ExtensionUpdateDialog
        visible={
          !!visible &&
          extensionUpdate.hasNewVersion &&
          extensionUpdate.updateDialogVisible
        }
        version={extensionUpdate.pendingVersion}
        changelog={extensionUpdate.changelog}
        onClose={extensionUpdate.closeUpdateDialog}
        onUpdate={extensionUpdate.reloadForUpdate}
      />
      {panels.isOpen('lang') && <SwitchLangModal {...panelProps('lang')} />}
      {panels.isOpen('currency') && (
        <CurrencyModal {...panelProps('currency')} />
      )}
      {removedTokenPopup}
      {panels.isOpen('themeMode') && (
        <SwitchThemeModal {...panelProps('themeMode')} />
      )}
      {panels.isOpen('connectedDapps') && (
        <RecentConnections
          canBack={true}
          visible
          onClose={() => panels.close('connectedDapps')}
        />
      )}
    </div>
  );
};
