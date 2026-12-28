import eventBus from '@/eventBus';
import { initializeChainsStore, useChainsStore } from '@/ui/state/chains';
import { useSwapStore } from '@/ui/state/swap';
import { wallet } from '@/ui/wallet';
import type { Chain } from '@/types/chain';
import { CHAINS_ENUM } from '@/types/chain';
import type { TestnetChain } from '@/background/service/customTestnet';
import { BROADCAST_TO_UI_EVENTS } from '@/utils/broadcastToUI';
import { ChainLists, findChain, getChainList } from '@/utils/chain';

jest.mock('@/ui/wallet', () => ({
  onWalletReconnect: jest.fn(),
  wallet: {
    getStorageSnapshot: jest.fn(),
    setStorageItem: jest.fn(),
    getCustomTestnetLogos: jest.fn(),
    openapi: {},
  },
}));

const eth = findChain({ enum: CHAINS_ENUM.ETH }) as Chain;
const arc = { ...eth, id: 5042, enum: 'ARC', serverId: 'arc', hex: '0x13b2' };
const custom = {
  id: 777_777,
  enum: 'CUSTOM_777777',
  serverId: 'custom_777777',
  hex: '0xbde31',
  network: '777777',
  isTestnet: true,
} as TestnetChain;

const mockBackground = (chains: ChainLists | Error, selectedChain: string) => {
  jest.mocked(wallet.getStorageSnapshot).mockImplementation((async (
    key: string
  ) => {
    if (key === 'chains' && chains instanceof Error) throw chains;
    return {
      origin: 'background-1',
      revision: 1,
      state: key === 'chains' ? chains : { selectedChain },
    };
  }) as any);
};

const broadcast = (partials: Partial<ChainLists>, revision: number) =>
  eventBus.emit(BROADCAST_TO_UI_EVENTS.storeChanged, {
    bgStoreName: 'chains',
    changedKey: Object.keys(partials)[0],
    changedKeys: Object.keys(partials),
    partials,
    origin: 'background-1',
    revision,
  });

describe('chains store', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('keeps the bundled list and the swap chain when the background fails', async () => {
    mockBackground(new Error('port closed'), 'ARC');
    const bundled = getChainList('mainnet');

    await expect(initializeChainsStore()).rejects.toThrow('port closed');

    expect(useChainsStore.getState().mainnetList).toBe(bundled);
    expect(getChainList('mainnet')).toBe(bundled);
    expect(useSwapStore.getState().selectedChain).toBe('ARC');
  });

  test('loads the lists of the background for React and for findChain', async () => {
    const lists = { mainnetList: [eth, arc as Chain], testnetList: [custom] };
    mockBackground(lists, 'ARC');

    await initializeChainsStore();

    expect(useChainsStore.getState()).toEqual(lists);
    expect(findChain({ serverId: 'arc' })).toEqual(arc);
    expect(findChain({ enum: 'CUSTOM_777777' })).toEqual(custom);
    expect(useSwapStore.getState().selectedChain).toBe('ARC');
  });

  test('has updated findChain by the time a component hears of a change', () => {
    const seen: unknown[] = [];
    const unsubscribe = useChainsStore.subscribe(() =>
      seen.push(findChain({ serverId: 'arc' }), findChain({ id: custom.id }))
    );

    broadcast({ mainnetList: [eth] }, 2);
    broadcast({ testnetList: [] }, 3);
    unsubscribe();

    expect(seen).toEqual([undefined, custom, undefined, undefined]);
    expect(useChainsStore.getState()).toEqual({
      mainnetList: [eth],
      testnetList: [],
    });
    expect(wallet.setStorageItem).not.toHaveBeenCalled();
  });

  test('moves swap off a chain that is gone', async () => {
    useSwapStore.getState().setSelectedChain('ARC' as Chain['enum']);

    await initializeChainsStore();

    expect(useSwapStore.getState().selectedChain).toBe(CHAINS_ENUM.ETH);
  });
});
