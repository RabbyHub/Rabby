jest.mock('consts', () => ({
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
  CHAINS_ENUM: {},
  EVENTS: {},
  KEYRING_TYPE: {},
}));
jest.mock('background/utils', () => ({
  createPersistStore: jest.fn(),
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));
jest.mock('@/background/service/openapi', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@/background/service/permission', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@/background/service/customTestnet', () => ({
  customTestnetService: {},
}));
jest.mock('@/background/service', () => ({}));
jest.mock('@/utils/transaction', () => ({ makeTransactionId: jest.fn() }));
jest.mock('@/utils/chain', () => ({
  findChain: ({ id }: { id: number }) => ({
    id,
    serverId: id === 1 ? 'eth' : 'tempo',
  }),
}));

import transactionHistory from '@/background/service/transactionHistory';

describe('getNextNonce', () => {
  const next = (chainId: number) => {
    (transactionHistory as any).store = {
      transactions: {
        '0xabc': {
          [`${chainId}-0`]: {
            chainId,
            nonce: 0,
            isPending: false,
            txs: [
              {
                createdAt: 0,
                isCompleted: true,
                rawTx: { gasPrice: '0x1', nonceKey: '0x1' },
              },
            ],
          },
        },
      },
    };
    return transactionHistory.getNextNonce('0xABC', {
      chainId,
      chainNonce: 0,
      scope: null,
    });
  };

  test('skips keyed txs on Tempo, where they have their own sequence', () => {
    expect(next(4217)).toBe(0);
  });

  test('counts them on other chains, which ignore the nonce key', () => {
    expect(next(1)).toBe(1);
  });
});
