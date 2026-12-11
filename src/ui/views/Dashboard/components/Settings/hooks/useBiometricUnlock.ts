/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import { useState } from 'react';
import { message } from 'antd';
import { useMemoizedFn } from 'ahooks';
import { useTranslation } from 'react-i18next';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { getUiType, useWallet } from 'ui/utils';
import { AuthenticationPopupPromise } from '@/ui/component/AuthenticationModal';
import {
  cleanupBiometricCredential,
  isBiometricUnlockSupported,
} from '@/ui/utils/biometric';

/**
 * Biometric unlock is being sunset, so the regular settings can only turn it
 * off. Both switches share one busy flag, because the Debug Kits switch and
 * the settings switch can be on screen together.
 */
export const useBiometricUnlock = () => {
  const wallet = useWallet();
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const [busy, setBusy] = useState(false);

  const enabled = useRabbySelector(
    (state) => state.preference.biometricUnlockEnabled
  );
  const credentialId = useRabbySelector(
    (state) => state.preference.biometricUnlockCredentialId
  );

  /**
   * Settings switch: turning it on does nothing; turning it off asks for the
   * password, then removes the credential.
   */
  const onSettingsChange = useMemoizedFn(async (checked: boolean) => {
    if (checked) {
      return;
    }

    // Turning biometric unlock off changes how the wallet is unlocked, so
    // require the password first. A canceled prompt leaves it enabled.
    try {
      await AuthenticationPopupPromise({
        title: t('page.dashboard.settings.biometricUnlockDisableTitle'),
        description: t('page.dashboard.settings.biometricUnlockDisableDesc'),
        confirmText: t('global.confirm'),
        wallet,
      });
    } catch {
      return;
    }

    setBusy(true);
    try {
      await cleanupBiometricCredential(credentialId || '');
      await dispatch.preference.setBiometricUnlock({ enabled: false });
      message.success(t('page.dashboard.settings.biometricUnlockDisabled'));
    } catch (error) {
      message.error(
        (error as Error)?.message ||
          t('page.dashboard.settings.biometricUnlockDisableFailed')
      );
    } finally {
      setBusy(false);
    }
  });

  /**
   * Debug Kits switch (not shown in production builds), kept so biometric
   * unlock can still be set up for testing: turning it on opens the setup
   * window and closes the popup.
   */
  const onDebugChange = useMemoizedFn(async (checked: boolean) => {
    if (!checked) {
      await onSettingsChange(false);
      return;
    }

    if (!(await isBiometricUnlockSupported())) {
      message.error(t('page.dashboard.settings.biometricUnlockUnsupported'));
      return;
    }
    setBusy(true);
    try {
      await wallet.openBiometricUnlockSetupWindow({ from: 'settings' });
    } finally {
      setBusy(false);
    }
    if (getUiType().isPop) {
      window.close();
    }
  });

  return { enabled: !!enabled, busy, onSettingsChange, onDebugChange };
};

export type BiometricUnlock = ReturnType<typeof useBiometricUnlock>;
