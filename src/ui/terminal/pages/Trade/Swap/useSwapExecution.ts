import { useEffect, useRef, useState } from 'react';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
import type { TerminalSwap } from '@/background/service/terminalSigning/swap';
import type { DEX_ENUM } from '@rabby-wallet/rabby-swap';
import { KEYRING_TYPE } from '@/constant';
import { isTempoChain } from '@/utils/tempo';
import { signatureService } from '@/ui/component/MiniSignV2/services/SignatureService';
import { wallet } from '@/ui/wallet';
import type { SwapForm } from './useSwapForm';
import type { SwapQuotes } from './useSwapQuotes';
import { preparationError, swapPlan } from './transactions';

type Prepared = {
  quote: SwapQuotes['selected'];
  error?: string;
  cost?: string;
  mev?: boolean;
  request?: TerminalSwap;
};

export type SwapProgress = {
  status: 'submitting' | 'submitted' | 'failed' | 'uncertain';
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
        ? 'page.swap.not-supported'
        : 'page.terminal.trade.noRpc',
      mev: context.mev,
    };
  if (params.needApprove && form.chain.enum === 'RSK')
    return { quote, error: 'page.swap.not-supported' };
  const txs = await wallet.buildDexSwap(params);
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
      lastSelection: {
        lastTimeSelect: form.gas?.lastTimeSelect,
        gasLevel: form.gasLevel,
        gasPrice: form.gas?.gasPrice ?? undefined,
      },
    },
  });
  if (signal.aborted) return;
  if (fingerprint !== signatureService.fingerprint(ctx.txs))
    throw new Error('Swap preparation mismatch');
  plan.validate(ctx.txsCalc.map((item) => item.tx));
  const error = preparationError(
    ctx,
    txs.length,
    quote!.preExecResult!.gasPrice
  );
  const cost = ctx.selectedGasCost?.gasCostUsd.toFixed();
  if (error) return { quote, error, cost };
  const request: TerminalSwap = {
    address: account.address,
    accountType: account.type as TerminalSwap['accountType'],
    chainId,
    revision: context.revision,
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
  const { selected, loading, valid, checking, expires } = quotes;
  const { gas, gasError, failed, insufficient, chain } = form;
  const [progress, setProgress] = useState<SwapProgress>();
  const submitting = progress?.status === 'submitting';
  const supported =
    (account.type === KEYRING_TYPE.SimpleKeyring ||
      account.type === KEYRING_TYPE.HdKeyring) &&
    !isTempoChain(chain.serverId);
  const ready = !!(
    supported &&
    gas &&
    !gasError &&
    !failed &&
    !insufficient &&
    selected &&
    !loading &&
    !checking &&
    valid &&
    !submitting
  );
  const [result, setResult] = useState<Prepared>();
  const consumed = useRef<TerminalSwap>();
  const prepareCurrent = useMemoizedFn((signal: AbortSignal) =>
    prepare(account, form, quotes, signal)
  );
  useEffect(() => {
    setResult(undefined);
    if (!ready || Date.now() >= expires) return;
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
  }, [ready, selected, expires, prepareCurrent]);
  const prepared =
    ready &&
    result?.quote === selected &&
    (!result?.request || result.request.expires === expires)
      ? result
      : undefined;
  const frozen = !!prepared?.request && quotes.frozen === prepared.request;
  async function confirm(onSubmit: () => void) {
    const request = prepared?.request;
    if (!request || !frozen || submitting || consumed.current === request)
      return;
    if (Date.now() >= request.expires) return quotes.refresh();
    consumed.current = request;
    setProgress({ status: 'submitting', hashes: [] });
    setResult(undefined);
    quotes.cancel();
    onSubmit();
    form.setAmount('');
    try {
      const result = await wallet.submitTerminalSwapTxs(request);
      setProgress({
        ...result,
        status: result.hash
          ? 'submitted'
          : result.uncertain
          ? 'uncertain'
          : 'failed',
      });
    } catch {
      setProgress({ status: 'uncertain', hashes: [] });
    } finally {
      form.retry();
    }
  }
  return {
    supported,
    preparing: ready && !prepared,
    prepared,
    progress,
    submitting,
    frozen,
    confirm,
  };
}
