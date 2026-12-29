import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Account } from '@/background/service/preference';
import { DISABLED_IDLE_SNAPSHOT } from '../business/businessEngine';
import type { BusinessDataEngine } from '../business/businessEngine';
import type {
  BusinessApiMap,
  BusinessApiName,
  BusinessQuerySnapshot,
} from '../business/types';
import type { SyncEngineStatus } from '../sync/syncEngine';
import { getChaintableRuntime } from './runtime';

export interface UseBusinessQueryOptions {
  enabled?: boolean;
  account?: Account | null;
  engine?: BusinessDataEngine;
}

/**
 * UI 层唯一数据订阅入口（基于 React 19 useSyncExternalStore）。
 * 依赖不可变快照引用与稳定序列化 subKey，防止内联参数对象引发无限重渲染或反复退订。
 */
export function useBusinessQuery<K extends BusinessApiName>(
  apiName: K,
  params: BusinessApiMap[K]['params'] | null,
  options: UseBusinessQueryOptions = {}
): BusinessQuerySnapshot<K> {
  const { enabled = true, account, engine } = options;
  const runtime = useMemo(() => getChaintableRuntime(), []);
  const businessEngine = engine ?? runtime.getBusinessEngine(account);

  const isActive = Boolean(enabled && params && params.address);
  const queryKey =
    isActive && params
      ? businessEngine.buildKey(apiName, params)
      : '__disabled__';

  const stableRef = useRef<{
    key: string;
    params: BusinessApiMap[K]['params'] | null;
  }>({ key: queryKey, params: isActive ? params : null });
  if (stableRef.current.key !== queryKey) {
    stableRef.current = { key: queryKey, params: isActive ? params : null };
  }
  const stableParams = stableRef.current.params;

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!stableParams) {
        return () => undefined;
      }
      return businessEngine.subscribe(apiName, stableParams, () => {
        onStoreChange();
      });
    },
    [businessEngine, apiName, stableParams]
  );

  const getSnapshot = useCallback((): BusinessQuerySnapshot<K> => {
    if (!stableParams) {
      return DISABLED_IDLE_SNAPSHOT as BusinessQuerySnapshot<K>;
    }
    return businessEngine.getSnapshot(apiName, stableParams);
  }, [businessEngine, apiName, stableParams]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** 观测当前同步引擎状态（供初始化骨架屏与 Lab 面板使用） */
export function useSyncEngineStatus(
  account?: Account | null
): SyncEngineStatus {
  const runtime = useMemo(() => getChaintableRuntime(), []);
  const syncEngine = runtime.getSyncEngine(account);

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      syncEngine.subscribeStatus(() => {
        onStoreChange();
      }),
    [syncEngine]
  );

  const getSnapshot = useCallback(() => syncEngine.getStatus(), [syncEngine]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
