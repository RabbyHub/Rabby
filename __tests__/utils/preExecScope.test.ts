import {
  NFT_TRADE_GA,
  REVOKE_GA,
  getNextNonceOfScope,
  isTxGroupInScope,
  resolveInternalPendingScope,
  resolvePreExecScope,
  resolveSignTxPendingScope,
} from '@/utils/preExecScope';

jest.mock('@/constant', () => ({
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
}));

const INTERNAL_ORIGIN = 'chrome-extension://rabby';
const DAPP_ORIGIN = 'https://dapp.example';

describe('resolvePreExecScope', () => {
  test.each([
    [{ category: 'Swap', source: 'swap' }, 'swap'],
    [{ source: 'approvalAndSwap|tokenApproval' }, 'swap'],
    [{ source: 'approvalAndSwap|swap' }, 'swap'],
    [{ category: 'Bridge', source: 'bridge' }, 'bridge'],
    [{ source: 'approvalAndBridge|tokenApproval' }, 'bridge'],
    [{ category: 'Send', source: 'sendToken' }, 'sendToken'],
    [{ category: 'Send', source: 'sendNFT' }, 'sendNFT'],
    [{ category: 'Perps', source: 'Perps' }, 'perps'],
    [{ category: 'Security', source: 'tokenApproval' }, 'revoke'],
    [{ category: 'Staking', source: 'Staking' }, 'staking'],
    [{ category: 'GasAccount', action: 'deposit' }, 'gasAccount'],
    [{ category: 'DappActions', action: 'withdraw' }, 'dappActions'],
    [{ category: 'Send', source: 'sendToken', preExecScope: 'swap' }, 'swap'],
    [{ preExecScope: 'smallSwap' }, 'smallSwap'],
    [NFT_TRADE_GA, 'nftTrade'],
    [REVOKE_GA, 'revoke'],
  ])('%j -> %s', (ga, scope) => {
    expect(resolvePreExecScope(ga)).toBe(scope);
  });

  test.each([
    [undefined],
    [null],
    [{}],
    [{ category: 'TxHistory', source: 'speedUp' }],
    [{ preExecScope: 'unknown' }],
  ])('%j has no scope', (ga) => {
    expect(resolvePreExecScope(ga as any)).toBeNull();
  });
});

describe('resolveSignTxPendingScope', () => {
  test('dapp requests replay nothing, even when they claim a feature', () => {
    expect(
      resolveSignTxPendingScope({
        origin: DAPP_ORIGIN,
        ga: { category: 'Swap', source: 'swap' },
      })
    ).toBeNull();
  });

  test('internal requests use their feature', () => {
    expect(
      resolveSignTxPendingScope({
        origin: INTERNAL_ORIGIN,
        ga: { source: 'approvalAndBridge|bridge' },
      })
    ).toBe('bridge');
    expect(resolveSignTxPendingScope({ origin: INTERNAL_ORIGIN })).toBeNull();
  });

  test('speed up / cancel replay every pending tx, under any origin', () => {
    expect(
      resolveSignTxPendingScope({ origin: DAPP_ORIGIN, isSpeedUp: true })
    ).toBe('all');
    expect(
      resolveSignTxPendingScope({ origin: INTERNAL_ORIGIN, isCancel: true })
    ).toBe('all');
  });
});

describe('resolveInternalPendingScope', () => {
  test('uses the feature, or every pending tx for speed up / cancel', () => {
    expect(resolveInternalPendingScope({ ga: { source: 'sendToken' } })).toBe(
      'sendToken'
    );
    expect(
      resolveInternalPendingScope({
        ga: { category: 'TxHistory', source: 'cancel' },
        isCancel: true,
      })
    ).toBe('all');
    expect(resolveInternalPendingScope({})).toBeNull();
  });
});

describe('isTxGroupInScope', () => {
  const group = (origin: string, ga?: Record<string, unknown>) => ({
    $ctx: ga ? { ga } : undefined,
    txs: [{ site: { origin } }] as any,
  });

  test('matches only internal txs of the same feature', () => {
    expect(
      isTxGroupInScope(group(INTERNAL_ORIGIN, { source: 'swap' }), 'swap')
    ).toBe(true);
    expect(
      isTxGroupInScope(group(INTERNAL_ORIGIN, { source: 'sendToken' }), 'swap')
    ).toBe(false);
    expect(
      isTxGroupInScope(group(DAPP_ORIGIN, { source: 'swap' }), 'swap')
    ).toBe(false);
  });

  test("'all' matches everything and null matches nothing", () => {
    expect(isTxGroupInScope(group(DAPP_ORIGIN), 'all')).toBe(true);
    expect(
      isTxGroupInScope(group(INTERNAL_ORIGIN, { source: 'swap' }), null)
    ).toBe(false);
  });
});

describe('getNextNonceOfScope', () => {
  const group = (
    nonce: number,
    {
      chainId = 1,
      origin = INTERNAL_ORIGIN,
      ga = { source: 'swap' } as Record<string, unknown> | undefined,
      isSubmitFailed = false,
      isWithdrawed = false,
    } = {}
  ) => ({
    chainId,
    nonce,
    isSubmitFailed,
    $ctx: ga ? { ga } : undefined,
    txs: [
      { site: { origin }, isWithdrawed, rawTx: { gasPrice: '0x1' } },
    ] as any,
  });

  test("follows only the feature's own txs, completed ones included", () => {
    expect(
      getNextNonceOfScope(
        [
          group(3),
          group(5, { ga: { source: 'sendToken' } }),
          group(6, { origin: DAPP_ORIGIN }),
          group(7, { chainId: 2 }),
          group(4, { ga: { source: 'approvalAndSwap|tokenApproval' } }),
        ],
        1,
        'swap'
      )
    ).toBe(5);
  });

  test('skips txs that never went out', () => {
    expect(
      getNextNonceOfScope(
        [
          group(2),
          group(3, { isSubmitFailed: true }),
          group(4, { isWithdrawed: true }),
        ],
        1,
        'swap'
      )
    ).toBe(3);
  });

  test('returns null when the feature has no tx on the chain', () => {
    expect(getNextNonceOfScope([group(2)], 1, 'bridge')).toBeNull();
  });
});
