import React, { useState } from 'react';
import { useRequest } from 'ahooks';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useAutoLockOptions } from '@/ui/hooks/useAutoLockOptions';
import { preferenceActions, usePreferenceStore } from '@/ui/state/preference';
import {
  SettingsCard,
  SettingsGrid,
  SettingsOption,
  SettingsStatus,
} from '../SettingsCard';
import { UnlockedSettings } from '../UnlockedSettings';

export default function AutoLock() {
  const { t } = useTranslation();
  return (
    <SettingsCard title={t('page.terminal.more.autoLock')}>
      <UnlockedSettings>
        <LockOptions />
      </UnlockedSettings>
    </SettingsCard>
  );
}

function LockOptions() {
  const { t } = useTranslation();
  const options = useAutoLockOptions();
  const value = usePreferenceStore((s) => s.autoLockTime);
  const [saving, setSaving] = useState(false);
  const { data, error, refresh, loading } = useRequest(
    () => preferenceActions.getPreference('autoLockTime'),
    { refreshOnWindowFocus: true, focusTimespan: 0 }
  );

  const select = async (time: number) => {
    if (saving || value === time) return;
    setSaving(true);
    try {
      await preferenceActions.setAutoLockTime(time);
    } catch {
      preferenceActions.setField({ autoLockTime: value });
      message.error(t('global.failed'));
      refresh();
    } finally {
      setSaving(false);
    }
  };

  if (error) return <SettingsStatus retry={refresh} />;
  if (data == null && loading) return <SettingsStatus />;
  return (
    <SettingsGrid className="max-w-[640px]">
      {options.map(({ value: time, label }) => (
        <SettingsOption
          key={time}
          selected={value === time}
          disabled={saving || loading}
          onClick={() => select(time)}
        >
          {label}
        </SettingsOption>
      ))}
    </SettingsGrid>
  );
}
