import React from 'react';
import { useTranslation } from 'react-i18next';
import { ValuePlaceholder } from '../../../components/ValuePlaceholder';

export function PickerPlaceholder({ network = false }: { network?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <span
        className="flex items-center gap-10"
        role="status"
        aria-label={t('global.Loading')}
      >
        <ValuePlaceholder className="h-28 w-28 rounded-full" />
        <ValuePlaceholder />
      </span>
      {network && (
        <span className="ml-auto text-right">
          <ValuePlaceholder />
          <span className="block text-term-caption-1 text-term-text-body">
            {t('page.gasAccount.withdrawPopup.withdrawalLimit')}
          </span>
        </span>
      )}
    </>
  );
}
