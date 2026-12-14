import React, { useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import IconSuccess from 'ui/assets/success.svg';
import { useExtensionUpdateSettingsCard } from '@/ui/hooks/useExtensionUpdateSettingsCard';
import {
  selectHasNewExtensionVersion,
  selectExtensionUpdateChangelog,
  useExtensionUpdateStore,
} from '@/ui/state/extensionUpdate';

/** Update card at the top of settings, the "Current version" row and the update dialog. */
export const useSettingsExtensionUpdate = () => {
  const { t, i18n } = useTranslation();

  const hasNewVersion = useExtensionUpdateStore(selectHasNewExtensionVersion);
  const pendingVersion = useExtensionUpdateStore((s) => s.pendingVersion);
  const changelog = useExtensionUpdateStore((s) =>
    selectExtensionUpdateChangelog(s, i18n.language)
  );
  const reloadForUpdate = useExtensionUpdateStore((s) => s.reloadForUpdate);
  const [updateDialogVisible, setUpdateDialogVisible] = useState(false);
  const showExtensionUpdateCard = useExtensionUpdateSettingsCard();
  const dismissSettingsCard = useExtensionUpdateStore(
    (s) => s.dismissSettingsCard
  );

  /** Opens the update dialog, or says the extension is already up to date. */
  const checkUpdate = () => {
    if (hasNewVersion) {
      setUpdateDialogVisible(true);
    } else {
      message.success({
        key: 'latest version',
        icon: <img src={IconSuccess} className="icon icon-success" />,
        content: (
          <span className="text-white">
            {t('page.dashboard.settings.updateVersion.successTip')}
          </span>
        ),
      });
    }
  };

  return {
    hasNewVersion,
    pendingVersion,
    changelog,
    reloadForUpdate,
    showExtensionUpdateCard,
    dismissSettingsCard,
    updateDialogVisible,
    closeUpdateDialog: () => setUpdateDialogVisible(false),
    checkUpdate,
  };
};
