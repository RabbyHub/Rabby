import React, { useState } from 'react';
import LogoRabby from 'ui/assets/logo-rabby-large.svg';
import { openInTab } from 'ui/utils';
import RateModalTriggerOnSettings from '@/ui/component/RateModal/RateModalTriggerOnSettings';

import RecentConnections from '../RecentConnections';
import { CurrencyModal } from './components/CurrencyModal';
import { useRemovedTokenPopup } from './components/RemovedTokenPopup';
import { EcosystemBanner } from './components/EcosystemBanner';
import { ExtensionUpdateCard } from './components/ExtensionUpdateCard';
import { ExtensionUpdateDialog } from './components/ExtensionUpdateDialog';
import { SettingGroupBlock } from './components/SettingGroupBlock';
import { DappAccountModal } from './components/DappAccountModal';
import { OpenApiModal } from './components/OpenApiModal';
import { ResetAccountModal } from './components/ResetAccountModal';
import {
  AutoLockPanel,
  LanguagePanel,
  ThemeModePanel,
} from './components/OptionPanels';
import { useSettingsExtensionUpdate } from './hooks/useSettingsExtensionUpdate';
import { useSettingGroups } from './useSettingGroups';
import type { SettingsPanelKey } from './types';

export const SettingsInner = ({
  visible,
  onOpenNonWhitelistedTxPwdModal,
}: {
  visible?: boolean;
  onOpenNonWhitelistedTxPwdModal: () => void;
}) => {
  const [openPanels, setOpenPanels] = useState<
    Partial<Record<SettingsPanelKey, boolean>>
  >({});
  const setPanelOpen = (key: SettingsPanelKey, open: boolean) =>
    setOpenPanels((prev) => ({ ...prev, [key]: open }));

  const {
    removedTokenCount,
    openRemovedTokenPopup,
    removedTokenPopup,
  } = useRemovedTokenPopup();
  const extensionUpdate = useSettingsExtensionUpdate();
  const groups = useSettingGroups({
    visible,
    openPanel: (key) => setPanelOpen(key, true),
    onOpenNonWhitelistedTxPwdModal,
    removedTokenCount,
    openRemovedTokenPopup,
    hasNewVersion: extensionUpdate.hasNewVersion,
    onCheckUpdate: extensionUpdate.checkUpdate,
  });

  const panel = (
    key: SettingsPanelKey,
    Panel: React.ComponentType<{ onClose(): void }>
  ) => openPanels[key] && <Panel onClose={() => setPanelOpen(key, false)} />;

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

      {panel('ecosystem', EcosystemBanner)}
      {panel('dappAccount', DappAccountModal)}
      {panel('openApi', OpenApiModal)}
      {panel('resetAccount', ResetAccountModal)}
      {panel('autoLock', AutoLockPanel)}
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
      {panel('lang', LanguagePanel)}
      {panel('currency', CurrencyModal)}
      {removedTokenPopup}
      {panel('themeMode', ThemeModePanel)}
      {openPanels.connectedDapps && (
        <RecentConnections
          canBack
          onClose={() => setPanelOpen('connectedDapps', false)}
        />
      )}
    </div>
  );
};
