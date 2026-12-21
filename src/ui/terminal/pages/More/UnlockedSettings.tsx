import React from 'react';
import { useTranslation } from 'react-i18next';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { SettingsCard, SettingsStatus } from './SettingsCard';

export function UnlockedSettings({
  children,
  fallbackTitle,
}: {
  children: React.ReactNode;
  fallbackTitle?: string;
}) {
  const { t } = useTranslation();
  const ready = useWalletStatusStore((s) => s.isInitialized);
  const unlocked = useWalletStatusStore((s) => s.isBooted && s.isUnlocked);
  if (ready && unlocked) return <>{children}</>;
  const status = ready ? (
    <p>{t('page.terminal.settings.unlock')}</p>
  ) : (
    <SettingsStatus />
  );
  return fallbackTitle ? (
    <SettingsCard title={fallbackTitle}>{status}</SettingsCard>
  ) : (
    status
  );
}
