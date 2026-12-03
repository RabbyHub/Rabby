import { useTranslation } from 'react-i18next';
import { appIsDebugPkg, appIsDev } from '@/utils/env';

export const useAutoLockOptions = () => {
  const { t } = useTranslation();

  const options = [
    {
      value: 0,
      label: t('page.dashboard.settings.lock.never'),
    },
    {
      value: 7 * 24 * 60,
      label: t('page.dashboard.settings.7Days'),
    },
    {
      value: 24 * 60,
      label: t('page.dashboard.settings.1Day'),
    },
    {
      value: 4 * 60,
      label: t('page.dashboard.settings.4Hours'),
    },
    {
      value: 60,
      label: t('page.dashboard.settings.1Hour'),
    },
    {
      value: 10,
      label: t('page.dashboard.settings.10Minutes'),
    },
  ];
  if (appIsDebugPkg || appIsDev) {
    options.push({
      value: 1,
      label: '1 minute',
    });
  }
  return options;
};
