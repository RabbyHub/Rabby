import React, { useState } from 'react';
import { useRequest } from 'ahooks';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useAutoLockOptions } from '@/ui/hooks/useAutoLockOptions';
import { preferenceActions, usePreferenceStore } from '@/ui/state/preference';
import { asking } from '../../../feedback/asking';
import {
  SettingsCard,
  SettingsGrid,
  SettingsOption,
  SettingsRetry,
} from '../SettingsCard';
import { UnlockedSettings } from '../UnlockedSettings';

export default function AutoLock() {
  const { t } = useTranslation();
  return (
    <SettingsCard title={t('page.terminal.more.autoLock')}>
      <UnlockedSettings pending={<LockGrid />}>
        <LockOptions />
      </UnlockedSettings>
    </SettingsCard>
  );
}

function LockOptions() {
  const { t } = useTranslation();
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
      message.error(asking('settingNotSaved', t('global.failed')));
      refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <LockGrid
        value={data == null ? undefined : value}
        onSelect={
          saving || loading || error || data == null ? undefined : select
        }
      />
      {error && <SettingsRetry retry={refresh} />}
    </>
  );
}

function LockGrid({
  value,
  onSelect,
}: {
  value?: number;
  onSelect?: (time: number) => void;
}) {
  const options = useAutoLockOptions();
  return (
    <SettingsGrid className="max-w-[640px]">
      {options.map(({ value: time, label }) => (
        <SettingsOption
          key={time}
          selected={value === time}
          disabled={!onSelect}
          onClick={() => onSelect?.(time)}
        >
          {label}
        </SettingsOption>
      ))}
    </SettingsGrid>
  );
}
