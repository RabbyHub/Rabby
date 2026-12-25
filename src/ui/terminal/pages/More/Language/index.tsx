import React from 'react';
import { useTranslation } from 'react-i18next';
import { LANGS } from 'consts';
import { useSelectLanguage } from '../../../hooks/useSelectLanguage';
import { SettingsCard, SettingsGrid, SettingsOption } from '../SettingsCard';

export default function Language() {
  const { t } = useTranslation();
  const { locale, saving, select } = useSelectLanguage();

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
