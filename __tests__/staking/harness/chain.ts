import { decodeFunctionData, encodeFunctionResult } from 'viem';
import type { Abi, Hex } from 'viem';

// An in-memory chain for `wallet.requestETHRpc`. Each contract is an ABI plus
// one handler per function; an eth_call is answered by `to` and the decoded
// function, so the page may batch or reorder its reads freely. Every request is
// counted by (method, to, selector) to show how many reads a page makes.

type Handler = (args: readonly any[], call: { from?: string }) => unknown;

interface Contract {
  abi: Abi;
  handlers: Record<string, Handler>;
}

export interface RpcRequest {
  method: string;
  params: any[];
}

const toKey = (address: string) => address.toLowerCase();

export const createChain = () => {
  const contracts = new Map<string, Contract>();
  const receipts = new Map<string, unknown>();
  const counts = new Map<string, number>();

  const count = (key: string) => counts.set(key, (counts.get(key) || 0) + 1);

  const contract = (
    address: string,
    abi: Abi,
    handlers: Record<string, Handler>
  ) => {
    const existing = contracts.get(toKey(address));
    contracts.set(toKey(address), {
      abi,
      handlers: { ...existing?.handlers, ...handlers },
    });
  };

  const ethCall = (call: { to: string; data: Hex; from?: string }) => {
    const target = contracts.get(toKey(call.to));
    if (!target) {
      throw new Error(`execution reverted: no contract at ${call.to}`);
    }
    const { functionName, args } = decodeFunctionData({
      abi: target.abi,
      data: call.data,
    });
    const handler = target.handlers[functionName];
    if (!handler) {
      throw new Error(`execution reverted: ${functionName} not mocked`);
    }
    const result = handler(args || [], { from: call.from });
    return encodeFunctionResult({
      abi: target.abi,
      functionName,
      result,
    } as any);
  };

  const request = async ({ method, params }: RpcRequest) => {
    if (method === 'eth_call') {
      const call = params[0];
      count(`eth_call:${toKey(call.to)}:${String(call.data).slice(0, 10)}`);
      return ethCall(call);
    }
    if (method === 'eth_getTransactionReceipt') {
      count(`eth_getTransactionReceipt:${params[0]}`);
      return receipts.get(params[0]) ?? null;
    }
    throw new Error(`Unexpected RPC method ${method}`);
  };

  return {
    contract,
    request,
    setReceipt: (hash: string, receipt: unknown) => receipts.set(hash, receipt),
    /**
     * Requests of `method` (eth_call by default), optionally narrowed to one
     * contract (`to`) and one 4-byte function selector.
     */
    readCount: ({
      method = 'eth_call',
      to,
      selector,
    }: {
      method?: string;
      to?: string;
      selector?: string;
    } = {}) =>
      Array.from(counts.entries())
        .filter(([key]) => {
          const [keyMethod, keyTo, keySelector] = key.split(':');
          return (
            keyMethod === method &&
            (!to || keyTo === toKey(to)) &&
            (!selector || keySelector === selector)
          );
        })
        .reduce((sum, [, value]) => sum + value, 0),
    counts: () => new Map(counts),
    resetCounts: () => counts.clear(),
  };
};
