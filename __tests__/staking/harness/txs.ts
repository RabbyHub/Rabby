import {
  ERC4626_ABI,
  UNIV2_ROUTER_ABI,
  UNIV3_NPM_ABI,
} from '@rabby-wallet/staking-sdk';
import { decodeFunctionData, encodeFunctionData, erc20Abi } from 'viem';
import type { Abi, Hex } from 'viem';

// Turns the txs a page hands to MiniSign into plain, comparable data: lower
// case addresses, decimal strings for integers, and calldata decoded into
// [functionName, args] (multicall calls decoded recursively). Decoding is
// checked by re-encoding, so the description pins the exact calldata.

const ABIS = [ERC4626_ABI, UNIV2_ROUTER_ABI, UNIV3_NPM_ABI, erc20Abi] as Abi[];

const plain = (value: unknown): unknown => {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'string') {
    return /^0x[0-9a-fA-F]{40}$/.test(value) ? value.toLowerCase() : value;
  }
  if (Array.isArray(value)) {
    return value.map(plain);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, plain(item)])
    );
  }
  return value;
};

export const decodeCall = (data: Hex): [string, unknown[]] => {
  for (const abi of ABIS) {
    try {
      const { functionName, args = [] } = decodeFunctionData({ abi, data });
      const reencoded = encodeFunctionData({
        abi,
        functionName,
        args,
      } as any);
      if (reencoded.toLowerCase() !== data.toLowerCase()) {
        continue;
      }
      if (functionName === 'multicall') {
        return [
          functionName,
          [(args[0] as Hex[]).map((inner) => decodeCall(inner))],
        ];
      }
      return [functionName, plain(args) as unknown[]];
    } catch {
      // try the next ABI
    }
  }
  throw new Error(`Undecodable calldata ${data.slice(0, 10)}`);
};

export interface DescribedTx {
  keys: string[];
  from: string;
  to: string;
  value: string;
  chainId: number;
  call: [string, unknown[]];
}

export const describeTx = (tx: any): DescribedTx => ({
  keys: Object.keys(tx).sort(),
  from: String(tx.from).toLowerCase(),
  to: String(tx.to).toLowerCase(),
  value: tx.value,
  chainId: tx.chainId,
  call: decodeCall(tx.data),
});

export const describeTxs = (txs: any[]) => txs.map(describeTx);

export const TX_KEYS = ['chainId', 'data', 'from', 'to', 'value'];

/** Shorthand for an expected tx on mainnet with no native value. */
export const ethTx = (
  from: string,
  to: string,
  call: [string, unknown[]]
): DescribedTx => ({
  keys: TX_KEYS,
  from: from.toLowerCase(),
  to: to.toLowerCase(),
  value: '0x0',
  chainId: 1,
  call,
});
