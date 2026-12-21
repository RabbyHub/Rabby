import React from 'react';
import { useTranslation } from 'react-i18next';
import { DARK_MODE_TYPE, LANGS, ThemeModes } from 'consts';
import IconCheck from 'ui/assets/check-2.svg';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { cn } from '@/ui/utils/cn';
import { appIsDebugPkg, appIsDev } from '@/utils/env';
import { SlidePanel, useSlideIn } from './SlidePanel';

const OPTION_CLASS_NAME = cn(
  'flex items-center h-[52px] px-[15px] py-[17px] mb-12 rounded-[6px] cursor-pointer',
  'bg-r-neutral-card-2 border border-transparent',
  'text-14 leading-[16px] font-medium text-r-neutral-title-1',
  'hover:bg-[rgba(134,151,255,0.2)] hover:border-r-blue-default'
);

const OptionListPanel = <T extends React.Key>({
  title,
  options,
  value,
  onSelect,
  onClose,
  className,
}: {
  title: React.ReactNode;
  options: { value: T; label: React.ReactNode }[];
  value: T;
  onSelect(value: T): void;
  onClose(): void;
  className?: string;
}) => {
  const { show, hideThen } = useSlideIn();

  return (
    <SlidePanel
      show={show}
      title={title}
      onBack={() => hideThen(onClose)}
      className={cn('pb-0', className)}
    >
      <div className="overflow-auto max-h-[calc(100%-48px)]">
        {options.map((item) => (
          <div
            className={OPTION_CLASS_NAME}
            key={item.value}
            onClick={() => {
              onSelect(item.value);
              hideThen(onClose);
            }}
          >
            {item.label}
            {value === item.value && (
              <img src={IconCheck} alt="" className="ml-auto w-16 h-16" />
            )}
          </div>
        ))}
      </div>
    </SlidePanel>
  );
};

export const useAutoLockOptions = () => {
  const { t } = useTranslation();
  return [
    { value: 0, label: t('page.dashboard.settings.lock.never') },
    { value: 7 * 24 * 60, label: t('page.dashboard.settings.7Days') },
    { value: 24 * 60, label: t('page.dashboard.settings.1Day') },
    { value: 4 * 60, label: t('page.dashboard.settings.4Hours') },
    { value: 60, label: t('page.dashboard.settings.1Hour') },
    { value: 10, label: t('page.dashboard.settings.10Minutes') },
    ...(appIsDebugPkg || appIsDev ? [{ value: 1, label: '1 minute' }] : []),
  ];
};

type PanelProps = { onClose(): void };

export const AutoLockPanel = ({ onClose }: PanelProps) => {
  const { t } = useTranslation();
  const options = useAutoLockOptions();
  const value = useRabbySelector((s) => s.preference.autoLockTime || 0);
  const dispatch = useRabbyDispatch();

  return (
    <OptionListPanel
      title={t('page.dashboard.settings.autoLockTime')}
      options={options}
      value={value}
      onSelect={(v) => dispatch.preference.setAutoLockTime(v)}
      onClose={onClose}
    />
  );
};

export const LanguagePanel = ({ onClose }: PanelProps) => {
  const { t } = useTranslation();
  const value = useRabbySelector((s) => s.preference.locale);
  const dispatch = useRabbyDispatch();

  return (
    <OptionListPanel
      title={t('page.dashboard.settings.settings.currentLanguage')}
      options={LANGS.map((item) => ({ value: item.code, label: item.name }))}
      value={value}
      onSelect={(v) => dispatch.preference.switchLocale(v)}
      onClose={onClose}
    />
  );
};

export const ThemeModePanel = ({ onClose }: PanelProps) => {
  const { t } = useTranslation();
  const value = useRabbySelector((s) => s.preference.themeMode);
  const dispatch = useRabbyDispatch();

  return (
    <OptionListPanel
      title={t('page.dashboard.settings.settings.themeMode')}
      options={ThemeModes.filter(
        (x) => x.code !== DARK_MODE_TYPE.system || !!process.env.DEBUG
      ).map((item) => ({ value: item.code, label: item.name }))}
      value={value}
      onSelect={(v) => dispatch.preference.switchThemeMode(v)}
      onClose={onClose}
      className="pb-20"
    />
  );
};
