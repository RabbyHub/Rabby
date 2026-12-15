import {
  isPendingTxInScope,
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

describe('isPendingTxInScope', () => {
  const group = (origin: string, ga?: Record<string, unknown>) => ({
    $ctx: ga ? { ga } : undefined,
    txs: [{ site: { origin } }] as any,
  });

  test('matches only internal txs of the same feature', () => {
    expect(
      isPendingTxInScope(group(INTERNAL_ORIGIN, { source: 'swap' }), 'swap')
    ).toBe(true);
    expect(
      isPendingTxInScope(
        group(INTERNAL_ORIGIN, { source: 'sendToken' }),
        'swap'
      )
    ).toBe(false);
    expect(
      isPendingTxInScope(group(DAPP_ORIGIN, { source: 'swap' }), 'swap')
    ).toBe(false);
  });

  test("'all' matches everything and null matches nothing", () => {
    expect(isPendingTxInScope(group(DAPP_ORIGIN), 'all')).toBe(true);
    expect(
      isPendingTxInScope(group(INTERNAL_ORIGIN, { source: 'swap' }), null)
    ).toBe(false);
  });
});
