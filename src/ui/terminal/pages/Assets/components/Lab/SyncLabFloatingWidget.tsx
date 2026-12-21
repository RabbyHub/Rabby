import React, { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import type { BalanceCacheData } from '@/db/schema/balance';
import { cn } from '@/ui/utils/cn';
import { useConsistencyStore } from '../../../../assets-engine';
import type { StorageCapabilities } from '../../../../assets-engine';
import { ConsistencyLabDialog } from './ConsistencyLabDialog';

const LabRadarIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-18 w-18" aria-hidden="true">
    <path
      d="M2.5 10.5H5.8L7.9 5.5L11.4 14.5L13.5 10.5H17.5"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Self-contained floating trigger + modal for Sync Lab.
 * Subscribes to high-frequency polling/event telemetry in isolation so 20s idle
 * polls never re-render the main Assets page or token/protocol lists.
 */
export const SyncLabFloatingWidget = memo(
  ({
    address,
    capabilities,
    balance,
    localEvmAssetsSum,
    isFilterScam,
    onToggleFilterScam,
    onCheckNow,
    onFullRefresh,
    onTogglePolling,
  }: {
    address: string;
    capabilities: StorageCapabilities;
    balance: BalanceCacheData | null;
    localEvmAssetsSum: number;
    isFilterScam: boolean;
    onToggleFilterScam: () => void;
    onCheckNow: () => void;
    onFullRefresh: () => void;
    onTogglePolling: () => void;
  }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);

    const {
      pollingEnabled,
      isBootstrapping,
      isSyncingHistory,
      lastCheckedAt,
      events,
    } = useConsistencyStore(
      useShallow((state) => ({
        pollingEnabled: state.pollingEnabled,
        isBootstrapping: state.isBootstrapping,
        isSyncingHistory: state.isSyncingHistory,
        lastCheckedAt: state.lastCheckedAt,
        events: state.events,
      }))
    );

    const isSyncing = isSyncingHistory || isBootstrapping;
    const deltaEventCount = useMemo(
      () => events.filter((e) => e.mode === 'delta').length,
      [events]
    );

    if (!address) {
      return null;
    }

    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={t('page.terminal.assets.syncLab')}
          aria-label={t('page.terminal.assets.syncLab')}
          aria-haspopup="dialog"
          className="fixed right-20 bottom-20 z-30 grid h-[44px] w-[44px] cursor-pointer place-items-center rounded-full border border-solid border-term-line-card-sm bg-term-card-bg-large font-term text-term-text-body shadow-lg transition-all hover:scale-105 hover:border-term-brand-disable hover:bg-term-card-bg-medium hover:text-term-title-1"
        >
          <LabRadarIcon />
          <span
            className={cn(
              'absolute right-[3px] bottom-[3px] h-[9px] w-[9px] rounded-full border-[2px] border-solid border-term-card-bg-large',
              isSyncing
                ? 'animate-pulse bg-term-blue-default'
                : pollingEnabled
                ? 'bg-term-green-default'
                : 'bg-term-text-sec'
            )}
          />
          {deltaEventCount > 0 ? (
            <span className="absolute -top-[4px] -right-[4px] grid min-w-[18px] h-[18px] place-items-center rounded-full bg-term-brand-default px-4 text-[10px] leading-none font-bold text-white tabular-nums">
              {deltaEventCount > 99 ? '99+' : deltaEventCount}
            </span>
          ) : null}
        </button>

        {open ? (
          <ConsistencyLabDialog
            address={address}
            capabilities={capabilities}
            balance={balance}
            localEvmAssetsSum={localEvmAssetsSum}
            pollingEnabled={pollingEnabled}
            isSyncing={isSyncing}
            lastCheckedAt={lastCheckedAt}
            events={events}
            isFilterScam={isFilterScam}
            onToggleFilterScam={onToggleFilterScam}
            onCheckNow={onCheckNow}
            onFullRefresh={onFullRefresh}
            onTogglePolling={onTogglePolling}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </>
    );
  }
);
