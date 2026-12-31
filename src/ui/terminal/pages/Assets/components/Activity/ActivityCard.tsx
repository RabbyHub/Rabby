import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { cn } from '@/ui/utils/cn';

type ToggleableActivityKey =
  | 'pending'
  | 'health'
  | 'approvals'
  | 'safe'
  | 'perps';

type ActivityKey = ToggleableActivityKey | 'announcements';

type ActivitySettingsMap = Record<ToggleableActivityKey, boolean>;

const ACTIVITY_SETTINGS_STORAGE_KEY =
  'rabby:terminal:assets:activity-settings-v1';

const DEFAULT_ACTIVITY_SETTINGS: ActivitySettingsMap = {
  pending: true,
  health: true,
  approvals: true,
  safe: true,
  perps: true,
};

const TOGGLEABLE_ACTIVITY_KEYS: readonly ToggleableActivityKey[] = [
  'pending',
  'health',
  'approvals',
  'safe',
  'perps',
];

const ACTIVITY_ICON_COLOR_CLASS: Record<ActivityKey, string> = {
  pending: 'text-[#F2B84B]',
  health: 'text-[#FF7D8F]',
  approvals: 'text-[#FF9B52]',
  safe: 'text-[#3CCF91]',
  perps: 'text-[#8697FF]',
  announcements: 'text-[#C48BFF]',
};

const ActivityGearIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
    <path
      d="M7.71352 18C6.37308 17.5848 5.17992 16.814 4.23515 15.7926C4.5876 15.3581 4.8 14.7966 4.8 14.1835C4.8 12.8045 3.72548 11.6866 2.4 11.6866C2.31982 11.6866 2.24056 11.6907 2.1624 11.6987C2.05592 11.1571 2 10.5964 2 10.022C2 9.15201 2.12831 8.31319 2.36632 7.52489C2.37752 7.52505 2.38875 7.52514 2.4 7.52514C3.72548 7.52514 4.8 6.40725 4.8 5.02827C4.8 4.63239 4.71144 4.25807 4.55384 3.92549C5.479 3.03052 6.6082 2.36075 7.86084 2C8.25776 2.80942 9.06668 3.3637 10 3.3637C10.9333 3.3637 11.7422 2.80942 12.1392 2C13.3918 2.36075 14.521 3.03052 15.4462 3.92549C15.2886 4.25807 15.2 4.63239 15.2 5.02827C15.2 6.40725 16.2745 7.52514 17.6 7.52514C17.6112 7.52514 17.6225 7.52505 17.6337 7.52489C17.8717 8.31319 18 9.15201 18 10.022C18 10.5964 17.9441 11.1571 17.8376 11.6987C17.7594 11.6907 17.6802 11.6866 17.6 11.6866C16.2745 11.6866 15.2 12.8045 15.2 14.1835C15.2 14.7966 15.4124 15.3581 15.7648 15.7926C14.8201 16.814 13.6269 17.5848 12.2865 18C11.9771 16.9932 11.0704 16.2642 10 16.2642C8.9296 16.2642 8.02288 16.9932 7.71352 18Z"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
    <path
      d="M10 13C11.6569 13 13 11.6569 13 10C13 8.34314 11.6569 7 10 7C8.34314 7 7 8.34314 7 10C7 11.6569 8.34314 13 10 13Z"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    />
  </svg>
);

const ActivityKindIcon = ({
  kind,
  className,
}: {
  kind: ActivityKey;
  className?: string;
}) => {
  switch (kind) {
    case 'pending':
      return (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 3.5V10l2.5 1.5" />
        </svg>
      );
    case 'health':
      return (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M2.5 10h3.2l1.8-4.5 3.4 9 2-4.5h4.6" />
        </svg>
      );
    case 'approvals':
      return (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M10 2.5 4 5v4.5c0 3.7 2.5 6.6 6 8 3.5-1.4 6-4.3 6-8V5l-6-2.5zM10 7v3.5M10 13.2v.1" />
        </svg>
      );
    case 'safe':
      return (
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <circle
            cx="10"
            cy="10"
            r="8.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path d="M14.98 10.18h-1.22c-.37 0-.66.3-.66.68v1.83c0 .37-.3.68-.66.68H7.58c-.36 0-.66.3-.66.68v1.26c0 .38.3.68.66.68h5.14c.36 0 .66-.3.66-.68v-1.01c0-.38.29-.64.66-.64h.94c.37 0 .66-.3.66-.68v-2.12c0-.38-.3-.68-.66-.68z" />
          <path d="M6.92 7.68c0-.38.3-.68.66-.68h4.85c.37 0 .66-.3.66-.68V5.06c0-.38-.3-.68-.66-.68H7.3c-.37 0-.66.3-.66.68v.97c0 .38-.3.68-.66.68h-.94c-.37 0-.66.3-.66.68v2.12c0 .38.3.67.66.67h1.22c.37 0 .66-.3.66-.68z" />
          <path d="M9.43 8.85h1.17c.38 0 .69.32.69.71v1.21c0 .4-.31.71-.69.71H9.43c-.38 0-.69-.32-.69-.71V9.57c0-.4.31-.71.69-.71z" />
        </svg>
      );
    case 'perps':
      return (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M19.4993 9.42776C19.5167 11.0816 19.1902 12.6618 18.549 14.1717C17.6333 16.3216 15.438 18.0796 13.4333 16.2083C11.7984 14.6831 11.495 12.8368 9.04556 12.3836C5.80454 11.9671 5.72655 14.7015 3.60921 15.1517C1.24924 15.6601 0.466432 11.4521 0.501095 9.54106C0.535758 7.63001 1.01526 4.94412 3.06616 4.94412C5.42614 4.94412 5.585 7.48256 8.58049 7.27737C11.5471 7.06299 11.599 4.37142 13.5373 2.68394C15.2098 1.22615 17.1769 2.29499 18.1619 4.04985C19.0747 5.67302 19.4762 7.57794 19.4964 9.42776H19.4993Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'announcements':
      return (
        <svg
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M3.5 8v4h2.5l6 3.5v-11L6 8H3.5zM14.5 7.5a3.5 3.5 0 0 1 0 5M6.5 12l1 4" />
        </svg>
      );
  }
};

const loadActivitySettings = (): ActivitySettingsMap => {
  try {
    const raw = window.localStorage.getItem(ACTIVITY_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_ACTIVITY_SETTINGS;
    }
    const parsed = JSON.parse(raw) as Partial<ActivitySettingsMap>;
    return {
      pending:
        typeof parsed.pending === 'boolean'
          ? parsed.pending
          : DEFAULT_ACTIVITY_SETTINGS.pending,
      health:
        typeof parsed.health === 'boolean'
          ? parsed.health
          : DEFAULT_ACTIVITY_SETTINGS.health,
      approvals:
        typeof parsed.approvals === 'boolean'
          ? parsed.approvals
          : DEFAULT_ACTIVITY_SETTINGS.approvals,
      safe:
        typeof parsed.safe === 'boolean'
          ? parsed.safe
          : DEFAULT_ACTIVITY_SETTINGS.safe,
      perps:
        typeof parsed.perps === 'boolean'
          ? parsed.perps
          : DEFAULT_ACTIVITY_SETTINGS.perps,
    };
  } catch {
    return DEFAULT_ACTIVITY_SETTINGS;
  }
};

type ActivityTileConfig = {
  key: ActivityKey;
  label: string;
  badge?: number;
  alert?: boolean;
  toggleable?: boolean;
  onClick?: () => void;
};

const ActivitySettingsDialog = ({
  settings,
  labels,
  onToggle,
  onClose,
}: {
  settings: ActivitySettingsMap;
  labels: Record<ToggleableActivityKey, string>;
  onToggle: (key: ToggleableActivityKey) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('page.terminal.assets.activitySettingsTitle')}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[410px] max-w-[calc(100vw-32px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop p-0 font-term text-term-title-1 shadow-term-pop backdrop:bg-term-mask"
    >
      <div className="flex flex-col p-20">
        <div className="flex items-center justify-between gap-12">
          <div className="flex min-w-0 items-center gap-12">
            <span className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-title-1">
              <ActivityGearIcon className="h-[22px] w-[22px]" />
            </span>
            <h3 className="m-0 truncate text-term-subtitle-17 font-bold text-term-title-1">
              {t('page.terminal.assets.activitySettingsTitle')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('page.terminal.assets.close')}
            className="grid h-32 w-32 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        <p className="m-0 mt-14 text-term-body-14 text-term-text-foot">
          {t('page.terminal.assets.activitySettingsSummary')}
        </p>

        <ul className="m-0 mt-14 flex list-none flex-col rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-0 py-4">
          {TOGGLEABLE_ACTIVITY_KEYS.map((key) => {
            const checked = settings[key];
            return (
              <li
                key={key}
                className="flex min-h-[52px] items-center justify-between gap-12 px-14 py-8"
              >
                <div className="flex min-w-0 items-center gap-10">
                  <span
                    className={cn(
                      'grid h-24 w-24 shrink-0 place-items-center rounded-full bg-term-card-bg-small',
                      ACTIVITY_ICON_COLOR_CLASS[key]
                    )}
                  >
                    <ActivityKindIcon kind={key} className="h-16 w-16" />
                  </span>
                  <span className="truncate text-term-body-14 font-medium text-term-title-1">
                    {labels[key]}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  aria-label={labels[key]}
                  onClick={() => onToggle(key)}
                  className={cn(
                    'relative inline-flex h-[24px] w-[42px] shrink-0 cursor-pointer items-center rounded-full border border-solid p-[2px] transition-colors',
                    checked
                      ? 'border-term-brand-default bg-term-brand-default'
                      : 'border-term-line-card-sm bg-term-card-bg-input'
                  )}
                >
                  <span
                    className={cn(
                      'block h-18 w-18 rounded-full bg-term-title-1 transition-transform',
                      checked ? 'translate-x-[18px]' : 'translate-x-0'
                    )}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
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
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [settings, setSettings] = useState<ActivitySettingsMap>(
      loadActivitySettings
    );

    useEffect(() => {
      try {
        window.localStorage.setItem(
          ACTIVITY_SETTINGS_STORAGE_KEY,
          JSON.stringify(settings)
        );
      } catch {
        // 忽略受限存储环境的写入异常
      }
    }, [settings]);

    const handleToggleSetting = useCallback((key: ToggleableActivityKey) => {
      setSettings((prev) => ({
        ...prev,
        [key]: !prev[key],
      }));
    }, []);

    const toggleableLabels = useMemo<Record<ToggleableActivityKey, string>>(
      () => ({
        pending: t('page.terminal.assets.activityPending'),
        health: t('page.terminal.assets.activityHealth'),
        approvals: t('page.terminal.assets.activityApprovals'),
        safe: t('page.terminal.assets.activitySafe'),
        perps: t('page.terminal.assets.activityPerps'),
      }),
      [t]
    );

    const orderedTiles = useMemo(() => {
      const baseTiles: ActivityTileConfig[] = [
        {
          key: 'pending',
          label: toggleableLabels.pending,
          badge: pendingCount > 0 ? pendingCount : undefined,
          toggleable: true,
          onClick: onOpenPending,
        },
        {
          key: 'health',
          label: toggleableLabels.health,
          toggleable: true,
        },
        {
          key: 'approvals',
          label: toggleableLabels.approvals,
          alert: false,
          toggleable: true,
          onClick: () => navigate('/security/approvals'),
        },
        {
          key: 'safe',
          label: toggleableLabels.safe,
          toggleable: true,
          onClick: () => navigate('/more/multisig'),
        },
        {
          key: 'perps',
          label: toggleableLabels.perps,
          toggleable: true,
          onClick: () => navigate('/perps'),
        },
        {
          key: 'announcements',
          label: t('page.terminal.assets.activityAnnouncements'),
        },
      ];

      // 对齐原型：关闭某类提醒时不删除瓷砖，而是灰化、隐藏角标并顺延移至网格末尾
      const active: Array<ActivityTileConfig & { muted: boolean }> = [];
      const muted: Array<ActivityTileConfig & { muted: boolean }> = [];
      for (const tile of baseTiles) {
        const isMuted =
          tile.toggleable && !settings[tile.key as ToggleableActivityKey];
        if (isMuted) {
          muted.push({ ...tile, muted: true });
        } else {
          active.push({ ...tile, muted: false });
        }
      }
      return [...active, ...muted];
    }, [toggleableLabels, pendingCount, onOpenPending, navigate, t, settings]);

    return (
      <section
        aria-label={t('page.terminal.assets.activityTitle')}
        className={cn(
          'group/activity flex h-full min-h-0 min-w-0 flex-col gap-8 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-14',
          className
        )}
      >
        <div className="flex h-20 shrink-0 items-center justify-between gap-8 px-2">
          <h2 className="m-0 truncate text-term-caption-1 font-medium text-term-text-foot">
            {t('page.terminal.assets.activityTitle')}
          </h2>
          <button
            type="button"
            aria-label={t('page.terminal.assets.activitySettingsTitle')}
            aria-haspopup="dialog"
            onClick={() => setSettingsOpen(true)}
            className={cn(
              'shrink-0 cursor-pointer rounded-[6px] border-0 bg-transparent px-6 py-[1px] text-term-caption-1 font-medium text-term-brand-4 transition-opacity hover:bg-term-card-bg-small focus-visible:opacity-100',
              settingsOpen
                ? 'opacity-100'
                : 'opacity-0 group-hover/activity:opacity-100 group-focus-within/activity:opacity-100'
            )}
          >
            {t('page.terminal.assets.editActivity')}
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-2 gap-8">
          {orderedTiles.map((tile) => (
            <Tooltip
              key={tile.key}
              title={tile.label}
              placement="top"
              arrow={false}
              classNames={{
                root: 'filter-none',
                container:
                  'rounded-[6px] border border-solid border-term-line-card-sm bg-term-bg-pop px-8 py-4 font-term text-term-caption-1 font-medium text-term-title-1 shadow-term-pop',
              }}
            >
              <button
                type="button"
                aria-label={tile.label}
                data-muted={tile.muted ? '' : undefined}
                onClick={tile.onClick}
                disabled={!tile.onClick}
                className={cn(
                  'relative grid place-items-center overflow-hidden rounded-[12px] border border-solid border-term-line-card-lg bg-term-card-bg-large transition-colors',
                  tile.onClick
                    ? 'cursor-pointer hover:border-term-line-card-sm hover:bg-term-card-bg-small'
                    : 'cursor-default'
                )}
              >
                <span
                  className={cn(
                    'grid h-32 w-32 place-items-center transition-opacity',
                    tile.muted
                      ? 'text-term-text-foot opacity-55'
                      : ACTIVITY_ICON_COLOR_CLASS[tile.key]
                  )}
                >
                  <ActivityKindIcon
                    kind={tile.key}
                    className="h-[28px] w-[28px]"
                  />
                </span>
                {!tile.muted && tile.badge !== undefined && tile.badge > 0 ? (
                  <span
                    className={cn(
                      'absolute top-[6px] right-[9px] text-term-caption-1 font-medium tabular-nums',
                      tile.alert ? 'text-term-red-default' : 'text-term-brand-4'
                    )}
                  >
                    {tile.badge}
                  </span>
                ) : null}
              </button>
            </Tooltip>
          ))}
        </div>

        {settingsOpen ? (
          <ActivitySettingsDialog
            settings={settings}
            labels={toggleableLabels}
            onToggle={handleToggleSetting}
            onClose={() => setSettingsOpen(false)}
          />
        ) : null}
      </section>
    );
  }
);
