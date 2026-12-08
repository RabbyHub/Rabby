import { WrapTokenAddressMap } from '@rabby-wallet/rabby-swap';
import { KEYRING_CLASS } from 'consts';
import type { Account } from 'background/service/preference';
import { isAddress } from './accessList';
import type { AccessListItem } from './accessList';

type EthRpc = (
  data: { method: string; params: any[] },
  chainServerId: string,
  account?: Account
) => Promise<unknown>;

const EIP7702_DELEGATION_PREFIX = '0xef0100';
// 0xef0100 + 20-byte delegate address
const EIP7702_DELEGATION_CODE_LENGTH = 48;

/** bytes32(uint256(keccak256('eip1967.proxy.implementation')) - 1) */
export const ERC1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

const WITHDRAW_SELECTOR = '0x2e1a7d4d';
// selector + one uint256
const WITHDRAW_CALLDATA_LENGTH = 74;

/**
 * Only keyrings that sign locally. Hardware and remote signers are not
 * verified to sign a transaction that carries an access list.
 */
const ACCESS_LIST_KEYRING_TYPES: string[] = [
  KEYRING_CLASS.PRIVATE_KEY,
  KEYRING_CLASS.MNEMONIC,
];

export const parseEip7702Delegate = (code: unknown): string | null => {
  if (typeof code !== 'string') {
    return null;
  }
  const normalized = code.toLowerCase();
  if (
    normalized.length !== EIP7702_DELEGATION_CODE_LENGTH ||
    !normalized.startsWith(EIP7702_DELEGATION_PREFIX)
  ) {
    return null;
  }
  const delegate = `0x${normalized.slice(EIP7702_DELEGATION_PREFIX.length)}`;
  return isAddress(delegate) && !/^0x0{40}$/.test(delegate) ? delegate : null;
};

/**
 * A delegate that reads its implementation from the ERC-1967 slot embeds the
 * slot as a constant. Under EIP-7702 that slot lives in the delegating
 * account's storage, not the delegate's.
 */
export const isErc1967ProxyCode = (code: unknown): boolean =>
  typeof code === 'string' &&
  code.toLowerCase().includes(ERC1967_IMPLEMENTATION_SLOT.slice(2));

const storageWordToAddress = (word: unknown): string | null => {
  if (typeof word !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(word)) {
    return null;
  }
  const padded = word.slice(2).toLowerCase().padStart(64, '0');
  if (!/^0{24}/.test(padded)) {
    return null;
  }
  const address = `0x${padded.slice(24)}`;
  return /^0x0{40}$/.test(address) ? null : address;
};

const proxyCodeCache = new Map<string, Promise<boolean>>();

/** The unwrap waits for these reads before signing, so a stuck RPC must not hold it. */
export const UNWRAP_ACCESS_LIST_TIMEOUT_MS = 3000;

const isErc1967ProxyDelegate = (
  delegate: string,
  chainServerId: string,
  ethRpc: EthRpc,
  account?: Account
) => {
  const cacheKey = `${chainServerId}:${delegate}`;
  const cached = proxyCodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const task = ethRpc(
    { method: 'eth_getCode', params: [delegate, 'latest'] },
    chainServerId,
    account
  ).then(isErc1967ProxyCode);
  proxyCodeCache.set(cacheKey, task);
  // Only a positive result is kept: a lagging RPC may return empty code.
  task.then(
    (isProxy) => {
      if (!isProxy) {
        proxyCodeCache.delete(cacheKey);
      }
    },
    () => proxyCodeCache.delete(cacheKey)
  );
  return task;
};

/**
 * Access list that keeps the receive hook of an EIP-7702 account delegated to
 * an ERC-1967 proxy inside the 2300 gas stipend of `transfer`/`send`.
 *
 * Cold, the hook pays 2100 for the implementation-slot SLOAD and 2600 for the
 * DELEGATECALL to the implementation, which cannot fit. Warmed through the
 * access list both cost 100.
 */
export const resolveDelegatedReceiveAccessList = async ({
  address,
  chainServerId,
  ethRpc,
  account,
}: {
  address: string;
  chainServerId: string;
  ethRpc: EthRpc;
  account?: Account;
}): Promise<AccessListItem[] | undefined> => {
  if (!isAddress(address)) {
    return undefined;
  }
  const delegate = parseEip7702Delegate(
    await ethRpc(
      { method: 'eth_getCode', params: [address, 'latest'] },
      chainServerId,
      account
    )
  );
  if (!delegate) {
    return undefined;
  }
  const [isProxy, implementationWord] = await Promise.all([
    isErc1967ProxyDelegate(delegate, chainServerId, ethRpc, account),
    ethRpc(
      {
        method: 'eth_getStorageAt',
        params: [address, ERC1967_IMPLEMENTATION_SLOT, 'latest'],
      },
      chainServerId,
      account
    ),
  ]);
  const implementation = storageWordToAddress(implementationWord);
  if (!isProxy || !implementation) {
    return undefined;
  }
  return [
    {
      address: address.toLowerCase(),
      storageKeys: [ERC1967_IMPLEMENTATION_SLOT],
    },
    { address: implementation, storageKeys: [] },
  ];
};

/** `withdraw(uint256)` on the chain's wrapped native token. */
export const isUnwrapNativeTokenTx = (
  tx: { to?: string; data?: string },
  chainEnum: string
): boolean => {
  const wrapToken: string | undefined = WrapTokenAddressMap[chainEnum];
  if (!wrapToken || !tx.to || tx.to.toLowerCase() !== wrapToken.toLowerCase()) {
    return false;
  }
  const data = (tx.data || '').toLowerCase();
  return (
    data.startsWith(WITHDRAW_SELECTOR) &&
    data.length === WITHDRAW_CALLDATA_LENGTH
  );
};

/**
 * Unwrapping pays the native token out with `transfer`, so a delegated
 * account's receive hook only gets the 2300 gas stipend. Resolves the access
 * list that makes the hook fit, or undefined when the tx needs none.
 *
 * Never throws: without the list the unwrap behaves as it did before.
 */
export const resolveUnwrapAccessList = async ({
  tx,
  chainEnum,
  chainServerId,
  account,
  ethRpc,
}: {
  tx: { from: string; to?: string; data?: string };
  chainEnum: string;
  chainServerId: string;
  account?: Account;
  ethRpc: EthRpc;
}): Promise<AccessListItem[] | undefined> => {
  if (
    !account?.type ||
    !ACCESS_LIST_KEYRING_TYPES.includes(account.type) ||
    !isUnwrapNativeTokenTx(tx, chainEnum)
  ) {
    return undefined;
  }
  let cancelTimeout = () => {};
  try {
    return await Promise.race([
      resolveDelegatedReceiveAccessList({
        address: tx.from,
        chainServerId,
        ethRpc,
        account,
      }),
      new Promise<undefined>((resolve) => {
        const timer = setTimeout(resolve, UNWRAP_ACCESS_LIST_TIMEOUT_MS);
        cancelTimeout = () => clearTimeout(timer);
      }),
    ]);
  } catch (error) {
    console.warn(
      '[eip7702AccessList] resolve unwrap access list failed',
      error
    );
    return undefined;
  } finally {
    cancelTimeout();
  }
};
