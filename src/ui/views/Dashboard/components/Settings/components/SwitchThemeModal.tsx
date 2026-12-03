import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { DARK_MODE_TYPE, ThemeModes } from '@/constant';
import { OptionListModal } from './OptionListModal';

export default function SwitchThemeModal({
  visible,
  onFinish,
  onCancel,
}: {
  visible: boolean;
  onFinish(): void;
  onCancel(): void;
}) {
  const { t } = useTranslation();
  const themeMode = useRabbySelector((state) => state.preference.themeMode);
  const dispatch = useRabbyDispatch();

  const options = useMemo(
    () =>
      ThemeModes.filter(
        (x) => x.code !== DARK_MODE_TYPE.system || !!process.env.DEBUG
      ).map((item) => ({ value: item.code, label: item.name })),
    []
  );

  return (
    <OptionListModal
      visible={visible}
      title={t('page.dashboard.settings.settings.themeMode')}
      options={options}
      value={themeMode}
      onSelect={(value) => {
        dispatch.preference.switchThemeMode(value);
      }}
      onFinish={onFinish}
      onCancel={onCancel}
      // Unlike the other option lists, this panel keeps its bottom padding.
      className="pb-20"
    />
  );
}
