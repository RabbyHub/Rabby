import BigNumber from 'bignumber.js';
import { decodeFunctionResult, encodeFunctionData } from 'viem';
import type { Abi, Address, Hex } from 'viem';

import {
  resolveUniv2PoolEntryWithClient,
  resolveUniv3PoolEntryWithClient,
} from '@rabby-wallet/staking-sdk';
import type {
  StakingApprovalRequest,
  StakingTxBuildResult,
  Univ2PoolKey,
  Univ2ReadContractClient,
  Univ3PoolKey,
  Univ3ReadContractClient,
} from '@rabby-wallet/staking-sdk';
import type { Tx } from '@rabby-wallet/rabby-api/dist/types';

import { ETH_USDT_CONTRACT } from '@/constant';
import type { Account } from '@/background/service/preference';
import { isSameAddress } from '@/ui/utils';
import type { WalletControllerType } from '@/ui/utils/WalletContext';

import type { StakingPool } from '../types';
import { normalizeStakingPoolToPoolKey } from './poolKey';

type StakingWalletForTx = Pick<
  WalletControllerType,
  'approveToken' | 'getERC20Allowance' | 'requestETHRpc'
>;

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export const createStakingReadContractClient = ({
  wallet,
  chainServerId,
  account,
}: {
  wallet: Pick<WalletControllerType, 'requestETHRpc'>;
  chainServerId: string;
  account?: Account;
}): Univ2ReadContractClient & Univ3ReadContractClient => ({
  readContract: (args) =>
    readStakingContract({
      wallet,
      chainServerId,
      account,
      ...args,
    }),
});

export const readStakingContract = async ({
  wallet,
  chainServerId,
  account,
  from,
  address,
  abi,
  functionName,
  args,
}: {
  wallet: Pick<WalletControllerType, 'requestETHRpc'>;
  chainServerId: string;
  account?: Account;
  from?: Address;
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}) => {
  const data = encodeFunctionData({
    abi,
    functionName,
    args,
  });
  const result = await wallet.requestETHRpc<string>(
    {
      method: 'eth_call',
      params: [
        {
          ...(from ? { from } : {}),
          to: address,
          data,
        },
        'latest',
      ],
    },
    chainServerId,
    account
  );

  return decodeFunctionResult({
    abi,
    functionName,
    data: result as Hex,
  });
};

type StakingEntryArgs = {
  wallet: Pick<WalletControllerType, 'requestETHRpc'>;
  pool: StakingPool;
  account?: Account;
};

// A pool's contracts never change on-chain, so each wallet resolves them
// once. A failed resolve is dropped and the next call retries.
const entryCache = new WeakMap<object, Map<string, Promise<unknown>>>();

const resolveEntry = <T>(
  { wallet, pool, account }: StakingEntryArgs,
  resolve: (
    key: ReturnType<typeof normalizeStakingPoolToPoolKey>,
    client: Univ2ReadContractClient & Univ3ReadContractClient
  ) => Promise<T>
) => {
  const key = normalizeStakingPoolToPoolKey(pool);
  const id = JSON.stringify(key);
  const entries = entryCache.get(wallet) || new Map();
  entryCache.set(wallet, entries);
  if (!entries.has(id)) {
    const entry = resolve(
      key,
      createStakingReadContractClient({
        wallet,
        chainServerId: pool.chain_id,
        account,
      })
    );
    entries.set(id, entry);
    entry.catch(() => entries.delete(id));
  }
  return entries.get(id) as Promise<T>;
};

/** The pool's verified V2 contracts, read on-chain against the SDK allowlist. */
export const resolveStakingUniv2Entry = (args: StakingEntryArgs) =>
  resolveEntry(args, (key, client) =>
    resolveUniv2PoolEntryWithClient({ key: key as Univ2PoolKey, client })
  );

/** The pool's verified V3 contracts, read on-chain against the SDK allowlist. */
export const resolveStakingUniv3Entry = (args: StakingEntryArgs) =>
  resolveEntry(args, (key, client) =>
    resolveUniv3PoolEntryWithClient({ key: key as Univ3PoolKey, client })
  );

/**
 * The txs to sign for one staking action: the approvals it still needs, in
 * the SDK's order, then the action itself. USDT on Ethereum must be reset to
 * zero before a nonzero allowance can change.
 */
export const buildStakingTxs = async ({
  wallet,
  chainServerId,
  evmChainId,
  account,
  buildResult,
}: {
  wallet: StakingWalletForTx;
  chainServerId: string;
  evmChainId: number;
  account: Account;
  buildResult: StakingTxBuildResult;
}): Promise<Tx[]> => {
  const merged = new Map<string, StakingApprovalRequest>();
  [buildResult.approval, ...(buildResult.approvals || [])].forEach(
    (approval) => {
      if (!approval) {
        return;
      }
      const key = `${approval.token.toLowerCase()}-${approval.spender.toLowerCase()}`;
      const existing = merged.get(key);
      if (
        !existing ||
        new BigNumber(approval.rawAmount).gt(existing.rawAmount || '0')
      ) {
        merged.set(key, approval);
      }
    }
  );
  const approvals = Array.from(merged.values());
  const allowances = await Promise.all(
    approvals.map((approval) =>
      wallet.getERC20Allowance(chainServerId, approval.token, approval.spender)
    )
  );
  const approveAmounts = approvals.flatMap((approval, index) => {
    const allowance = new BigNumber(allowances[index] || '0');
    if (allowance.gte(new BigNumber(approval.rawAmount))) {
      return [];
    }
    const resetFirst =
      chainServerId === 'eth' &&
      allowance.gt(0) &&
      isSameAddress(approval.token, ETH_USDT_CONTRACT);
    return (resetFirst
      ? [0, approval.rawAmount]
      : [approval.rawAmount]
    ).map((rawAmount) => ({ ...approval, rawAmount }));
  });
  const approveTxs = await Promise.all(
    approveAmounts.map(async ({ token, spender, rawAmount }) => {
      const response = await wallet.approveToken(
        chainServerId,
        token,
        spender,
        rawAmount,
        undefined,
        undefined,
        undefined,
        true,
        account
      );
      const tx = (response as { params?: [Tx] })?.params?.[0];
      if (!tx) {
        throw new Error('Failed to build staking approval transaction');
      }
      return tx;
    })
  );
  const { tx } = buildResult;

  return [
    ...approveTxs,
    // MiniSign fills the recommended nonce. Empty string normalizes to "0x"
    // and causes preExec to reject the staking transaction payload.
    {
      from: tx.from,
      to: tx.to,
      data: tx.data,
      value: tx.value || '0x0',
      chainId: tx.chainId || evmChainId,
    } as Tx,
  ];
};

export interface StakingTxReceipt {
  transactionHash?: string;
  status?: string;
  [key: string]: unknown;
}

export const waitForStakingTxReceipt = async ({
  wallet,
  chainServerId,
  account,
  hash,
  attempts = 20,
  interval = 3000,
}: {
  wallet: Pick<WalletControllerType, 'requestETHRpc'>;
  chainServerId: string;
  account?: Account;
  hash?: string;
  attempts?: number;
  interval?: number;
}) => {
  if (!hash) {
    return null;
  }

  for (let index = 0; index < attempts; index += 1) {
    const receipt = await wallet
      .requestETHRpc<StakingTxReceipt | null>(
        {
          method: 'eth_getTransactionReceipt',
          params: [hash],
        },
        chainServerId,
        account
      )
      .catch(() => null);

    if (receipt) {
      const status = String(receipt.status || '').toLowerCase();
      if (status === '0x0' || status === '0') {
        throw new Error('Staking transaction failed on chain');
      }
      return receipt;
    }

    if (index < attempts - 1) {
      await wait(interval);
    }
  }

  return null;
};
