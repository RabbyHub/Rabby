import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import type { GasLevel } from '@rabby-wallet/rabby-api/dist/types';
import { useChainGasMarket } from '@/ui/hooks/useChainGasMarket';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makeGasLevels = (price: number): GasLevel[] => [
  {
    level: 'normal',
    price,
    front_tx_count: 0,
    estimated_seconds: 12,
    base_fee: 0,
    priority_price: null,
  },
];

describe('useChainGasMarket', () => {
  let root: Root;

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  const setup = (
    loadGasMarket: (chainServerId: string) => Promise<GasLevel[]>
  ) => {
    let latest: ReturnType<typeof useChainGasMarket> | undefined;

    const Probe = ({
      chainServerId,
      enabled = true,
    }: {
      chainServerId?: string;
      enabled?: boolean;
    }) => {
      latest = useChainGasMarket({
        chainServerId,
        enabled,
        loadGasMarket,
      });
      return null;
    };

    const renderProbe = (chainServerId?: string, enabled = true) => {
      act(() => {
        root.render(React.createElement(Probe, { chainServerId, enabled }));
      });
    };

    const getLatest = () => latest!;

    return { renderProbe, getLatest };
  };

  it('drops the previous chain gasList while the next chain request is pending', async () => {
    const ethLevels = makeGasLevels(20e9);
    const bscLevels = makeGasLevels(3e9);
    const ethDeferred = createDeferred<GasLevel[]>();
    const bscDeferred = createDeferred<GasLevel[]>();

    const loadGasMarket = jest.fn((chainId: string) => {
      if (chainId === 'eth') return ethDeferred.promise;
      if (chainId === 'bsc') return bscDeferred.promise;
      return Promise.resolve([]);
    });

    const { renderProbe, getLatest } = setup(loadGasMarket);

    renderProbe('eth');
    expect(getLatest().gasList).toBeUndefined();
    expect(getLatest().ready).toBe(false);

    await act(async () => {
      ethDeferred.resolve(ethLevels);
      await ethDeferred.promise;
    });

    expect(getLatest().gasList).toEqual(ethLevels);
    expect(getLatest().ready).toBe(true);

    // 切到 BSC 后，新链返回前立即隐藏旧链 ETH 的 gasList
    renderProbe('bsc');
    expect(getLatest().gasList).toBeUndefined();
    expect(getLatest().ready).toBe(false);
    expect(getLatest().loading).toBe(true);

    await act(async () => {
      bscDeferred.resolve(bscLevels);
      await bscDeferred.promise;
    });

    expect(getLatest().gasList).toEqual(bscLevels);
    expect(getLatest().ready).toBe(true);
    expect(getLatest().loading).toBe(false);
  });

  it('ignores out-of-order resolution from an abandoned chain', async () => {
    const ethLevels = makeGasLevels(20e9);
    const bscLevels = makeGasLevels(3e9);
    const arbLevels = makeGasLevels(1e8);
    const bscDeferred = createDeferred<GasLevel[]>();
    const arbDeferred = createDeferred<GasLevel[]>();

    const loadGasMarket = jest.fn((chainId: string) => {
      if (chainId === 'eth') return Promise.resolve(ethLevels);
      if (chainId === 'bsc') return bscDeferred.promise;
      if (chainId === 'arb') return arbDeferred.promise;
      return Promise.resolve([]);
    });

    const { renderProbe, getLatest } = setup(loadGasMarket);

    await act(async () => {
      renderProbe('eth');
    });
    expect(getLatest().gasList).toEqual(ethLevels);

    renderProbe('bsc');
    renderProbe('arb');

    // 已切到 ARB 时，晚返回的 BSC 结果不能覆盖当前状态
    await act(async () => {
      bscDeferred.resolve(bscLevels);
      await bscDeferred.promise;
    });

    expect(getLatest().gasList).toBeUndefined();
    expect(getLatest().ready).toBe(false);

    await act(async () => {
      arbDeferred.resolve(arbLevels);
      await arbDeferred.promise;
    });

    expect(getLatest().gasList).toEqual(arbLevels);
    expect(getLatest().ready).toBe(true);
  });

  it('keeps gasList undefined and ready false if the new chain request fails', async () => {
    const ethLevels = makeGasLevels(20e9);
    const bscDeferred = createDeferred<GasLevel[]>();

    const loadGasMarket = jest.fn((chainId: string) => {
      if (chainId === 'eth') return Promise.resolve(ethLevels);
      if (chainId === 'bsc') return bscDeferred.promise;
      return Promise.resolve([]);
    });

    const { renderProbe, getLatest } = setup(loadGasMarket);

    await act(async () => {
      renderProbe('eth');
    });
    expect(getLatest().gasList).toEqual(ethLevels);
    expect(getLatest().ready).toBe(true);

    renderProbe('bsc');
    expect(getLatest().gasList).toBeUndefined();
    expect(getLatest().ready).toBe(false);

    await act(async () => {
      bscDeferred.reject(new Error('network error'));
      await bscDeferred.promise.catch(() => undefined);
    });

    expect(getLatest().gasList).toBeUndefined();
    expect(getLatest().ready).toBe(false);
    expect(getLatest().loading).toBe(false);
  });

  it('does not fetch and stays unready when disabled', async () => {
    const loadGasMarket = jest.fn(async () => makeGasLevels(10e9));
    const { renderProbe, getLatest } = setup(loadGasMarket);

    await act(async () => {
      renderProbe('eth', false);
    });

    expect(loadGasMarket).not.toHaveBeenCalled();
    expect(getLatest().gasList).toBeUndefined();
    expect(getLatest().ready).toBe(false);
  });
});
