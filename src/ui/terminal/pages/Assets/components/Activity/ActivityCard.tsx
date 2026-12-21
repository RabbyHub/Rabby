import React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { RcIconApprovalsCC, RcIconSafe } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';

const ClockIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-20 w-20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.7" />
    <path
      d="M10 6V10.2L12.8 11.8"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PulseIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-20 w-20" aria-hidden="true">
    <path
      d="M2.5 10.5H6L8 5.5L11.5 14.5L13.5 10.5H17.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PerpsIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-20 w-20" aria-hidden="true">
    <path
      d="M5.5 7.5H14.5C16.2 7.5 17.5 8.8 17.5 10.5V12C17.5 13.7 16.2 15 14.5 15C13.6 15 12.8 14.5 12.3 13.8L11.7 13H8.3L7.7 13.8C7.2 14.5 6.4 15 5.5 15C3.8 15 2.5 13.7 2.5 12V10.5C2.5 8.8 3.8 7.5 5.5 7.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <circle cx="6.8" cy="10.7" r="0.9" fill="currentColor" />
    <circle cx="13.2" cy="10.7" r="0.9" fill="currentColor" />
  </svg>
);

const MegaphoneIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-20 w-20" aria-hidden="true">
    <path
      d="M4 8.5V11.5C4 12.3 4.7 13 5.5 13H7L13.5 16V4L7 7H5.5C4.7 7 4 7.7 4 8.5Z"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path
      d="M15.8 8.2C16.5 9.2 16.5 10.8 15.8 11.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

type ActivityTileConfig = {
  key: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  alert?: boolean;
  toneColor?: string;
  toneClass?: string;
  onClick?: () => void;
};

export const ActivityCard = ({
  pendingCount,
  syncEventCount,
  isSyncing,
  pollingEnabled,
  onOpenLab,
}: {
  pendingCount: number;
  syncEventCount: number;
  isSyncing: boolean;
  pollingEnabled: boolean;
  onOpenLab: () => void;
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const tiles: ActivityTileConfig[] = [
    {
      key: 'pending',
      label: t('page.terminal.assets.activityPending'),
      icon: <ClockIcon />,
      badge: pendingCount > 0 ? pendingCount : undefined,
      toneClass: 'text-term-orange-default',
      onClick: onOpenLab,
    },
    {
      key: 'health',
      label: t('page.terminal.assets.activityHealth'),
      icon: <PulseIcon />,
      toneClass: 'text-term-red-default',
    },
    {
      key: 'approvals',
      label: t('page.terminal.assets.activityApprovals'),
      icon: <RcIconApprovalsCC className="h-20 w-20" />,
      alert: false,
      toneClass: 'text-term-orange-default',
      onClick: () => navigate('/security/approvals'),
    },
    {
      key: 'safe',
      label: t('page.terminal.assets.activitySafe'),
      icon: <RcIconSafe className="h-20 w-20" />,
      toneClass: 'text-term-green-default',
      onClick: () => navigate('/more/multisig'),
    },
    {
      key: 'perps',
      label: t('page.terminal.assets.activityPerps'),
      icon: <PerpsIcon />,
      toneClass: 'text-term-brand-default',
      onClick: () => navigate('/perps'),
    },
    {
      key: 'sync-events',
      label: t('page.terminal.assets.activitySyncEvents'),
      icon: <MegaphoneIcon />,
      badge: syncEventCount > 0 ? syncEventCount : undefined,
      toneColor: '#a87ffb',
      onClick: onOpenLab,
    },
  ];

  return (
    <section className="flex h-full min-w-0 flex-col rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-18 pt-16 pb-16">
      <div className="mb-12 flex items-center justify-between gap-8">
        <h2 className="m-0 truncate text-term-body-14 font-bold text-term-title-1">
          {t('page.terminal.assets.activityTitle')}
        </h2>
        <button
          type="button"
          onClick={onOpenLab}
          className="inline-flex h-[24px] shrink-0 items-center gap-6 rounded-full border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 text-term-tag-label font-medium text-term-text-body hover:border-term-brand-disable hover:text-term-title-1"
        >
          <span
            className={cn(
              'h-[6px] w-[6px] rounded-full',
              isSyncing
                ? 'bg-term-blue-default'
                : pollingEnabled
                ? 'bg-term-green-default'
                : 'bg-term-text-sec'
            )}
          />
          <span>{t('page.terminal.assets.syncLab')}</span>
        </button>
      </div>

      <div className="grid flex-1 grid-cols-3 grid-rows-2 gap-10">
        {tiles.map((tile) => (
          <button
            key={tile.key}
            type="button"
            title={tile.label}
            aria-label={tile.label}
            onClick={tile.onClick}
            disabled={!tile.onClick}
            style={
              tile.toneColor
                ? ({ '--tile-tone': tile.toneColor } as React.CSSProperties)
                : undefined
            }
            className={cn(
              'relative grid place-items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small transition-colors',
              tile.onClick
                ? 'cursor-pointer hover:border-term-line-card-sm hover:bg-term-card-bg-medium'
                : 'cursor-default opacity-80',
              tile.toneColor ? 'text-(--tile-tone)' : tile.toneClass
            )}
          >
            {tile.icon}
            {tile.badge !== undefined ? (
              <span
                className={cn(
                  'absolute top-6 right-8 text-term-caption-1 font-bold tabular-nums',
                  tile.alert ? 'text-term-red-default' : 'text-term-brand-4'
                )}
              >
                {tile.badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </section>
  );
};
