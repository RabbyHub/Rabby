import bridgeService, { bridgeStoreSchema } from '@/background/service/bridge';
import { patchPersistStore } from '@/background/utils';
import { CHAINS_ENUM } from '@/types/chain';
import { openapiService } from 'background/service';

jest.mock('@/background/utils', () => ({
  createPersistStore: jest.fn(),
  patchPersistStore: jest.fn((store, partials) => {
    Object.assign(store, partials);
  }),
}));

jest.mock('background/service', () => ({
  openapiService: {
    postBridgeHistory: jest.fn(),
  },
}));

describe('bridge service persistence', () => {
  beforeEach(() => {
    bridgeService.store = bridgeStoreSchema.parse({});
    (patchPersistStore as jest.Mock).mockClear();
  });

  test('provides validated defaults for persisted bridge state', () => {
    expect(bridgeStoreSchema.parse({})).toEqual({
      selectedChain: null,
      selectedAggregators: [],
      txQuotes: {},
      unlimitedAllowance: false,
      sortIncludeGasFee: true,
      firstOpen: true,
    });
    expect(
      bridgeStoreSchema.safeParse({
        selectedChain: CHAINS_ENUM.ETH,
        selectedFromToken: { chain: 'eth' },
      }).success
    ).toBe(false);
    expect(
      bridgeStoreSchema.safeParse({
        txQuotes: { invalid: { aggregator_id: 'aggregator-1' } },
      }).success
    ).toBe(false);
  });

  test('routes bridge updates through atomic persisted patches', () => {
    bridgeService.setSelectedChain(CHAINS_ENUM.ETH);
    bridgeService.setBridgeAggregators(['aggregator-1']);

    expect(patchPersistStore).toHaveBeenNthCalledWith(1, bridgeService.store, {
      selectedChain: CHAINS_ENUM.ETH,
    });
    expect(patchPersistStore).toHaveBeenNthCalledWith(2, bridgeService.store, {
      selectedAggregators: ['aggregator-1'],
    });
  });

  test('posts the bridge history with the scenario tag, once', async () => {
    const postBridgeHistory = openapiService.postBridgeHistory as jest.Mock;
    postBridgeHistory.mockReset();
    postBridgeHistory.mockResolvedValue({ success: true });
    const tx = { from: '0xuser', to: '0xbridge', data: '0xabcdef' } as any;
    const info = {
      aggregator_id: 'lifi',
      bridge_id: 'stargate',
      from_chain_id: 'eth',
      from_token_id: 'eth',
      from_token_amount: '1',
      to_chain_id: 'arb',
      to_token_id: 'arb',
      to_token_amount: '0.99',
      tx,
      rabby_fee: 0.1,
      fee_rate: 0.0025,
      duration: 60,
      slippage: 0.005,
      tag: 'bridge' as const,
    };

    bridgeService.addTx(CHAINS_ENUM.ETH, tx.data, info);
    await bridgeService.postBridge(CHAINS_ENUM.ETH, '0xhash', tx);
    await bridgeService.postBridge(CHAINS_ENUM.ETH, '0xhash', tx);

    expect(postBridgeHistory).toHaveBeenCalledTimes(1);
    expect(postBridgeHistory).toHaveBeenCalledWith({
      ...info,
      tx,
      tx_id: '0xhash',
    });
  });
});
