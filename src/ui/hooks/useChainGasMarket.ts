import { GasLevel } from '@rabby-wallet/rabby-api/dist/types';
import { useMemo, useRef } from 'react';
import { useAsync } from 'react-use';

export interface UseChainGasMarketParams {
  chainServerId?: string;
  enabled?: boolean;
  loadGasMarket: (chainServerId: string) => Promise<GasLevel[]>;
}

/** 按链隔离拉取 gasMarketV2，切链在途或请求失败时不暴露旧链的 gasList。 */
export const useChainGasMarket = ({
  chainServerId,
  enabled = true,
  loadGasMarket,
}: UseChainGasMarketParams) => {
  const loadGasMarketRef = useRef(loadGasMarket);
  loadGasMarketRef.current = loadGasMarket;

  const { value: gasMarketState, loading } = useAsync(async () => {
    if (!enabled || !chainServerId) {
      return undefined;
    }

    const list = await loadGasMarketRef.current(chainServerId);
    return {
      chainServerId,
      list,
    };
  }, [chainServerId, enabled]);

  const gasList = useMemo(
    () =>
      enabled &&
      !!chainServerId &&
      gasMarketState?.chainServerId === chainServerId
        ? gasMarketState.list
        : undefined,
    [chainServerId, enabled, gasMarketState]
  );

  const ready =
    enabled &&
    !loading &&
    !!chainServerId &&
    gasMarketState?.chainServerId === chainServerId;

  return {
    gasList,
    loading,
    ready,
  };
};
