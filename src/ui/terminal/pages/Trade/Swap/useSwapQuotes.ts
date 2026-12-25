import { useCallback, useEffect, useState } from 'react';
import { usePrevious } from 'ahooks';
import { useQuery } from '@tanstack/react-query';
import BigNumber from 'bignumber.js';
import type { DEX_ENUM } from '@rabby-wallet/rabby-swap';
import { useDebouncedValue } from '@/ui/hooks/useDebounceValue';
import { createQueryKey } from '@/ui/query/queryKey';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { isQuoteReceiveValueTooLowForEarlyDisplay } from '@/ui/utils/quote';
import { getRabbyFeeInfo } from '@/ui/views/Swap/hooks/fee';
import { getSwapAutoSlippageValue } from '@/ui/views/Swap/hooks/slippage';
import { getDexQuoteScore } from '@/ui/views/Swap/hooks/token';
import {
  isSwapWrapToken,
  TDexQuoteData,
  useQuoteMethods,
} from '@/ui/views/Swap/hooks/quote';
import { outputAmount, priceImpact, quoteRow, SWAP_GAS } from './quotes';
import type { SwapForm } from './useSwapForm';

export function useSwapQuotes(form: SwapForm, dexIds: DEX_ENUM[]) {
  const { address, chain, pay, receive, amount, insufficient, slippage } = form;
  const { getAllQuotes } = useQuoteMethods();
  const [manual, setManual] = useState<{ pair: string; id: string }>();
  const [round, setRound] = useState(0);
  const [partial, setPartial] = useState<{
    key: string;
    list: TDexQuoteData[];
  }>();
  const wrap = !!(
    pay &&
    receive &&
    isSwapWrapToken(pay.id, receive.id, chain.enum)
  );
  const { feeRate } = getRabbyFeeInfo({
    payAmount: amount || '0',
    payTokenPrice: pay?.price || 0,
    payToken: pay,
    receiveToken: receive,
    isWrapToken: wrap,
  });
  const fallback = getSwapAutoSlippageValue(
    !!(
      pay?.price &&
      receive?.price &&
      new BigNumber(pay.price)
        .minus(receive.price)
        .abs()
        .div(pay.price)
        .lte(0.01)
    )
  );
  const pair = `${chain.id}:${pay?.id}:${receive?.id}`;
  const scope = { address, chainId: chain.serverId };
  const request = JSON.stringify([
    address,
    pair,
    amount,
    dexIds,
    slippage,
    feeRate,
    insufficient,
    fallback,
    pay?.decimals,
    receive?.decimals,
  ]);
  const debounced = useDebouncedValue(request);
  const valid =
    slippage === undefined || (Number(slippage) > 0 && Number(slippage) < 100);
  const enabled = !!(
    amount &&
    pay &&
    receive &&
    (wrap || (valid && dexIds.length))
  );
  const ready = enabled && request === debounced;
  const args = {
    chain_id: chain.serverId,
    from_token_id: pay?.id || '',
    to_token_id: receive?.id || '',
  };
  const suggestion = useQuery({
    ...openapiQueryOptions(
      'suggestSlippage',
      [
        {
          ...args,
          slippage: new BigNumber(fallback).shiftedBy(-2).toFixed(),
          from_token_amount: amount || '',
        },
      ],
      scope
    ),
    enabled: ready && !wrap,
    staleTime: 20_000,
  });
  const suggested = new BigNumber(suggestion.data?.suggest_slippage || 0).times(
    100
  );
  const hasSuggestion = suggested.gt(0) && suggested.lt(100);
  const recommended = hasSuggestion ? suggested.toFixed() : fallback;
  const tolerance = wrap ? '0' : slippage ?? recommended;
  const check = useQuery({
    ...openapiQueryOptions(
      'checkSlippage',
      [{ ...args, slippage: new BigNumber(tolerance).shiftedBy(-2).toFixed() }],
      scope
    ),
    enabled: ready && !wrap && !suggestion.isFetching,
    staleTime: 20_000,
  });
  let slippageError: 'range' | 'invalid' | 'unavailable' | undefined;
  if (!wrap && !valid) slippageError = 'range';
  else if (ready && !wrap && !check.isFetching && !suggestion.isFetching) {
    if (check.isError) slippageError = 'unavailable';
    else if (check.data?.is_valid === false) slippageError = 'invalid';
  }
  const params =
    ready && pay && receive && amount
      ? {
          userAddress: address,
          chain: chain.enum,
          payToken: pay,
          receiveToken: receive,
          payAmount: amount,
          slippage: tolerance,
          fee: feeRate,
          dexIds,
          gasSelection: SWAP_GAS,
          inSufficient: insufficient,
        }
      : undefined;
  const key = JSON.stringify([params, round]);
  const query = useQuery({
    queryKey: createQueryKey('terminalSwapQuotes', scope, {
      params,
      round,
    }),
    enabled: ready && !suggestion.isFetching,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      if (!params) throw new Error('Incomplete swap');
      const result = await getAllQuotes({
        ...params,
        setQuote(quote) {
          if (!signal.aborted && quote.data) {
            setPartial((prev) => ({
              key,
              list: [...(prev?.key === key ? prev.list : []), quote],
            }));
          }
        },
      });
      return Array.isArray(result) ? result : [result];
    },
  });
  const checking = !wrap && check.isFetching;
  const loading =
    enabled &&
    (!ready ||
      query.isPending ||
      query.isFetching ||
      suggestion.isFetching ||
      checking);
  const raw =
    query.data ??
    (query.isFetching && partial?.key === key ? partial.list : []);
  const score = (quote: TDexQuoteData) =>
    getDexQuoteScore({
      quote,
      receiveToken: receive!,
      inSufficient: insufficient,
    });
  const routes =
    ready && pay && receive
      ? raw
          .filter(
            (quote) =>
              quote.data &&
              (!loading ||
                !isQuoteReceiveValueTooLowForEarlyDisplay({
                  fromToken: pay,
                  toToken: receive,
                  fromAmount: amount!,
                  toAmount: outputAmount(quote, receive),
                }))
          )
          .sort((a, b) => score(b).comparedTo(score(a)) || 0)
      : [];
  const quoteKey = `${request}:${tolerance}`;
  const current = routes.map((quote) => quoteRow(quote, receive!));
  const previous = usePrevious(
    loading ? undefined : { quoteKey, rows: current }
  );
  const retained =
    loading && previous?.quoteKey === quoteKey ? previous.rows : [];
  const merged = new Map(
    retained.map((row) => [row.name, { ...row, stale: true }])
  );
  for (const row of current) merged.set(row.name, row);
  const rows = Array.from(merged.values());
  const preferred = manual?.pair === pair ? manual.id : undefined;
  const display =
    rows.find((row) => !row.error && row.name === preferred) ??
    rows.find((row) => !row.error);
  // Only a completed round can supply a transaction, never a retained or partial row.
  const selected = loading
    ? undefined
    : routes.find(
        (quote) =>
          quote.name === display?.name && quote.preExecResult?.isSdkPass
      );
  const output = display?.output ?? '';
  const impact = priceImpact(
    amount || '',
    pay?.price || 0,
    output,
    receive?.price || 0
  );
  const expires = query.dataUpdatedAt + 20_000;
  const { refetch: updateSuggestion } = suggestion;
  const { refetch: validateTolerance } = check;
  const refresh = useCallback(() => {
    if (!wrap) {
      updateSuggestion();
      validateTolerance();
    }
    setRound((n) => n + 1);
  }, [wrap, updateSuggestion, validateTolerance]);
  useEffect(() => {
    if (!ready || loading) return;
    const deadline = (query.dataUpdatedAt || query.errorUpdatedAt) + 20_000;
    const timer = setTimeout(refresh, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [ready, loading, query.dataUpdatedAt, query.errorUpdatedAt, refresh]);
  return {
    quoteKey,
    rows,
    displayName: display?.name,
    selected,
    output,
    impact,
    feeRate,
    loading,
    expires,
    refresh,
    wrap,
    recommended:
      ready && suggestion.isSuccess && hasSuggestion ? recommended : undefined,
    tolerance,
    slippageError,
    valid: wrap || (valid && !check.isError && !!check.data?.is_valid),
    checking,
    select(id: string) {
      setManual({ pair, id });
    },
  };
}
export type SwapQuotes = ReturnType<typeof useSwapQuotes>;
