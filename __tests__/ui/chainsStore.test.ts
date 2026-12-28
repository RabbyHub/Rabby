import type { TestnetChain } from '@/background/service/customTestnet';
import { getDefaultChainsState, useChainsStore } from '@/ui/state/chains';
import { useSwapStore } from '@/ui/state/swap';
import { wallet } from '@/ui/wallet';
import { getMainnetListFromLocal, updateChainStore } from '@/utils/chain';
import type { Chain } from '@/types/chain';
import { CHAINS_ENUM } from '@/types/chain';

jest.mock('@/utils/chain', () => ({
  getChainList: jest.fn((network: 'mainnet' | 'testnet') =>
    network === 'mainnet'
      ? [{ enum: 'ETH', serverId: 'eth', name: 'Ethereum' }]
      : []
  ),
  getMainnetListFromLocal: jest.fn(),
  updateChainStore: jest.fn(),
}));

jest.mock('@/ui/state/swap', () => ({
  useSwapStore: {
    getState: jest.fn(),
  },
}));

jest.mock('@/ui/wallet', () => ({
  wallet: {
    getCustomTestnetList: jest.fn(),
    getCustomTestnetLogos: jest.fn(),
  },
}));

const cachedMainnetChain = {
  enum: CHAINS_ENUM.BSC,
  serverId: 'bsc',
  name: 'BNB Chain',
} as Chain;
const testnetChain = ({
  enum: 'CUSTOM_1',
  serverId: 'custom-1',
  name: 'Custom Testnet',
  isTestnet: true,
} as unknown) as TestnetChain;

describe('chains store', () => {
  const checkSwapStore = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    useChainsStore.setState(getDefaultChainsState());
    (useSwapStore.getState as jest.Mock).mockReturnValue({
      checkStore: checkSwapStore,
    });
  });

  test('keeps runtime chain lists in a non-persisted store', () => {
    expect(useChainsStore.getState()).toMatchObject({
      mainnetList: [expect.objectContaining({ enum: CHAINS_ENUM.ETH })],
      testnetList: [],
    });
    expect('persist' in useChainsStore).toBe(false);
  });

  test('loads cached mainnets and background custom testnets', async () => {
    (wallet.getCustomTestnetLogos as jest.Mock).mockResolvedValue(undefined);
    (wallet.getCustomTestnetList as jest.Mock).mockResolvedValue([
      testnetChain,
    ]);
    (getMainnetListFromLocal as jest.Mock).mockResolvedValue([
      cachedMainnetChain,
    ]);

    await useChainsStore.getState().init();

    expect(updateChainStore).toHaveBeenCalledWith({
      testnetList: [testnetChain],
    });
    expect(updateChainStore).toHaveBeenCalledWith({
      mainnetList: [cachedMainnetChain],
    });
    expect(useChainsStore.getState()).toMatchObject({
      mainnetList: [cachedMainnetChain],
      testnetList: [testnetChain],
    });
    expect(checkSwapStore).toHaveBeenCalledTimes(1);
  });
});
