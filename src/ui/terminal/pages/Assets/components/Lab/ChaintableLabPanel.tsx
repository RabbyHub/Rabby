import React, { useEffect, useMemo, useState } from 'react';
import type { Account } from '@/background/service/preference';
import {
  getChaintableRuntime,
  useSyncEngineStatus,
} from '../../../../data-arch';
import type { StorageStats } from '../../../../data-arch';

/**
 * 独立的 Chaintable 三层新架构调试面板（与旧版 Sync Lab 彻底解耦）。
 * 仅通过 data-arch/index.ts 公共入口触发 Mock SSE 推流与观测 4 表运行态。
 */
export const ChaintableLabPanel = ({
  address,
  account,
  isFilterScam,
  onToggleFilterScam,
}: {
  address: string;
  account?: Account | null;
  isFilterScam: boolean;
  onToggleFilterScam: () => void;
}) => {
  const runtime = useMemo(() => getChaintableRuntime(), []);
  const syncStatus = useSyncEngineStatus(account);
  const [stats, setStats] = useState<StorageStats | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void runtime.debug
        .getDbStats(address || undefined, account)
        .then((next) => {
          if (active) {
            setStats(next);
          }
        })
        .catch(() => undefined);
    };
    refresh();
    const unsub = runtime.getDatabase(account).subscribeChanges(() => {
      refresh();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [runtime, address, account, syncStatus.lastSyncedAt]);

  const activeBizSubCount = useMemo(
    () => runtime.debug.getActiveSubscriptions(account).length,
    // 随同步状态刷新统计数量
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtime, account, syncStatus.lastSyncedAt, syncStatus.phase]
  );

  return (
    <>
      <div className="flex shrink-0 flex-col gap-12 border-b border-solid border-term-line px-20 py-14">
        <div className="flex flex-wrap items-center gap-8">
          <button
            type="button"
            disabled={!address}
            onClick={() => runtime.debug.simulateSwap(address)}
            className="h-[32px] rounded-term-element border-0 bg-term-brand-default px-12 text-term-caption-2 font-bold text-white hover:opacity-90 disabled:opacity-50"
          >
            推送 Swap (block_event)
          </button>
          <button
            type="button"
            disabled={!address}
            onClick={() => runtime.debug.simulateReceiveNewToken(address)}
            className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-2 font-medium text-term-title-1 hover:border-term-brand-disable disabled:opacity-50"
          >
            推送新币入账 (异步补查)
          </button>
          <button
            type="button"
            disabled={!address}
            onClick={() => runtime.debug.simulatePriceTick()}
            className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-2 font-medium text-term-title-1 hover:border-term-brand-disable disabled:opacity-50"
          >
            推送币价跳动 (time_event)
          </button>
          <button
            type="button"
            disabled={!address}
            onClick={() =>
              runtime.debug.simulateDisconnectWithMissedBlock(address)
            }
            className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-1 font-medium text-term-text-body hover:text-term-title-1 disabled:opacity-50"
          >
            模拟断线重初始化
          </button>
          <button
            type="button"
            onClick={onToggleFilterScam}
            className="h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-1 text-term-text-body hover:text-term-title-1"
          >
            {isFilterScam ? '已隐藏诈骗交易' : '显示全部交易'}
          </button>
          <button
            type="button"
            disabled={!address}
            onClick={() => {
              void runtime.debug.resetMockData(address, account);
            }}
            className="ml-auto h-[32px] rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 text-term-caption-1 text-term-text-foot hover:text-term-title-1 disabled:opacity-50"
          >
            重置 Mock 库
          </button>
        </div>

        <div className="grid grid-cols-4 gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small p-10 tabular-nums">
          <div>
            <div className="text-term-tag-label text-term-text-foot">
              写入角色 / 阶段
            </div>
            <div className="mt-2 text-term-body-14 font-bold text-term-green-default">
              {syncStatus.role.toUpperCase()} · {syncStatus.phase}
            </div>
          </div>
          <div>
            <div className="text-term-tag-label text-term-text-foot">
              固定 Top-100 币价
            </div>
            <div className="mt-2 text-term-body-14 font-bold text-term-title-1">
              {syncStatus.fixedPriceTokenCount} 个主流币
            </div>
          </div>
          <div>
            <div className="text-term-tag-label text-term-text-foot">
              业务层活跃订阅
            </div>
            <div className="mt-2 text-term-body-14 font-bold text-term-title-1">
              {activeBizSubCount} 个接口
            </div>
          </div>
          <div>
            <div className="text-term-tag-label text-term-text-foot">
              本地 4 表行数
            </div>
            <div className="mt-2 text-term-caption-2 font-bold text-term-text-body">
              {stats
                ? `余额 ${stats.user_token_balance} / 事件 ${stats.user_block_event} / 价 ${stats.token_price}`
                : '读取中...'}
            </div>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-20 py-14">
        {!syncStatus.logs.length ? (
          <div className="grid h-[160px] place-items-center text-term-caption-2 text-term-text-foot">
            等待 Chaintable 同步事件...
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-8 p-0">
            {syncStatus.logs.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-12 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small px-12 py-8 text-term-caption-1"
              >
                <div className="flex min-w-0 items-center gap-8">
                  <span className="shrink-0 rounded-[5px] bg-term-brand-1 px-6 py-[1px] font-mono text-term-tag-label font-bold text-term-brand-4">
                    {entry.kind}
                  </span>
                  <span className="truncate text-term-text-body">
                    {entry.detail}
                  </span>
                </div>
                <span className="shrink-0 text-term-tag-label text-term-text-foot tabular-nums">
                  {new Date(entry.timestamp * 1000).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
};
