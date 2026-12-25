import { z } from 'zod';
import {
  DEX_ENUM,
  DEX_SUPPORT_CHAINS,
  WrapTokenAddressMap,
  getRouter,
  getSpender,
  decodeSwapCalldata,
  isSwapCalldataReceiverAllowed,
  verifySdk,
  isSwapWrapToken,
} from '@rabby-wallet/rabby-swap';
import { CHAINS } from '@rabby-wallet/rabby-swap/dist/chains';
import { getChainById } from '@rabby-wallet/rabby-swap/dist/chain';
import type { Tx } from '@rabby-wallet/rabby-api/dist/types';
import type { InternalModuleConstraintContext } from './moduleRegistry';
import { terminalGasOverrideSchema, parseTerminalTx } from './txExecutor';
import { SIGNING_REGISTRY } from './registry';

const address = SIGNING_REGISTRY.eth_sendTransaction.schema.shape.to;
const quantity = SIGNING_REGISTRY.eth_sendTransaction.schema.shape.value;
const raw = z
  .string()
  .regex(/^[1-9]\d{0,77}$/)
  .refine((s) => BigInt(s) < 2n ** 256n - 1n);
const token = z.string().min(1).max(64).toLowerCase();
const txSchema = z.strictObject({
  chainId: z.int().positive(),
  from: address,
  to: address,
  data: z.string().regex(/^0x(?:[0-9a-fA-F]{2})+$/),
  value: quantity,
  nonce: quantity,
  gas: quantity,
  gasPrice: quantity.optional(),
  maxFeePerGas: quantity.optional(),
  maxPriorityFeePerGas: quantity.optional(),
});
export const swapSchema = z.strictObject({
  chainId: z.int().positive(),
  accountType: z.enum(['Simple Key Pair', 'HD Key Tree']),
  address,
  revision: z.string().min(1),
  mev: z.boolean(),
  expires: z.int().positive(),
  dexId: z.enum(DEX_ENUM),
  pay: token,
  receive: token,
  amount: raw,
  output: raw,
  slippage: z.string().regex(/^\d{1,2}(?:\.\d+)?$/),
  feeRate: z.enum(['0', '0.12', '0.25']),
  txs: z.array(txSchema).min(1).max(3),
});
export type TerminalSwap = z.input<typeof swapSchema>;
export const swapChains = Object.values(CHAINS)
  .filter(
    (chain) =>
      chain.enum !== 'TEMPO' &&
      Object.values(DEX_SUPPORT_CHAINS).some((list) =>
        list.includes(chain.enum)
      )
  )
  .map((chain) => chain.id);
function sources(chainId: number) {
  const chain = getChainById(chainId);
  return chain
    ? Object.values(DEX_ENUM).filter((id) =>
        DEX_SUPPORT_CHAINS[id]?.includes(chain.enum)
      )
    : [];
}
export function swapSpenders(chainId: number) {
  const chain = getChainById(chainId);
  return chain
    ? sources(chainId)
        .map((id) => getSpender(id, chain.enum))
        .filter((s): s is string => !!s)
    : [];
}
export function swapTargets(chainId: number) {
  const chain = getChainById(chainId);
  if (!chain) return [];
  return sources(chainId)
    .flatMap((id) =>
      id === DEX_ENUM.WRAPTOKEN
        ? [WrapTokenAddressMap[chain.enum]]
        : [chain.nativeTokenAddress, ''].map((input) =>
            getRouter(id, chain.enum, input, chain.nativeTokenAddress)
          )
    )
    .filter((s): s is string => !!s);
}

const uint = (n: bigint) => n.toString(16).padStart(64, '0');
export const approvalData = (spender: string, n: bigint) =>
  `0x095ea7b3${spender.toLowerCase().slice(2).padStart(64, '0')}${uint(n)}`;
type Call = Pick<Tx, 'from' | 'to' | 'value' | 'chainId' | 'data'>;
function matchesCall(tx: Call, id: DEX_ENUM) {
  const chain = getChainById(tx.chainId);
  if (!chain || !sources(tx.chainId).includes(id)) return false;
  const value = BigInt(tx.value);
  if (id === DEX_ENUM.WRAPTOKEN) {
    return (
      tx.to.toLowerCase() === WrapTokenAddressMap[chain.enum]?.toLowerCase() &&
      ((tx.data === '0xd0e30db0' && value > 0n) ||
        (value === 0n &&
          /^0x2e1a7d4d[0-9a-f]{64}$/i.test(tx.data) &&
          BigInt('0x' + tx.data.slice(10)) > 0n))
    );
  }
  const native = chain.nativeTokenAddress;
  if (
    tx.to.toLowerCase() !==
    getRouter(id, chain.enum, value > 0n ? native : '', native)?.toLowerCase()
  )
    return false;
  const decoded = decodeSwapCalldata(id, tx);
  return (
    !!decoded &&
    BigInt(decoded.fromTokenAmount) > 0n &&
    BigInt(decoded.minReceiveToTokenAmount) > 0n &&
    decoded.fromToken.toLowerCase() !== decoded.toToken.toLowerCase() &&
    isSwapCalldataReceiverAllowed(decoded.toTokenReceiver, tx.from) &&
    (decoded.fromToken.toLowerCase() === native.toLowerCase()
      ? value === BigInt(decoded.fromTokenAmount)
      : value === 0n)
  );
}

export function verifySwap({
  chainId,
  accountRef,
  payload,
}: InternalModuleConstraintContext) {
  const denied = { allowed: false as const, reason: 'invalidSwapTransaction' };
  if (
    !('to' in payload) ||
    !('value' in payload) ||
    !('data' in payload) ||
    !payload.to ||
    !payload.data ||
    payload.chainId !== chainId
  )
    return denied;
  const { data, to, value } = payload;
  try {
    if (data.startsWith('0x095ea7b3')) {
      return BigInt(value) === 0n &&
        /^0x095ea7b30{24}[a-f0-9]{104}$/i.test(data) &&
        !/^0x0{40}$/.test(to)
        ? { allowed: true as const }
        : denied;
    }
    if (
      sources(chainId).some((id) =>
        matchesCall({ chainId, from: accountRef, to, data, value }, id)
      )
    )
      return { allowed: true as const };
  } catch {
    return denied;
  }
  return denied;
}

export function validateSwap(input: unknown, allowance: bigint) {
  const request = swapSchema.parse(input);
  const {
    chainId,
    address: from,
    dexId,
    pay,
    receive,
    amount,
    output,
    txs,
    slippage,
  } = request;
  const chain = getChainById(chainId);
  const final = txs[txs.length - 1];
  if (
    !chain ||
    !swapChains.includes(chainId) ||
    pay === receive ||
    !matchesCall(final, dexId)
  )
    throw new Error('Invalid swap route');
  const native = chain.nativeTokenAddress;
  const wrap = isSwapWrapToken(pay, receive, chain.enum, native);
  const spender = getSpender(dexId, chain.enum) || '';
  const approve = !wrap && pay !== native && allowance < BigInt(amount);
  const reset =
    approve &&
    chainId === 1 &&
    pay === '0xdac17f958d2ee523a2206206994597c13d831ec7' &&
    allowance > 0n;
  const amounts = approve
    ? reset
      ? [0n, BigInt(amount)]
      : [BigInt(amount)]
    : [];
  if (
    txs.length !== amounts.length + 1 ||
    (approve && (!spender || chain.enum === 'RSK'))
  )
    throw new Error('Invalid swap steps');
  for (const [i, tx] of txs.entries()) {
    parseTerminalTx(tx, chainId);
    const { gas, gasPrice, maxFeePerGas, maxPriorityFeePerGas } = tx;
    terminalGasOverrideSchema.parse({
      gasLimit: gas,
      gasPrice,
      maxFeePerGas,
      maxPriorityFeePerGas,
    });
    if (
      tx.from !== from ||
      BigInt(tx.nonce) !== BigInt(txs[0].nonce) + BigInt(i) ||
      (!gasPrice && (!maxFeePerGas || !maxPriorityFeePerGas))
    )
      throw new Error('Invalid swap envelope');
    if (
      tx !== final &&
      (tx.to !== pay ||
        BigInt(tx.value) !== 0n ||
        tx.data.toLowerCase() !== approvalData(spender, amounts[i]))
    )
      throw new Error('Invalid swap approval');
  }
  if (wrap) {
    if (
      dexId !== DEX_ENUM.WRAPTOKEN ||
      output !== amount ||
      request.feeRate !== '0' ||
      Number(slippage) !== 0 ||
      (pay === native
        ? BigInt(final.value) !== BigInt(amount)
        : final.data !== `0x2e1a7d4d${uint(BigInt(amount))}`)
    )
      throw new Error('Invalid wrap');
  } else {
    if (
      dexId === DEX_ENUM.WRAPTOKEN ||
      !Number(slippage) ||
      BigInt(final.value) !== (pay === native ? BigInt(amount) : 0n)
    )
      throw new Error('Invalid swap amount');
    const result = verifySdk({
      chain: chain.enum,
      chainId,
      dexId,
      userAddress: from,
      payTokenId: pay,
      receiveTokenId: receive,
      nativeTokenAddress: native,
      slippage,
      data: {
        fromToken: pay,
        toToken: receive,
        fromTokenAmount: amount,
        toTokenAmount: output,
        spender,
        tx: {
          from,
          to: final.to,
          chainId,
          data: final.data,
          value: final.value,
        },
      },
    });
    if (!result.isSdkDataPass || !result.decoded)
      throw new Error('Invalid swap calldata');
  }
  return request;
}
