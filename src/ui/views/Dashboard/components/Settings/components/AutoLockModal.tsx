import React from 'react';
import { useTranslation } from 'react-i18next';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { useAutoLockOptions } from '../hooks/useAutoLockOptions';
import { OptionListModal } from './OptionListModal';

export const AutoLockModal = ({
  visible,
  onFinish,
  onCancel,
}: {
  visible: boolean;
  onFinish(): void;
  onCancel(): void;
}) => {
  const { t } = useTranslation();
  const options = useAutoLockOptions();
  const autoLockTime = useRabbySelector(
    (state) => state.preference.autoLockTime || 0
  );
  const dispatch = useRabbyDispatch();

  return (
    <OptionListModal
      visible={visible}
      title={t('page.dashboard.settings.autoLockTime')}
      options={options}
      value={autoLockTime}
      onSelect={(value) => {
        dispatch.preference.setAutoLockTime(value);
      }}
      onFinish={onFinish}
      onCancel={onCancel}
    />
  );
};
