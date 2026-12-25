import {
  DEX_ENUM,
  WrapTokenAddressMap,
  getSpender,
} from '@rabby-wallet/rabby-swap';
import type { Tx } from '@rabby-wallet/rabby-api/dist/types';
import type { SignerCtx } from '@/ui/component/MiniSignV2/domain/ctx';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import BigNumber from 'bignumber.js';

type Call = Pick<Tx, 'from' | 'chainId' | 'to' | 'data' | 'value'>;
const uint = (amount: bigint) => amount.toString(16).padStart(64, '0');
export const approvalData = (spender: string, amount: bigint) =>
  `0x095ea7b3${spender.toLowerCase().slice(2).padStart(64, '0')}${uint(
    amount
  )}`;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function assertSwapSequence(
  txs: Call[],
  final: Call,
  token: string,
  spender: string,
  approvals: bigint[]
) {
  if (
    txs.length !== approvals.length + 1 ||
    txs.some((tx, i) => {
      const amount = approvals[i];
      const approval = amount !== undefined;
      return (
        tx.chainId !== final.chainId ||
        !same(tx.from, final.from) ||
        !same(tx.to, approval ? token : final.to) ||
        !same(tx.data, approval ? approvalData(spender, amount) : final.data) ||
        BigInt(tx.value || '0') !== (approval ? 0n : BigInt(final.value))
      );
    })
  )
    throw new Error('Swap transaction sequence mismatch');
}

export function matchesWrap(
  tx: Call,
  chain: string,
  deposit: boolean,
  amount: bigint
) {
  return (
    amount > 0n &&
    same(tx.to, WrapTokenAddressMap[chain] || '') &&
    (deposit
      ? tx.data === '0xd0e30db0' && BigInt(tx.value) === amount
      : tx.data === `0x2e1a7d4d${uint(amount)}` && BigInt(tx.value) === 0n)
  );
}

export function swapPlan(form: SwapForm, quotes: SwapQuotes) {
  const { pay, receive, address, amount, chain } = form;
  const { selected, wrap, tolerance, output } = quotes;
  const quote = selected?.data;
  const estimate = selected?.preExecResult;
  if (
    !pay ||
    !receive ||
    !amount ||
    !quote ||
    !estimate?.isSdkPass ||
    !Number.isSafeInteger(estimate.gasPrice) ||
    estimate.gasPrice <= 0 ||
    form.insufficient ||
    !quotes.valid
  )
    throw new Error('Invalid swap');
  const raw = BigInt(new BigNumber(amount).shiftedBy(pay.decimals).toFixed());
  const native = pay.id === chain.nativeTokenAddress;
  const final = { ...quote.tx, chainId: chain.id };
  const spender = getSpender(selected.name as DEX_ENUM, chain.enum) || '';
  const { shouldApproveToken: needApprove, shouldTwoStepApprove } = estimate;
  if (
    raw <= 0n ||
    raw >= 2n ** 256n - 1n ||
    !same(final.from, address) ||
    BigInt(quote.fromTokenAmount) !== raw ||
    BigInt(final.value) !== (native ? raw : 0n) ||
    (wrap && !matchesWrap(final, chain.enum, native, raw)) ||
    (needApprove && (native || wrap || !spender)) ||
    (shouldTwoStepApprove && !needApprove)
  )
    throw new Error('Invalid swap quote');
  const approvals = needApprove
    ? shouldTwoStepApprove
      ? [0n, raw]
      : [raw]
    : [];
  return {
    params: {
      chain: chain.enum,
      quote,
      needApprove,
      spender,
      pay_token_id: pay.id,
      unlimited: false,
      // Pin this round's normal price for every approval and the swap in MiniSign.
      gasPrice: estimate.gasPrice,
      shouldTwoStepApprove,
      // buildDexSwap only caches history if postSwapParams is also present.
      addHistoryData: {
        address,
        chainId: chain.id,
        fromToken: pay,
        toToken: receive,
        fromAmount: Number(amount),
        toAmount: Number(output),
        slippage: Number(tolerance) / 100,
        dexId: selected.name,
        status: 'pending' as const,
        createdAt: Date.now(),
      },
    },
    validate: (txs: Call[]) =>
      assertSwapSequence(txs, final, pay.id, spender, approvals),
  };
}

export function preparationError(ctx: SignerCtx, count: number, price: number) {
  if (ctx.isBlocked !== false) return 'page.swap.security-verification-failed';
  if (ctx.gasMethod !== 'native' || ctx.useGasless || ctx.isGasNotEnough)
    return 'page.swap.insufficient-balance';
  if (
    !count ||
    ctx.txsCalc.length !== count ||
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    ctx.selectedGas?.price !== price ||
    ctx.checkErrors?.some((e) => e.level === 'forbidden') ||
    ctx.txsCalc.some(
      ({ preExecResult, gasLimit, tx }, i) =>
        !preExecResult?.pre_exec?.success ||
        !preExecResult.gas?.success ||
        !Number.isSafeInteger(Number(gasLimit)) ||
        Number(gasLimit) < 21000 ||
        Number(gasLimit) > 30000000 ||
        Number(tx.gas) !== Number(gasLimit) ||
        Number(tx.maxFeePerGas ?? tx.gasPrice) !== price ||
        !tx.nonce ||
        !Number.isSafeInteger(Number(tx.nonce)) ||
        Number(tx.nonce) !== Number(ctx.txsCalc[0].tx.nonce) + i
    )
  )
    return 'page.swap.fail-to-simulate-transaction';
}
