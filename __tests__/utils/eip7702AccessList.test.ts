// The package ships ESM-only and is not transformed by jest.
jest.mock('@rabby-wallet/rabby-swap', () => ({
  WrapTokenAddressMap: {
    ETH: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    BSC: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    OP: '0x4200000000000000000000000000000000000006',
    BASE: '0x4200000000000000000000000000000000000006',
  },
}));
jest.mock('consts', () => ({
  KEYRING_CLASS: {
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
    HARDWARE: { LEDGER: 'Ledger Hardware', ONEKEY: 'Onekey Hardware' },
    WALLETCONNECT: 'WalletConnect',
    GNOSIS: 'Gnosis',
    CoboArgus: 'CoboArgus',
  },
}));

import { KEYRING_CLASS } from 'consts';
import {
  ERC1967_IMPLEMENTATION_SLOT,
  UNWRAP_ACCESS_LIST_TIMEOUT_MS,
  isErc1967ProxyCode,
  isUnwrapNativeTokenTx,
  parseEip7702Delegate,
  resolveDelegatedReceiveAccessList,
  resolveUnwrapAccessList,
} from '@/utils/eip7702AccessList';

// Shape shared by all 49 failed unwraps of 11/30-12/06.
const USER = '0xC34CBE021f3B28cA8F949eE8c16cD5D29546f9d2';
const DELEGATE = '0x7702cb554e6bfb442cb743a7df23154544a7176c';
const IMPLEMENTATION = '0x000100abaad02f1cfc8bbe32bd5a564817339e72';
const WETH_BASE = '0x4200000000000000000000000000000000000006';
const WITHDRAW_DATA = `0x2e1a7d4d${'4e0d2f5c8a400'.padStart(64, '0')}`;

const delegationCode = (delegate: string) => `0xef0100${delegate.slice(2)}`;
const proxyCode = `0x6080${ERC1967_IMPLEMENTATION_SLOT.slice(2)}5460`;
const storageWord = (address: string) =>
  `0x${address.slice(2).padStart(64, '0')}`;
const ZERO_WORD = `0x${'0'.repeat(64)}`;

let chainSeq = 0;
// A fresh chain id per test keeps the memoized delegate code out of the way.
const nextChain = () => `chain-${chainSeq++}`;

const makeRpc = ({
  userCode = delegationCode(DELEGATE),
  delegateCode = proxyCode,
  slot = storageWord(IMPLEMENTATION),
}: {
  userCode?: string;
  delegateCode?: string;
  slot?: string;
} = {}) =>
  jest.fn(async ({ method, params }: { method: string; params: any[] }) => {
    if (method === 'eth_getCode') {
      return params[0].toLowerCase() === USER.toLowerCase()
        ? userCode
        : delegateCode;
    }
    if (method === 'eth_getStorageAt') {
      return slot;
    }
    throw new Error(`unexpected ${method}`);
  });

const account = (type: string = KEYRING_CLASS.PRIVATE_KEY) =>
  ({ type, address: USER, brandName: type } as any);

const unwrapTx = { from: USER, to: WETH_BASE, data: WITHDRAW_DATA };

describe('parseEip7702Delegate', () => {
  it('reads the delegate out of a delegation designator', () => {
    expect(parseEip7702Delegate(delegationCode(DELEGATE))).toBe(DELEGATE);
    expect(parseEip7702Delegate(delegationCode(DELEGATE).toUpperCase())).toBe(
      DELEGATE
    );
  });

  it.each([
    ['plain EOA', '0x'],
    ['contract code', '0x6080604052'],
    ['cleared delegation', delegationCode(`0x${'0'.repeat(40)}`)],
    ['designator with trailing bytes', `${delegationCode(DELEGATE)}00`],
    ['non-string', undefined],
  ])('returns null for %s', (_, code) => {
    expect(parseEip7702Delegate(code)).toBeNull();
  });
});

describe('isErc1967ProxyCode', () => {
  it('detects the implementation slot constant in the bytecode', () => {
    expect(isErc1967ProxyCode(proxyCode)).toBe(true);
    expect(isErc1967ProxyCode(proxyCode.toUpperCase())).toBe(true);
    expect(isErc1967ProxyCode('0x6080604052')).toBe(false);
    expect(isErc1967ProxyCode(undefined)).toBe(false);
  });
});

describe('resolveDelegatedReceiveAccessList', () => {
  it('warms the implementation slot of the account and the implementation', async () => {
    const ethRpc = makeRpc();
    const chainServerId = nextChain();

    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId,
        ethRpc,
      })
    ).resolves.toEqual([
      {
        address: USER.toLowerCase(),
        storageKeys: [ERC1967_IMPLEMENTATION_SLOT],
      },
      { address: IMPLEMENTATION, storageKeys: [] },
    ]);
    expect(ethRpc).toHaveBeenCalledWith(
      {
        method: 'eth_getStorageAt',
        params: [USER, ERC1967_IMPLEMENTATION_SLOT, 'latest'],
      },
      chainServerId,
      undefined
    );
  });

  it('skips a plain EOA after a single eth_getCode', async () => {
    const ethRpc = makeRpc({ userCode: '0x' });

    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId: nextChain(),
        ethRpc,
      })
    ).resolves.toBeUndefined();
    expect(ethRpc).toHaveBeenCalledTimes(1);
  });

  it('skips a non-proxy delegate even when a stale slot value remains', async () => {
    // Seen in the sample: users re-delegated away from the proxy while the
    // ERC-1967 slot in their storage stayed populated.
    const ethRpc = makeRpc({ delegateCode: '0x6080604052600436101561001057' });

    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId: nextChain(),
        ethRpc,
      })
    ).resolves.toBeUndefined();
  });

  it.each([
    ['empty', ZERO_WORD],
    ['not an address', `0x01${'0'.repeat(22)}${IMPLEMENTATION.slice(2)}`],
    ['malformed', '0x'],
  ])('skips a proxy delegate whose slot is %s', async (_, slot) => {
    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId: nextChain(),
        ethRpc: makeRpc({ slot }),
      })
    ).resolves.toBeUndefined();
  });

  it('fetches the delegate bytecode once per chain', async () => {
    const ethRpc = makeRpc();
    const chainServerId = nextChain();
    const delegateCodeCalls = () =>
      ethRpc.mock.calls.filter(
        ([data]) => data.method === 'eth_getCode' && data.params[0] === DELEGATE
      ).length;

    await resolveDelegatedReceiveAccessList({
      address: USER,
      chainServerId,
      ethRpc,
    });
    await resolveDelegatedReceiveAccessList({
      address: USER,
      chainServerId,
      ethRpc,
    });

    expect(delegateCodeCalls()).toBe(1);
  });

  it('retries the delegate bytecode after a failed fetch', async () => {
    const chainServerId = nextChain();
    const failing = jest.fn(
      async ({ method, params }: { method: string; params: any[] }) => {
        if (method === 'eth_getCode' && params[0] === DELEGATE) {
          throw new Error('rpc down');
        }
        return method === 'eth_getCode'
          ? delegationCode(DELEGATE)
          : storageWord(IMPLEMENTATION);
      }
    );

    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId,
        ethRpc: failing,
      })
    ).rejects.toThrow('rpc down');
    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId,
        ethRpc: makeRpc(),
      })
    ).resolves.toHaveLength(2);
  });

  it('re-checks a delegate whose bytecode came back empty', async () => {
    const chainServerId = nextChain();

    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId,
        ethRpc: makeRpc({ delegateCode: '0x' }),
      })
    ).resolves.toBeUndefined();
    await expect(
      resolveDelegatedReceiveAccessList({
        address: USER,
        chainServerId,
        ethRpc: makeRpc(),
      })
    ).resolves.toHaveLength(2);
  });
});

describe('isUnwrapNativeTokenTx', () => {
  it('matches withdraw(uint256) on the wrapped native token of the chain', () => {
    expect(isUnwrapNativeTokenTx(unwrapTx, 'BASE')).toBe(true);
    expect(
      isUnwrapNativeTokenTx(
        { ...unwrapTx, to: WETH_BASE.toUpperCase().replace('0X', '0x') },
        'OP'
      )
    ).toBe(true);
  });

  it.each([
    ['another chain', unwrapTx, 'ETH'],
    ['a chain without a wrapped token', unwrapTx, 'NOT_A_CHAIN'],
    ['another contract', { ...unwrapTx, to: IMPLEMENTATION }, 'BASE'],
    ['a deposit', { ...unwrapTx, data: '0xd0e30db0' }, 'BASE'],
    ['extra calldata', { ...unwrapTx, data: `${WITHDRAW_DATA}00` }, 'BASE'],
    ['a contract creation', { ...unwrapTx, to: undefined }, 'BASE'],
  ])('rejects %s', (_, tx, chainEnum) => {
    expect(isUnwrapNativeTokenTx(tx, chainEnum)).toBe(false);
  });
});

describe('resolveUnwrapAccessList', () => {
  it.each([KEYRING_CLASS.PRIVATE_KEY, KEYRING_CLASS.MNEMONIC])(
    'resolves the list for a delegated %s account',
    async (type) => {
      await expect(
        resolveUnwrapAccessList({
          tx: unwrapTx,
          chainEnum: 'BASE',
          chainServerId: nextChain(),
          account: account(type),
          ethRpc: makeRpc(),
        })
      ).resolves.toEqual([
        {
          address: USER.toLowerCase(),
          storageKeys: [ERC1967_IMPLEMENTATION_SLOT],
        },
        { address: IMPLEMENTATION, storageKeys: [] },
      ]);
    }
  );

  it.each([
    KEYRING_CLASS.HARDWARE.LEDGER,
    KEYRING_CLASS.HARDWARE.ONEKEY,
    KEYRING_CLASS.WALLETCONNECT,
    KEYRING_CLASS.GNOSIS,
    KEYRING_CLASS.CoboArgus,
  ])('does not touch the chain for a %s account', async (type) => {
    const ethRpc = makeRpc();

    await expect(
      resolveUnwrapAccessList({
        tx: unwrapTx,
        chainEnum: 'BASE',
        chainServerId: nextChain(),
        account: account(type),
        ethRpc,
      })
    ).resolves.toBeUndefined();
    expect(ethRpc).not.toHaveBeenCalled();
  });

  it('does not touch the chain without an account', async () => {
    const ethRpc = makeRpc();

    await expect(
      resolveUnwrapAccessList({
        tx: unwrapTx,
        chainEnum: 'BASE',
        chainServerId: nextChain(),
        ethRpc,
      })
    ).resolves.toBeUndefined();
    expect(ethRpc).not.toHaveBeenCalled();
  });

  it('does not touch the chain for a tx that is not an unwrap', async () => {
    const ethRpc = makeRpc();

    await expect(
      resolveUnwrapAccessList({
        tx: { ...unwrapTx, data: '0xd0e30db0' },
        chainEnum: 'BASE',
        chainServerId: nextChain(),
        account: account(),
        ethRpc,
      })
    ).resolves.toBeUndefined();
    expect(ethRpc).not.toHaveBeenCalled();
  });

  it('falls back to no list when the RPC fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      resolveUnwrapAccessList({
        tx: unwrapTx,
        chainEnum: 'BASE',
        chainServerId: nextChain(),
        account: account(),
        ethRpc: jest.fn().mockRejectedValue(new Error('rpc down')),
      })
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });

  it('falls back to no list when only the storage read fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const ethRpc = jest.fn(
      async ({ method, params }: { method: string; params: any[] }) => {
        if (method === 'eth_getStorageAt') {
          throw new Error('rpc down');
        }
        return params[0] === USER ? delegationCode(DELEGATE) : proxyCode;
      }
    );

    await expect(
      resolveUnwrapAccessList({
        tx: unwrapTx,
        chainEnum: 'BASE',
        chainServerId: nextChain(),
        account: account(),
        ethRpc,
      })
    ).resolves.toBeUndefined();

    warn.mockRestore();
  });

  it('falls back to no list when the RPC hangs', async () => {
    jest.useFakeTimers();
    try {
      const pending = resolveUnwrapAccessList({
        tx: unwrapTx,
        chainEnum: 'BASE',
        chainServerId: nextChain(),
        account: account(),
        ethRpc: jest.fn(
          () => new Promise<never>(() => {})
        ),
      });

      jest.advanceTimersByTime(UNWRAP_ACCESS_LIST_TIMEOUT_MS);

      await expect(pending).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});
