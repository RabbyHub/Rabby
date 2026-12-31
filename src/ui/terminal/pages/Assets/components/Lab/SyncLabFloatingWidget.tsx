import React, { memo, useCallback, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Account } from '@/background/service/preference';
import type { BalanceCacheData } from '@/db/schema/balance';
import { cn } from '@/ui/utils/cn';
import { useConsistencyStore } from '../../../../assets-engine';
import type { StorageCapabilities } from '../../../../assets-engine';
import { ConsistencyLabDialog } from './ConsistencyLabDialog';

const LabFlaskIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-16 w-16" aria-hidden="true">
    <path
      d="M7.5 3H12.5M8.5 3V7.3L4.4 14.3C3.8 15.3 4.5 16.5 5.7 16.5H14.3C15.5 16.5 16.2 15.3 15.6 14.3L11.5 7.3V3"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6.4 12.2H13.6"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    <circle cx="9.2" cy="14.3" r="0.85" fill="currentColor" />
    <circle cx="11.6" cy="13.8" r="0.7" fill="currentColor" />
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
    account,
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
    account?: Account | null;
    capabilities: StorageCapabilities;
    balance: BalanceCacheData | null;
    localEvmAssetsSum: number;
    isFilterScam: boolean;
    onToggleFilterScam: () => void;
    onCheckNow: () => void;
    onFullRefresh: () => void;
    onTogglePolling: () => void;
  }) => {
    const [open, setOpen] = useState(false);

    const {
      pollingEnabled,
      showSyncHighlights,
      currentPollIntervalMs,
      isBootstrapping,
      isSyncingHistory,
      lastCheckedAt,
      events,
    } = useConsistencyStore(
      useShallow((state) => ({
        pollingEnabled: state.pollingEnabled,
        showSyncHighlights: state.showSyncHighlights,
        currentPollIntervalMs: state.currentPollIntervalMs,
        isBootstrapping: state.isBootstrapping,
        isSyncingHistory: state.isSyncingHistory,
        lastCheckedAt: state.lastCheckedAt,
        events: state.events,
      }))
    );

    const handleToggleHighlights = useCallback(() => {
      const {
        showSyncHighlights: current,
        setShowSyncHighlights,
      } = useConsistencyStore.getState();
      setShowSyncHighlights(!current);
    }, []);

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
          title="同步实验台 (Sync Lab)"
          aria-label="同步实验台 (Sync Lab)"
          aria-haspopup="dialog"
          className="fixed right-[100px] bottom-[100px] z-30 grid h-[34px] w-[34px] cursor-pointer place-items-center rounded-full border border-solid border-term-line-card-sm bg-term-card-bg-large font-term text-term-text-body shadow-lg transition-all hover:scale-105 hover:border-term-brand-disable hover:bg-term-card-bg-medium hover:text-term-title-1"
        >
          <LabFlaskIcon />
          <span
            className={cn(
              'absolute right-[2px] bottom-[2px] h-[7px] w-[7px] rounded-full border-[1.5px] border-solid border-term-card-bg-large',
              isSyncing
                ? 'animate-pulse bg-term-blue-default'
                : pollingEnabled
                ? 'bg-term-green-default'
                : 'bg-term-text-sec'
            )}
          />
          {deltaEventCount > 0 ? (
            <span className="absolute -top-[4px] -right-[4px] grid h-[15px] min-w-[15px] place-items-center rounded-full bg-term-brand-default px-4 text-term-tag-label leading-none font-bold text-term-title-1 tabular-nums">
              {deltaEventCount > 99 ? '99+' : deltaEventCount}
            </span>
          ) : null}
        </button>

        {open ? (
          <ConsistencyLabDialog
            address={address}
            account={account}
            capabilities={capabilities}
            balance={balance}
            localEvmAssetsSum={localEvmAssetsSum}
            pollingEnabled={pollingEnabled}
            showSyncHighlights={showSyncHighlights}
            currentPollIntervalMs={currentPollIntervalMs}
            isSyncing={isSyncing}
            lastCheckedAt={lastCheckedAt}
            events={events}
            isFilterScam={isFilterScam}
            onToggleFilterScam={onToggleFilterScam}
            onToggleHighlights={handleToggleHighlights}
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
