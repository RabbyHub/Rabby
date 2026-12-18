let mockTranslationReady = false;

const mockT = jest.fn((key: string) =>
  mockTranslationReady ? `translated:${key}` : key
);

jest.mock('@/background/service/i18n', () => ({
  __esModule: true,
  default: {
    t: (key: string) => mockT(key),
  },
}));

const mockGetRecommendNonce = jest.fn();

jest.mock('@/background/controller/walletUtils/sign', () => ({
  getRecommendNonce: (...args: any[]) => mockGetRecommendNonce(...args),
}));

import { bgRetryTxMethods } from '@/background/utils/errorTxRetry';

describe('setRetryTxRecommendNonce', () => {
  test('recommends with the failed tx scope, past the failed nonce', async () => {
    mockGetRecommendNonce.mockResolvedValueOnce('0x3');

    const nonce = await bgRetryTxMethods.setRetryTxRecommendNonce({
      from: '0xfrom',
      chainId: 1,
      nonce: '0x3',
      scope: 'swap',
    });

    expect(mockGetRecommendNonce).toHaveBeenCalledWith({
      from: '0xfrom',
      chainId: 1,
      scope: 'swap',
    });
    expect(nonce).toBe('0x4');
  });
});

describe('error tx retry i18n', () => {
  beforeEach(() => {
    mockTranslationReady = false;
    mockT.mockClear();
  });

  test('translates retry hints when matching the error instead of at module load', () => {
    mockTranslationReady = true;

    const [message, retryType] = bgRetryTxMethods.getTxFailedResult(
      'transaction underpriced'
    );

    expect(message).toBe('translated:page.signTx.errorRetry.gasPriceTooLow');
    expect(retryType).toBe('gasPrice');
  });
});
