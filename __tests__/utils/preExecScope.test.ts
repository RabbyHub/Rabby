import {
  NFT_TRADE_GA,
  REVOKE_GA,
  RECENT_PENDING_TX_MS,
  getNextLocalNonce,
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

const NOW = 1_000_000_000_000;
const OLD = NOW - RECENT_PENDING_TX_MS;
const RECENT = NOW - 8_000;

const localGroup = (
  nonce: number,
  {
    chainId = 1,
    origin = DAPP_ORIGIN,
    source = undefined as string | undefined,
    createdAt = RECENT,
    isPending = true,
    isSubmitFailed = false,
    isWithdrawed = false,
  } = {}
) => ({
  chainId,
  nonce,
  isPending,
  isSubmitFailed,
  $ctx: source ? { ga: { source } } : undefined,
  txs: [
    {
      site: { origin },
      createdAt,
      isWithdrawed,
      isSubmitFailed,
      rawTx: { gasPrice: '0x1' },
    },
  ] as any,
});

describe('getNextLocalNonce', () => {
  const next = (
    groups: ReturnType<typeof localGroup>[],
    { scope = null as any, chainNonce = 5 } = {}
  ) => getNextLocalNonce(groups, { chainId: 1, chainNonce, scope, now: NOW });

  test('a dapp tx sent right after another one queues behind it', () => {
    expect(next([localGroup(5)])).toBe(6);
    expect(next([localGroup(6), localGroup(5)])).toBe(7);
  });

  test('a tx that just completed counts while the RPC lags behind', () => {
    expect(next([localGroup(5, { isPending: false })])).toBe(6);
    expect(next([localGroup(5, { isPending: false, createdAt: OLD })])).toBe(6);
  });

  test('a recent pending tx counts across features and dapps', () => {
    const send = localGroup(5, {
      origin: INTERNAL_ORIGIN,
      source: 'sendToken',
    });
    expect(next([send], { scope: 'swap' })).toBe(6);
    expect(next([send])).toBe(6);
    expect(next([localGroup(5)], { scope: 'swap' })).toBe(6);
  });

  test('an old pending tx only holds up its own feature', () => {
    const swap = localGroup(5, {
      origin: INTERNAL_ORIGIN,
      source: 'swap',
      createdAt: OLD,
    });
    expect(next([swap], { scope: 'swap' })).toBe(6);
    expect(next([swap], { scope: 'sendToken' })).toBe(5);
    expect(next([swap])).toBe(5);
  });

  test('takes over the nonce of an old tx even with recent ones after it', () => {
    // Otherwise every new tx would keep the queue behind a dropped tx alive.
    expect(next([localGroup(5, { createdAt: OLD }), localGroup(6)])).toBe(5);
    expect(next([localGroup(5), localGroup(6, { createdAt: OLD })])).toBe(6);
  });

  test("counts the feature's own txs even behind an old tx of another one", () => {
    const groups = [
      localGroup(5, { createdAt: OLD }),
      localGroup(6, {
        origin: INTERNAL_ORIGIN,
        source: 'swap',
        createdAt: OLD,
      }),
      localGroup(7),
    ];
    expect(next(groups, { scope: 'swap' })).toBe(8);
    expect(next(groups)).toBe(5);
  });

  test('a pending tx stops counting for others after 10 minutes', () => {
    const at = (ms: number) => [localGroup(5, { createdAt: NOW - ms })];
    expect(next(at(10 * 60 * 1000 - 1))).toBe(6);
    expect(next(at(10 * 60 * 1000))).toBe(5);
  });

  test('a speed-up makes an old tx recent again, a failed one does not', () => {
    const group = localGroup(5, { createdAt: OLD });
    const retry = { ...group.txs[0], createdAt: RECENT };
    group.txs.push({ ...retry, isSubmitFailed: true });
    expect(next([group])).toBe(5);

    group.txs.push(retry);
    expect(next([group])).toBe(6);
  });

  test('ignores pending txs the chain has already passed', () => {
    expect(
      next([localGroup(3, { createdAt: OLD }), localGroup(5)], {
        chainNonce: 5,
      })
    ).toBe(6);
    expect(next([localGroup(3)], { chainNonce: 5 })).toBe(5);
  });

  test('fills a missing or withdrawn nonce instead of queueing behind it', () => {
    expect(next([localGroup(6)])).toBe(5);
    expect(next([localGroup(5, { isWithdrawed: true }), localGroup(6)])).toBe(
      5
    );
    expect(next([localGroup(5), localGroup(7)])).toBe(6);
  });

  test('ignores other chains and txs that never went out', () => {
    expect(
      next([
        localGroup(5, { chainId: 2 }),
        localGroup(5, { isSubmitFailed: true, isPending: false }),
        localGroup(6, { isWithdrawed: true }),
      ])
    ).toBe(5);
  });
});
