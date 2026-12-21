import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import type { BalanceCacheData } from '@/db/schema/balance';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type {
  ConsistencyEventRecord,
  ExecutorStepTrace,
  StorageCapabilities,
} from '../../../../assets-engine';

const StepPill = ({
  label,
  trace,
}: {
  label: string;
  trace: ExecutorStepTrace;
}) => {
  const tone =
    trace.status === 'success'
      ? 'border-term-green-disable bg-term-green-bg-1 text-term-green-default'
      : trace.status === 'error'
      ? 'border-term-red-disable bg-term-red-bg-1 text-term-red-default'
      : trace.status === 'running'
      ? 'border-term-blue-disable bg-term-blue-bg-1 text-term-blue-default'
      : 'border-term-line-card-lg bg-term-card-bg-small text-term-text-foot';

  return (
    <span
      title={trace.error || trace.detail || trace.status}
      className={cn(
        'inline-flex items-center gap-4 rounded-[6px] border border-solid px-6 py-[2px] text-term-tag-label font-medium tabular-nums',
        tone
      )}
    >
      <span>{label}</span>
      <span>{trace.status}</span>
      {trace.durationMs > 0 ? <span>{trace.durationMs}ms</span> : null}
    </span>
  );
};

export const ConsistencyLabDialog = ({
  address,
  capabilities,
  balance,
  localEvmAssetsSum,
  pollingEnabled,
  isSyncing,
  lastCheckedAt,
  events,
  isFilterScam,
  onToggleFilterScam,
  onCheckNow,
  onFullRefresh,
  onTogglePolling,
  onClose,
}: {
  address: string;
  capabilities: StorageCapabilities;
  balance: BalanceCacheData | null;
  localEvmAssetsSum: number;
  pollingEnabled: boolean;
  isSyncing: boolean;
  lastCheckedAt: number;
  events: ConsistencyEventRecord[];
  isFilterScam: boolean;
  onToggleFilterScam: () => void;
  onCheckNow: () => void;
  onFullRefresh: () => void;
  onTogglePolling: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'changes'>('all');

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const changeEventsCount = useMemo(
    () =>
      events.filter((ev) => ev.mode === 'delta' || ev.mode === 'full_fallback')
        .length,
    [events]
  );

  const visibleEvents = useMemo(
    () =>
      logFilter === 'changes'
        ? events.filter(
            (ev) => ev.mode === 'delta' || ev.mode === 'full_fallback'
          )
        : events,
    [events, logFilter]
  );

  const apiEvmBalance = balance?.evmUsdValue ?? 0;
  const appChainBalance = balance?.appChainUsdValue ?? 0;
  const diff = localEvmAssetsSum - apiEvmBalance;
  const hasSignificantDiff = Math.abs(diff) >= 1;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('page.terminal.assets.syncLab')}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      className="m-auto h-[620px] max-h-[calc(100vh-32px)] w-[680px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[16px] border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-title-1 backdrop:bg-term-mask"
    >
      <div className="flex h-full flex-col bg-term-card-bg-medium">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-12 border-b border-solid border-term-line px-20 py-14">
          <div className="min-w-0">
            <h3 className="m-0 text-term-subtitle-17 font-bold text-term-title-1">
              {t('page.terminal.assets.syncLab')}
            </h3>
            <div className="mt-2 truncate font-mono text-term-tag-label text-term-text-foot">
              {address} · history:{capabilities.historyInDb ? 'DB' : 'Mem'} ·
              token/defi:{capabilities.tokenInDb ? 'DB' : 'Mem'} · balance:
              {capabilities.balanceInDb ? 'DB' : 'Mem'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('page.terminal.assets.close')}
            className="grid h-32 w-32 shrink-0 place-items-center rounded-term-element text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        {/* Action controls + API vs Local diagnostic bar */}
        <div className="flex shrink-0 flex-col gap-12 border-b border-solid border-term-line px-20 py-14">
          <div className="flex flex-wrap items-center gap-8">
            <button
              type="button"
              disabled={isSyncing}
              onClick={onCheckNow}
              className="h-[32px] rounded-term-element border-0 bg-term-brand-default px-12 text-term-caption-2 font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              {t('page.terminal.assets.checkNow')}
            </button>
            <button
              type="button"
              disabled={isSyncing}
              onClick={onFullRefresh}
              className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 text-term-caption-2 font-medium text-term-title-1 hover:border-term-brand-disable disabled:opacity-50"
            >
              {t('page.terminal.assets.fullRefresh')}
            </button>
            <button
              type="button"
              onClick={onTogglePolling}
              className={cn(
                'h-[32px] rounded-term-element border border-solid px-12 text-term-caption-2 font-medium',
                pollingEnabled
                  ? 'border-term-green-disable bg-term-green-bg-1 text-term-green-default'
                  : 'border-term-line-card-sm bg-term-card-bg-small text-term-text-foot'
              )}
            >
              {pollingEnabled
                ? t('page.terminal.assets.autoPollOn')
                : t('page.terminal.assets.autoPollOff')}
            </button>
            <button
              type="button"
              onClick={onToggleFilterScam}
              className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-1 text-term-text-body hover:text-term-title-1"
            >
              {isFilterScam
                ? t('page.terminal.assets.hideScam')
                : t('page.terminal.assets.showAll')}
            </button>
            {lastCheckedAt > 0 ? (
              <span className="ml-auto text-term-tag-label text-term-text-foot tabular-nums">
                Last check: {new Date(lastCheckedAt).toLocaleTimeString()}
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-4 gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small p-10 tabular-nums">
            <div>
              <div className="text-term-tag-label text-term-text-foot">
                {t('page.terminal.assets.diagnosticApiBalance')}
              </div>
              <div className="mt-2 text-term-body-14 font-bold text-term-title-1">
                {formatUsdValue(apiEvmBalance)}
              </div>
            </div>
            <div>
              <div className="text-term-tag-label text-term-text-foot">
                {t('page.terminal.assets.diagnosticLocalSum')}
              </div>
              <div className="mt-2 text-term-body-14 font-bold text-term-title-1">
                {formatUsdValue(localEvmAssetsSum)}
              </div>
            </div>
            <div>
              <div className="text-term-tag-label text-term-text-foot">
                {t('page.terminal.assets.diagnosticDelta')}
              </div>
              <div
                className={cn(
                  'mt-2 text-term-body-14 font-bold',
                  hasSignificantDiff
                    ? 'text-term-orange-default'
                    : 'text-term-green-default'
                )}
              >
                {diff >= 0 ? '+' : '-'}
                {formatUsdValue(Math.abs(diff))}
              </div>
            </div>
            <div>
              <div className="text-term-tag-label text-term-text-foot">
                {t('page.terminal.assets.diagnosticAppChain')}
              </div>
              <div className="mt-2 text-term-body-14 font-bold text-term-text-body">
                {formatUsdValue(appChainBalance)}
              </div>
            </div>
          </div>
        </div>

        {/* 4-Layer Event Timeline */}
        <div className="flex shrink-0 items-center justify-between gap-8 border-b border-solid border-term-line px-20 py-8">
          <div className="inline-flex items-center gap-6">
            <button
              type="button"
              onClick={() => setLogFilter('all')}
              className={cn(
                'h-[24px] rounded-[6px] border border-solid px-8 text-term-tag-label font-medium',
                logFilter === 'all'
                  ? 'border-term-brand-disable bg-term-brand-1 text-term-brand-4'
                  : 'border-term-line-card-lg bg-transparent text-term-text-foot hover:text-term-title-1'
              )}
            >
              All ({events.length})
            </button>
            <button
              type="button"
              onClick={() => setLogFilter('changes')}
              className={cn(
                'h-[24px] rounded-[6px] border border-solid px-8 text-term-tag-label font-medium',
                logFilter === 'changes'
                  ? 'border-term-brand-disable bg-term-brand-1 text-term-brand-4'
                  : 'border-term-line-card-lg bg-transparent text-term-text-foot hover:text-term-title-1'
              )}
            >
              Asset updates ({changeEventsCount})
            </button>
          </div>
          <span className="text-term-tag-label text-term-text-foot">
            Showing tx triggers &amp; asset refreshes
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-20 py-14">
          {!visibleEvents.length ? (
            <div className="grid h-[160px] place-items-center text-term-caption-2 text-term-text-foot">
              Waiting for consistency events...
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-8 p-0">
              {visibleEvents.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small p-12"
                >
                  <div className="mb-6 flex items-center justify-between gap-8 text-term-caption-1">
                    <div className="flex items-center gap-6">
                      <span className="rounded-[5px] bg-term-brand-1 px-6 py-[1px] font-bold text-term-brand-4">
                        {ev.trigger}
                      </span>
                      <span className="font-medium text-term-title-1">
                        {ev.mode}
                      </span>
                      {ev.detectedTxCount > 0 ? (
                        <span className="text-term-green-default">
                          +{ev.detectedTxCount} tx
                        </span>
                      ) : null}
                      {ev.ignoredTxCount > 0 ? (
                        <span className="text-term-text-foot">
                          ({ev.ignoredTxCount} ignored)
                        </span>
                      ) : null}
                    </div>
                    <span className="text-term-tag-label text-term-text-foot tabular-nums">
                      {new Date(ev.startedAt).toLocaleTimeString()} ·{' '}
                      {Math.max(0, ev.finishedAt - ev.startedAt)}ms
                    </span>
                  </div>

                  {ev.steps.history.detail || ev.steps.history.error ? (
                    <div
                      className={cn(
                        'mb-6 font-mono text-term-tag-label',
                        ev.steps.history.error
                          ? 'text-term-red-default'
                          : 'text-term-text-foot'
                      )}
                    >
                      {ev.steps.history.error || ev.steps.history.detail}
                    </div>
                  ) : null}

                  {ev.scope.chains.length || ev.scope.projectIds.length ? (
                    <div className="mb-6 font-mono text-term-tag-label text-term-text-body">
                      {ev.scope.chains.length
                        ? `chains=[${ev.scope.chains.join(', ')}] `
                        : ''}
                      {ev.scope.projectIds.length
                        ? `protocols=[${ev.scope.projectIds.join(', ')}]`
                        : ''}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-6">
                    <StepPill label="L1 History" trace={ev.steps.history} />
                    <StepPill label="L3 Balance" trace={ev.steps.balance} />
                    <StepPill label="L3 Tokens" trace={ev.steps.tokens} />
                    <StepPill label="L3 Protocols" trace={ev.steps.protocols} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
};
