import { useEffect, useRef, useState } from 'react';
import { useMemoizedFn, usePrevious } from 'ahooks';
import type { Account } from '@/background/service/preference';
import type { TerminalSwap } from '@/background/service/terminalSigning/swap';
import type { DEX_ENUM } from '@rabby-wallet/rabby-swap';
import { KEYRING_TYPE } from '@/constant';
import { isTempoChain } from '@/utils/tempo';
import { signatureService } from '@/ui/component/MiniSignV2/services/SignatureService';
import { wallet } from '@/ui/wallet';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import { SWAP_GAS } from './quotes';
import { preparationError, swapPlan } from './transactions';

type Prepared = {
  quote: SwapQuotes['selected'];
  error?: string;
  cost?: string;
  request?: TerminalSwap;
};

export type SwapProgress = {
  status: 'submitting' | 'submitted' | 'busy' | 'failed' | 'uncertain';
  hashes: string[];
  hash?: string;
};

async function prepare(
  account: Account,
  form: SwapForm,
  quotes: SwapQuotes,
  signal: AbortSignal
): Promise<Prepared | undefined> {
  const { selected: quote, expires } = quotes;
  const plan = swapPlan(form, quotes);
  const { params } = plan;
  const { chainId } = params.addHistoryData;
  const context = await wallet.getTerminalSwapContext(chainId);
  if (signal.aborted) return;
  if (!context.available)
    return {
      quote,
      error: context.mev
        ? 'page.signTx.BroadcastMode.tips.customRPC'
        : 'page.terminal.trade.noRpc',
    };
  if (params.needApprove && form.chain.enum === 'RSK')
    return { quote, error: 'page.swap.not-supported' };
  const txs = await wallet.buildDexSwap({
    ...params,
    swapPreferMEVGuarded: context.mev,
  });
  if (signal.aborted) return;
  plan.validate(txs);
  const fingerprint = signatureService.fingerprint(txs);
  const ctx = await signatureService.prepare({
    wallet,
    txs,
    config: { account, ga: { category: 'Swap', source: 'swap' } },
    autoSwitchGasAccount: false,
    gasSelection: {
      flags: { isSwap: true },
      lastSelection: SWAP_GAS,
    },
  });
  if (signal.aborted) return;
  if (fingerprint !== signatureService.fingerprint(ctx.txs))
    throw new Error('Swap preparation mismatch');
  plan.validate(ctx.txsCalc.map((item) => item.tx));
  const error = preparationError(ctx, txs.length, params.gasPrice);
  const cost = ctx.selectedGasCost?.gasCostUsd.toFixed();
  if (error) return { quote, error, cost };
  const request: TerminalSwap = {
    address: account.address,
    accountType: account.type as TerminalSwap['accountType'],
    chainId,
    revision: context.revision,
    mev: context.mev,
    expires,
    dexId: quote!.name as DEX_ENUM,
    pay: params.pay_token_id,
    receive: params.addHistoryData.toToken.id,
    amount: params.quote.fromTokenAmount,
    output: params.quote.toTokenAmount,
    slippage: quotes.tolerance,
    feeRate: quotes.feeRate,
    txs: ctx.txsCalc.map(({ tx, gasLimit }) => ({
      chainId: tx.chainId,
      from: tx.from,
      to: tx.to,
      value: tx.value || '0x0',
      data: tx.data,
      nonce: tx.nonce,
      gas: gasLimit,
      gasPrice: tx.gasPrice,
      maxFeePerGas: tx.maxFeePerGas,
      maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
    })),
  };
  return { quote, cost, request };
}

export function useSwapExecution(
  account: Account,
  form: SwapForm,
  quotes: SwapQuotes
) {
  const { selected, loading, valid, expires, quoteKey } = quotes;
  const { failed, insufficient, chain } = form;
  const [progress, setProgress] = useState<SwapProgress>();
  const submitting = progress?.status === 'submitting';
  const supported =
    (account.type === KEYRING_TYPE.SimpleKeyring ||
      account.type === KEYRING_TYPE.HdKeyring) &&
    !isTempoChain(chain.serverId);
  const canPrepare = !!(
    supported &&
    !failed &&
    !insufficient &&
    selected &&
    !loading &&
    valid &&
    !submitting
  );
  const [result, setResult] = useState<Prepared>();
  const [review, setReview] = useState<TerminalSwap>();
  const consumed = useRef<TerminalSwap>(undefined);
  const prepareCurrent = useMemoizedFn((signal: AbortSignal) =>
    prepare(account, form, quotes, signal)
  );
  useEffect(() => {
    setResult(undefined);
    setReview(undefined);
    if (!canPrepare || Date.now() >= expires) return;
    const controller = new AbortController();
    prepareCurrent(controller.signal)
      .then((prepared) => {
        if (!controller.signal.aborted && prepared) setResult(prepared);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setResult({
            quote: selected,
            error: 'page.swap.fail-to-simulate-transaction',
          });
      });
    return () => controller.abort();
  }, [canPrepare, selected, expires, prepareCurrent]);
  const prepared =
    canPrepare &&
    result?.quote === selected &&
    (!result?.request || result.request.expires === expires)
      ? result
      : undefined;
  const request = prepared?.request;
  const preparing = canPrepare && !prepared;
  const waiting = loading || preparing;
  const action = selected?.preExecResult?.shouldApproveToken
    ? 'page.swap.approve-swap'
    : 'page.swap.title';
  // Preserve only a completed action's label, never its confirmation or request.
  const previous = usePrevious(
    waiting ? undefined : request ? { quoteKey, action } : null
  );
  const refreshing =
    waiting && previous?.quoteKey === quoteKey ? previous : undefined;
  const phase = submitting
    ? 'submitting'
    : refreshing
    ? 'refreshing'
    : loading
    ? 'loading'
    : preparing
    ? 'preparing'
    : !request
    ? 'idle'
    : review === request
    ? 'confirming'
    : 'ready';
  const cancel = () => setReview(undefined);
  async function advance(onSubmit: () => void) {
    if (
      !request ||
      (phase !== 'ready' && phase !== 'confirming') ||
      consumed.current === request
    )
      return;
    if (Date.now() >= request.expires) {
      cancel();
      return quotes.refresh();
    }
    if (phase === 'ready') return setReview(request);
    consumed.current = request;
    setProgress({ status: 'submitting', hashes: [] });
    setResult(undefined);
    cancel();
    onSubmit();
    const clearSubmitted = () => form.setAmount('');
    try {
      const result = await wallet.submitTerminalSwapTxs(request);
      if (result.busy) {
        setProgress({ status: 'busy', hashes: [] });
        return;
      }
      clearSubmitted();
      setProgress({
        ...result,
        status: result.hash
          ? 'submitted'
          : result.uncertain
          ? 'uncertain'
          : 'failed',
      });
    } catch {
      clearSubmitted();
      setProgress({ status: 'uncertain', hashes: [] });
    } finally {
      form.retry();
    }
  }
  return {
    supported,
    phase,
    action: refreshing?.action ?? action,
    prepared,
    progress,
    submitting,
    cancel,
    advance,
  } as const;
}
