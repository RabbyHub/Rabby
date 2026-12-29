import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RcIconCloseCC } from 'ui/assets/terminal';
import type { Account } from '@/background/service/preference';
import type { BalanceCacheData } from '@/db/schema/balance';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type {
  ConsistencyEventRecord,
  ExecutorStepStatus,
  ExecutorStepTrace,
  StorageCapabilities,
  SyncTriggerSource,
} from '../../../../assets-engine';
import { ChaintableLabPanel } from './ChaintableLabPanel';

const TRIGGER_LABELS: Record<SyncTriggerSource, string> = {
  bootstrap: '冷启动',
  tx_completed: '交易上链',
  focus: '切回聚焦',
  poll: '定时轮询',
  cross_tab: '跨页同步',
  manual: '手动触发',
};

const MODE_LABELS: Record<ConsistencyEventRecord['mode'], string> = {
  bootstrap: '初始化',
  tx_check: '交易探测',
  delta: '增量刷新',
  full_fallback: '全量兜底',
  noop: '忽略/异常',
};

const STEP_STATUS_LABELS: Record<ExecutorStepStatus, string> = {
  idle: '空闲',
  running: '执行中',
  success: '成功',
  skipped: '跳过',
  error: '失败',
};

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
      title={trace.error || trace.detail || STEP_STATUS_LABELS[trace.status]}
      className={cn(
        'inline-flex items-center gap-4 rounded-[6px] border border-solid px-6 py-[2px] text-term-tag-label font-medium tabular-nums',
        tone
      )}
    >
      <span>{label}</span>
      <span>{STEP_STATUS_LABELS[trace.status]}</span>
      {trace.durationMs > 0 ? <span>{trace.durationMs}ms</span> : null}
    </span>
  );
};

export const ConsistencyLabDialog = ({
  address,
  account,
  capabilities,
  balance,
  localEvmAssetsSum,
  pollingEnabled,
  showSyncHighlights,
  currentPollIntervalMs,
  isSyncing,
  lastCheckedAt,
  events,
  isFilterScam,
  onToggleFilterScam,
  onToggleHighlights,
  onCheckNow,
  onFullRefresh,
  onTogglePolling,
  onClose,
}: {
  address: string;
  account?: Account | null;
  capabilities: StorageCapabilities;
  balance: BalanceCacheData | null;
  localEvmAssetsSum: number;
  pollingEnabled: boolean;
  showSyncHighlights: boolean;
  currentPollIntervalMs: number;
  isSyncing: boolean;
  lastCheckedAt: number;
  events: ConsistencyEventRecord[];
  isFilterScam: boolean;
  onToggleFilterScam: () => void;
  onToggleHighlights: () => void;
  onCheckNow: () => void;
  onFullRefresh: () => void;
  onTogglePolling: () => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [labTab, setLabTab] = useState<'chaintable' | 'legacy'>('chaintable');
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
      aria-label="同步实验台"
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
            <div className="flex items-center gap-10">
              <h3 className="m-0 text-term-subtitle-17 font-bold text-term-title-1">
                同步实验台 (Sync Lab)
              </h3>
              <div className="inline-flex rounded-[6px] border border-solid border-term-line-card-lg bg-term-card-bg-small p-[2px]">
                <button
                  type="button"
                  onClick={() => setLabTab('chaintable')}
                  className={cn(
                    'h-[22px] rounded-[4px] border-0 px-8 text-term-tag-label font-medium',
                    labTab === 'chaintable'
                      ? 'bg-term-brand-default text-white'
                      : 'bg-transparent text-term-text-foot hover:text-term-title-1'
                  )}
                >
                  Chaintable 新架构 (Mock)
                </button>
                <button
                  type="button"
                  onClick={() => setLabTab('legacy')}
                  className={cn(
                    'h-[22px] rounded-[4px] border-0 px-8 text-term-tag-label font-medium',
                    labTab === 'legacy'
                      ? 'bg-term-brand-default text-white'
                      : 'bg-transparent text-term-text-foot hover:text-term-title-1'
                  )}
                >
                  旧版同步日志
                </button>
              </div>
            </div>
            <div className="mt-2 truncate font-mono text-term-tag-label text-term-text-foot">
              {address} · Token/历史: Chaintable 4表 · 旧引擎:
              {capabilities.defiInDb ? 'DB' : '内存'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="关闭"
            className="grid h-32 w-32 shrink-0 place-items-center rounded-term-element text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        {labTab === 'chaintable' ? (
          <ChaintableLabPanel
            address={address}
            account={account}
            isFilterScam={isFilterScam}
            onToggleFilterScam={onToggleFilterScam}
          />
        ) : (
          <>
            {/* Action controls + API vs Local diagnostic bar */}
            <div className="flex shrink-0 flex-col gap-12 border-b border-solid border-term-line px-20 py-14">
              <div className="flex flex-wrap items-center gap-8">
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onCheckNow}
                  className="h-[32px] rounded-term-element border-0 bg-term-brand-default px-12 text-term-caption-2 font-bold text-white hover:opacity-90 disabled:opacity-50"
                >
                  检查新交易
                </button>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onFullRefresh}
                  className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 text-term-caption-2 font-medium text-term-title-1 hover:border-term-brand-disable disabled:opacity-50"
                >
                  全量刷新
                </button>
                <button
                  type="button"
                  onClick={onTogglePolling}
                  title="自适应指数退避 25s – 180s"
                  className={cn(
                    'h-[32px] rounded-term-element border border-solid px-12 text-term-caption-2 font-medium tabular-nums',
                    pollingEnabled
                      ? 'border-term-green-disable bg-term-green-bg-1 text-term-green-default'
                      : 'border-term-line-card-sm bg-term-card-bg-small text-term-text-foot'
                  )}
                >
                  {pollingEnabled
                    ? `自动轮询: 开 (${Math.round(
                        currentPollIntervalMs / 1000
                      )}s)`
                    : '自动轮询: 关'}
                </button>
                <button
                  type="button"
                  onClick={onToggleHighlights}
                  title="控制交易历史、代币、协议的实验期联动高亮"
                  className={cn(
                    'h-[32px] rounded-term-element border border-solid px-10 text-term-caption-1 font-medium',
                    showSyncHighlights
                      ? 'border-term-green-disable bg-term-green-bg-1 text-term-green-default'
                      : 'border-term-line-card-sm bg-term-card-bg-small text-term-text-foot hover:text-term-title-1'
                  )}
                >
                  {showSyncHighlights ? '联动高亮: 开' : '联动高亮: 关'}
                </button>
                <button
                  type="button"
                  onClick={onToggleFilterScam}
                  className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-1 text-term-text-body hover:text-term-title-1"
                >
                  {isFilterScam ? '已隐藏诈骗交易' : '显示全部交易'}
                </button>
                {lastCheckedAt > 0 ? (
                  <span className="ml-auto text-term-tag-label text-term-text-foot tabular-nums">
                    上次检查: {new Date(lastCheckedAt).toLocaleTimeString()}
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-4 gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small p-10 tabular-nums">
                <div>
                  <div className="text-term-tag-label text-term-text-foot">
                    API EVM 余额
                  </div>
                  <div className="mt-2 text-term-body-14 font-bold text-term-title-1">
                    {formatUsdValue(apiEvmBalance)}
                  </div>
                </div>
                <div>
                  <div className="text-term-tag-label text-term-text-foot">
                    本地 Tokens + DeFi
                  </div>
                  <div className="mt-2 text-term-body-14 font-bold text-term-title-1">
                    {formatUsdValue(localEvmAssetsSum)}
                  </div>
                </div>
                <div>
                  <div className="text-term-tag-label text-term-text-foot">
                    差值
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
                    AppChain 余额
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
                  全部 ({events.length})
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
                  资产更新 ({changeEventsCount})
                </button>
              </div>
              <span className="text-term-tag-label text-term-text-foot">
                展示 tx 触发检查与资产刷新日志
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-20 py-14">
              {!visibleEvents.length ? (
                <div className="grid h-[160px] place-items-center text-term-caption-2 text-term-text-foot">
                  等待同步事件...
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
                            {TRIGGER_LABELS[ev.trigger] || ev.trigger}
                          </span>
                          <span className="font-medium text-term-title-1">
                            {MODE_LABELS[ev.mode] || ev.mode}
                          </span>
                          {ev.detectedTxCount > 0 ? (
                            <span className="text-term-green-default">
                              +{ev.detectedTxCount} 笔交易
                            </span>
                          ) : null}
                          {ev.ignoredTxCount > 0 ? (
                            <span className="text-term-text-foot">
                              (忽略 {ev.ignoredTxCount} 笔)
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
                            ? `涉及链=[${ev.scope.chains.join(', ')}] `
                            : ''}
                          {ev.scope.projectIds.length
                            ? `涉及协议=[${ev.scope.projectIds.join(', ')}]`
                            : ''}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap gap-6">
                        <StepPill label="L1 历史" trace={ev.steps.history} />
                        <StepPill label="L3 余额" trace={ev.steps.balance} />
                        <StepPill label="L3 代币" trace={ev.steps.tokens} />
                        <StepPill label="L3 协议" trace={ev.steps.protocols} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
};
