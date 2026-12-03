import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGS } from 'consts';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { OptionListModal } from './OptionListModal';

export const SwitchLangModal = ({
  visible,
  onFinish,
  onCancel,
}: {
  visible: boolean;
  onFinish(): void;
  onCancel(): void;
}) => {
  const { t } = useTranslation();
  const locale = useRabbySelector((state) => state.preference.locale);
  const dispatch = useRabbyDispatch();

  const options = useMemo(
    () => LANGS.map((item) => ({ value: item.code, label: item.name })),
    []
  );

  return (
    <OptionListModal
      visible={visible}
      title={t('page.dashboard.settings.settings.currentLanguage')}
      options={options}
      value={locale}
      onSelect={(value) => {
        dispatch.preference.switchLocale(value);
      }}
      onFinish={onFinish}
      onCancel={onCancel}
    />
  );
};
