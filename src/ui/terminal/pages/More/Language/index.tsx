import React, { useState } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { LANGS } from 'consts';
import { addResourceBundle, changeLanguage } from '@/i18n';
import { preferenceActions } from '@/ui/state/preference';
import { SettingsCard, SettingsGrid, SettingsOption } from '../SettingsCard';
import { wallet } from '@/ui/wallet';

export default function Language() {
  const { t, i18n } = useTranslation();
  const [saving, setSaving] = useState(false);
  const locale = i18n.language || 'en';

  const select = async (code: string) => {
    if (saving || code === locale) return;
    setSaving(true);
    try {
      await addResourceBundle(code);
      await preferenceActions.switchLocale(code);
    } catch {
      // switchLocale optimistically updates the UI before persisting.
      const saved = await wallet.getLocale().catch(() => locale);
      preferenceActions.setField({ locale: saved });
      changeLanguage(saved);
      message.error(t('global.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsCard title={t('page.terminal.more.language')}>
      <SettingsGrid>
        {LANGS.map(({ code, name }) => (
          <SettingsOption
            key={code}
            lang={code}
            selected={locale === code}
            disabled={saving}
            onClick={() => select(code)}
            className="min-h-[56px]"
          >
            {name}
          </SettingsOption>
        ))}
      </SettingsGrid>
    </SettingsCard>
  );
}
