import {
  findOriginTx,
  isInitialTx,
  replaceGroupOwner,
  restoreGroupOwner,
} from '@/utils/tx';
import { getNextLocalNonce, isTxGroupInScope } from '@/utils/preExecScope';

jest.mock('@/constant', () => ({
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
}));

const INTERNAL_ORIGIN = 'chrome-extension://rabby';
const DAPP_ORIGIN = 'https://dapp.example';
const USER = '0xuser';

const SEND_CTX = { ga: { category: 'Send', source: 'sendToken' } };
const SWAP_CTX = { ga: { category: 'Swap', source: 'swap' } };
const SEND_EXPLAIN = { type: 'send' } as any;
const SWAP_EXPLAIN = { type: 'swap' } as any;

let clock = 0;
const tx = ({
  to = '0xrecipient',
  data = '0x',
  value = '0x1',
  gasPrice = '0x1',
  origin = INTERNAL_ORIGIN,
  hash = `0xhash${clock}`,
  explain,
}: {
  to?: string;
  data?: string;
  value?: string;
  gasPrice?: string;
  origin?: string;
  hash?: string;
  explain?: any;
} = {}) => ({
  rawTx: { from: USER, to, data, value, gasPrice, nonce: '0x5', chainId: 1 },
  createdAt: ++clock,
  isCompleted: false,
  failed: false,
  hash,
  site: { origin } as any,
  explain,
});

const sendGroup = () => {
  const send = tx({ explain: SEND_EXPLAIN });
  return {
    send,
    group: {
      chainId: 1,
      nonce: 5,
      isPending: true,
      isFailed: false,
      createdAt: send.createdAt,
      txs: [send],
      $ctx: SEND_CTX,
      explain: SEND_EXPLAIN,
    } as any,
  };
};

// addTx stores each tx's own explain on it.
const swapTx = (gasPrice = '0x2') =>
  tx({
    to: '0xrouter',
    data: '0xswap',
    value: '0x0',
    gasPrice,
    explain: SWAP_EXPLAIN,
  });

// A Send is pending at nonce 5, then a Swap with a higher gas price takes the
// same nonce (it does not queue behind an old tx of another feature).
const replaceSendWithSwap = () => {
  const { send, group } = sendGroup();
  const swap = swapTx();
  replaceGroupOwner(group, swap, { $ctx: SWAP_CTX, explain: SWAP_EXPLAIN });
  group.txs.push(swap);
  return { send, swap, group };
};

describe('replaceGroupOwner', () => {
  test('the group shows the new tx and counts for its feature', () => {
    const { swap, group } = replaceSendWithSwap();

    expect(group.$ctx).toBe(SWAP_CTX);
    expect(group.explain).toBe(SWAP_EXPLAIN);
    expect(findOriginTx(group.txs)).toBe(swap);
    expect(isTxGroupInScope(group, 'swap')).toBe(true);
    expect(isTxGroupInScope(group, 'sendToken')).toBe(false);
  });

  test('the next Swap gets the nonce after it instead of the same one', () => {
    const { group } = replaceSendWithSwap();

    // Late enough for both txs to be old: only the feature decides.
    const params = { chainId: 1, chainNonce: 5, now: Date.now() };
    expect(getNextLocalNonce([group], { ...params, scope: 'swap' })).toBe(6);
    // The Send no longer holds up the Send feature.
    expect(getNextLocalNonce([group], { ...params, scope: 'sendToken' })).toBe(
      5
    );
  });

  test('both user-started txs are labelled as such, speed-ups are not', () => {
    const { send, swap, group } = replaceSendWithSwap();
    const speedUp = { ...swapTx('0x3'), createdAt: ++clock };
    group.txs.push(speedUp);

    expect(isInitialTx(send, group.txs)).toBe(true);
    expect(isInitialTx(swap, group.txs)).toBe(true);
    expect(isInitialTx(speedUp, group.txs)).toBe(false);
    // A speed-up still resends the Swap, not the Send.
    expect(findOriginTx(group.txs)).toBe(swap);
  });

  test('a dapp tx that takes the nonce does not count for any feature', () => {
    const { group } = sendGroup();
    const dappTx = tx({ to: '0xdapp', origin: DAPP_ORIGIN, gasPrice: '0x2' });
    replaceGroupOwner(group, dappTx, {
      // A dapp's $ctx comes from the dapp itself.
      $ctx: SWAP_CTX,
      explain: undefined,
    });
    group.txs.push(dappTx);

    expect(isTxGroupInScope(group, 'swap')).toBe(false);
    expect(isTxGroupInScope(group, 'sendToken')).toBe(false);
  });

  test('a tx that never went out leaves the group to the pending tx', () => {
    const { send, group } = sendGroup();
    const failedSwap = {
      ...swapTx(),
      isSubmitFailed: true,
      isReplacement: true,
    };
    group.txs.push(failedSwap);

    expect(findOriginTx(group.txs)).toBe(send);
    expect(isInitialTx(failedSwap, group.txs)).toBe(true);
    expect(isTxGroupInScope(group, 'sendToken')).toBe(true);
  });
});

describe('restoreGroupOwner', () => {
  test('hands the group back when the replaced tx lands instead', () => {
    const { send, group } = replaceSendWithSwap();
    send.isCompleted = true;
    restoreGroupOwner(group);

    expect(findOriginTx(group.txs)).toBe(send);
    expect(group.$ctx).toBe(SEND_CTX);
    expect(group.explain).toBe(SEND_EXPLAIN);
  });

  test('a landed speed-up of the replaced tx also hands it back', () => {
    const { send, group } = replaceSendWithSwap();
    const sendSpeedUp = {
      ...tx({ gasPrice: '0x9' }),
      isCompleted: true,
    };
    group.txs.push(sendSpeedUp);
    restoreGroupOwner(group);

    expect(findOriginTx(group.txs)).toBe(send);
    expect(group.$ctx).toBe(SEND_CTX);
  });

  test('keeps the new tx when it lands', () => {
    const { swap, group } = replaceSendWithSwap();
    swap.isCompleted = true;
    restoreGroupOwner(group);

    expect(group.$ctx).toBe(SWAP_CTX);
    expect(group.explain).toBe(SWAP_EXPLAIN);
  });

  test('the previous owner keeps an empty $ctx through storage', () => {
    const { group } = sendGroup();
    group.$ctx = undefined;
    const swap = swapTx();
    replaceGroupOwner(group, swap, { $ctx: SWAP_CTX, explain: SWAP_EXPLAIN });
    group.txs.push(swap);
    const stored = JSON.parse(JSON.stringify(group));
    stored.txs[0].isCompleted = true;
    restoreGroupOwner(stored);

    expect(stored.$ctx).toBeNull();
  });

  test('leaves a group that was never replaced untouched', () => {
    const { send, group } = sendGroup();
    send.isCompleted = true;
    restoreGroupOwner(group);

    expect(group.$ctx).toBe(SEND_CTX);
    expect(group.explain).toBe(SEND_EXPLAIN);
  });
});
