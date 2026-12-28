const mockEthRpc = jest.fn();
const mockGetNonceByChain = jest.fn();
const mockGetNextNonce = jest.fn();

jest.mock('@/background/controller/provider/controller', () => ({
  __esModule: true,
  default: { ethRpc: (...args: any[]) => mockEthRpc(...args) },
}));

jest.mock('@/background/service', () => ({
  openapiService: {},
  transactionHistoryService: {
    getNonceByChain: (...args: any[]) => mockGetNonceByChain(...args),
    getNextNonce: (...args: any[]) => mockGetNextNonce(...args),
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
    mockGetNextNonce.mockReset();
  });

  test.each([['swap' as const], [null]])(
    'scope %s asks the local history for the nonce after the chain count',
    async (scope) => {
      mockGetNextNonce.mockReturnValue(10);

      expect(
        await getRecommendNonce({ from: '0xfrom', chainId: 1, scope })
      ).toBe('0xa');
      expect(mockGetNextNonce).toHaveBeenCalledWith('0xfrom', {
        chainId: 1,
        chainNonce: 5,
        scope,
      });
      expect(mockGetNonceByChain).not.toHaveBeenCalled();
    }
  );

  test.each([
    [8, '0x8'],
    [3, '0x5'],
    [null, '0x5'],
  ])(
    "'all' takes the higher of local %s and the chain",
    async (local, want) => {
      mockGetNonceByChain.mockReturnValue(local);

      expect(
        await getRecommendNonce({ from: '0xfrom', chainId: 1, scope: 'all' })
      ).toBe(want);
    }
  );
});
