import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { RcIconApprovalsCC, RcIconSafe } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';

const ClockIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" className="h-28 w-28" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.7" />
    <path
      d="M12 7.5V12.2L15.2 14"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PulseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" className="h-28 w-28" aria-hidden="true">
    <path
      d="M3.5 12.5H7.5L9.8 6.8L13.8 17.2L16.2 12.5H20.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PerpsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" className="h-28 w-28" aria-hidden="true">
    <path
      d="M6.8 9H17.2C19.2 9 20.8 10.6 20.8 12.6V14.2C20.8 16.2 19.2 17.8 17.2 17.8C16.1 17.8 15.1 17.2 14.5 16.3L13.8 15.3H10.2L9.5 16.3C8.9 17.2 7.9 17.8 6.8 17.8C4.8 17.8 3.2 16.2 3.2 14.2V12.6C3.2 10.6 4.8 9 6.8 9Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <circle cx="8.2" cy="12.8" r="1.1" fill="currentColor" />
    <circle cx="15.8" cy="12.8" r="1.1" fill="currentColor" />
  </svg>
);

const MegaphoneIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" className="h-28 w-28" aria-hidden="true">
    <path
      d="M5 10.2V13.8C5 14.8 5.8 15.6 6.8 15.6H8.6L16.2 19V5L8.6 8.4H6.8C5.8 8.4 5 9.2 5 10.2Z"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <path
      d="M18.8 9.8C19.7 11 19.7 13 18.8 14.2"
      stroke="currentColor"
      strokeWidth="1.7"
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
  toneClass: string;
  onClick?: () => void;
};

export const ActivityCard = memo(
  ({
    className,
    pendingCount,
    onOpenPending,
  }: {
    className?: string;
    pendingCount: number;
    onOpenPending?: () => void;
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
        onClick: onOpenPending,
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
        icon: <RcIconApprovalsCC className="h-28 w-28" />,
        alert: false,
        toneClass: 'text-term-orange-default',
        onClick: () => navigate('/security/approvals'),
      },
      {
        key: 'safe',
        label: t('page.terminal.assets.activitySafe'),
        icon: <RcIconSafe className="h-28 w-28" />,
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
        key: 'announcements',
        label: t('page.terminal.assets.activitySyncEvents'),
        icon: <MegaphoneIcon />,
        toneClass: 'text-term-blue-default',
      },
    ];

    return (
      <section
        aria-label={t('page.terminal.assets.activityTitle')}
        className={cn(
          'grid h-full min-w-0 grid-cols-3 grid-rows-2 gap-12 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16',
          className
        )}
      >
        {tiles.map((tile) => (
          <button
            key={tile.key}
            type="button"
            title={tile.label}
            aria-label={tile.label}
            onClick={tile.onClick}
            disabled={!tile.onClick}
            className={cn(
              'relative grid place-items-center rounded-[10px] border border-solid border-term-line-card-lg bg-term-card-bg-large transition-colors',
              tile.onClick
                ? 'cursor-pointer hover:border-term-line-card-sm hover:bg-term-card-bg-small'
                : 'cursor-default opacity-80',
              tile.toneClass
            )}
          >
            {tile.icon}
            {tile.badge !== undefined && tile.badge > 0 ? (
              <span
                className={cn(
                  'absolute top-8 right-10 text-term-body-14 font-medium tabular-nums',
                  tile.alert ? 'text-term-red-default' : 'text-term-text-foot'
                )}
              >
                {tile.badge}
              </span>
            ) : null}
          </button>
        ))}
      </section>
    );
  }
);
