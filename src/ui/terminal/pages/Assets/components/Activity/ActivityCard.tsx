import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import IconActivityAnnounce from 'ui/assets/terminal/activity-announce.svg';
import IconActivityApprovals from 'ui/assets/terminal/activity-approvals.svg';
import IconActivityHealth from 'ui/assets/terminal/activity-health.svg';
import IconActivityPending from 'ui/assets/terminal/activity-pending.svg';
import IconActivityPerps from 'ui/assets/terminal/activity-perps.svg';
import IconActivitySafe from 'ui/assets/terminal/activity-safe.svg';
import { cn } from '@/ui/utils/cn';

type ActivityTileConfig = {
  key: string;
  label: string;
  iconSrc: string;
  badge?: number;
  alert?: boolean;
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
        iconSrc: IconActivityPending,
        badge: pendingCount > 0 ? pendingCount : undefined,
        onClick: onOpenPending,
      },
      {
        key: 'health',
        label: t('page.terminal.assets.activityHealth'),
        iconSrc: IconActivityHealth,
      },
      {
        key: 'approvals',
        label: t('page.terminal.assets.activityApprovals'),
        iconSrc: IconActivityApprovals,
        alert: false,
        onClick: () => navigate('/security/approvals'),
      },
      {
        key: 'safe',
        label: t('page.terminal.assets.activitySafe'),
        iconSrc: IconActivitySafe,
        onClick: () => navigate('/more/multisig'),
      },
      {
        key: 'perps',
        label: t('page.terminal.assets.activityPerps'),
        iconSrc: IconActivityPerps,
        onClick: () => navigate('/perps'),
      },
      {
        key: 'announcements',
        label: t('page.terminal.assets.activitySyncEvents'),
        iconSrc: IconActivityAnnounce,
      },
    ];

    return (
      <section
        aria-label={t('page.terminal.assets.activityTitle')}
        className={cn(
          'grid h-full min-h-0 min-w-0 grid-cols-3 grid-rows-2 gap-12 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16',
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
              'relative grid place-items-center overflow-hidden rounded-[10px] border border-solid border-term-line-card-lg bg-term-card-bg-large transition-colors',
              tile.onClick
                ? 'cursor-pointer hover:border-term-line-card-sm hover:bg-term-card-bg-small'
                : 'cursor-default'
            )}
          >
            <span className="grid h-[40px] w-[40px] place-items-center">
              <img
                src={tile.iconSrc}
                alt=""
                aria-hidden="true"
                className="block max-w-none shrink-0"
              />
            </span>
            {tile.badge !== undefined && tile.badge > 0 ? (
              <span
                className={cn(
                  'absolute top-[7px] right-[10px] text-term-body-14 font-medium tabular-nums',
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
