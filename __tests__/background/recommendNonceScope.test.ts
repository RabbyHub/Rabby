const mockEthRpc = jest.fn();
const mockGetNonceByChain = jest.fn();

jest.mock('@/background/controller/provider/controller', () => ({
  __esModule: true,
  default: { ethRpc: (...args: any[]) => mockEthRpc(...args) },
}));

jest.mock('@/background/service', () => ({
  openapiService: {},
  transactionHistoryService: {
    getNonceByChain: (...args: any[]) => mockGetNonceByChain(...args),
  },
}));

jest.mock('@/utils/chain', () => ({
  findChain: () => ({ id: 1, serverId: 'eth' }),
}));

jest.mock('@/utils/tempo', () => ({
  isTempoChain: () => false,
}));

jest.mock('@/constant', () => ({
  INTERNAL_REQUEST_SESSION: { origin: 'chrome-extension://rabby' },
}));

import { getRecommendNonce } from '@/background/controller/walletUtils/sign';

describe('getRecommendNonce scope', () => {
  beforeEach(() => {
    mockEthRpc.mockReset().mockResolvedValue('0x5');
    mockGetNonceByChain.mockReset();
  });

  test('follows the local txs of the given scope above the chain count', async () => {
    mockGetNonceByChain.mockReturnValue(8);

    const nonce = await getRecommendNonce({
      from: '0xfrom',
      chainId: 1,
      scope: 'swap',
    });

    expect(nonce).toBe('0x8');
    expect(mockGetNonceByChain).toHaveBeenCalledWith('0xfrom', 1, 'swap');
  });

  test('keeps the chain count when the local txs are behind it', async () => {
    mockGetNonceByChain.mockReturnValue(3);

    expect(
      await getRecommendNonce({ from: '0xfrom', chainId: 1, scope: 'all' })
    ).toBe('0x5');
  });

  test('a scope without local txs reads the chain only', async () => {
    mockGetNonceByChain.mockReturnValue(null);

    expect(
      await getRecommendNonce({ from: '0xfrom', chainId: 1, scope: null })
    ).toBe('0x5');
    expect(mockGetNonceByChain).toHaveBeenCalledWith('0xfrom', 1, null);
  });
});
