import React from 'react';
import { useTranslation } from 'react-i18next';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { SettingsCard } from './SettingsCard';

export function UnlockedSettings({
  children,
  fallbackTitle,
  pending,
}: {
  children: React.ReactNode;
  fallbackTitle?: string;
  pending: React.ReactNode;
}) {
  const { t } = useTranslation();
  const ready = useWalletStatusStore((s) => s.isInitialized);
  const unlocked = useWalletStatusStore((s) => s.isBooted && s.isUnlocked);
  if (!ready) return <>{pending}</>;
  if (unlocked) return <>{children}</>;
  const status = <p>{t('page.terminal.settings.unlock')}</p>;
  return fallbackTitle ? (
    <SettingsCard title={fallbackTitle}>{status}</SettingsCard>
  ) : (
    status
  );
}
