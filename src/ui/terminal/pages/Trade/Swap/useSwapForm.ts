import { useEffect, useState } from 'react';
import { useAsyncRetry } from 'react-use';
import { useQuery } from '@tanstack/react-query';
import BigNumber from 'bignumber.js';
import { CHAINS_ENUM, Chain } from '@/types/chain';
import type { ChainGas } from '@/background/service/preference';
import { getDefaultSwapToTokenItem } from '@/constant/dex-swap';
import { wallet } from '@/ui/wallet';
import { createQueryKey } from '@/ui/query/queryKey';
import { tokenQueryOptions } from '@/ui/query/resources/token';
import { getChainDefaultToken } from '@/ui/utils/token';
import { amountAtPercent, parseAmount, tokenBalance } from './quotes';

export function useSwapForm(address: string, chain: Chain) {
  const [payId, setPay] = useState(() => getChainDefaultToken(chain.enum).id);
  const [receiveId, setReceive] = useState(
    () => getDefaultSwapToTokenItem(chain.enum)?.id
  );
  const [input, setInput] = useState('');
  const [percent, setPercent] = useState<number>();
  const [slippage, setSlippage] = useState<string>();
  const selection = useAsyncRetry(async () => {
    const saved = await wallet.getLastTimeGasSelection(chain.id);
    return saved ?? { lastTimeSelect: 'gasLevel' as const, gasLevel: 'normal' };
  }, [chain.id]);
  const gas: ChainGas | undefined = selection.loading
    ? undefined
    : selection.value;
  const [savingGas, setSavingGas] = useState(false);
  const [gasError, setGasError] = useState(false);
  const chainServerId = chain.serverId;
  const payQuery = useQuery({
    ...tokenQueryOptions({ address, chainServerId, tokenId: payId }),
    refetchInterval: 30_000,
  });
  const receiveQuery = useQuery({
    ...tokenQueryOptions({ address, chainServerId, tokenId: receiveId }),
    refetchInterval: 30_000,
  });
  const market = useQuery({
    queryKey: createQueryKey('swapGasMarket', { chainId: chainServerId }),
    queryFn: () => wallet.gasMarketV2({ chainId: chainServerId }),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
  const { retry: reloadGas } = selection;
  useEffect(() => {
    if (gas?.lastTimeSelect !== 'gasPrice' || !gas.expireAt) return;
    const timer = setTimeout(
      reloadGas,
      Math.max(1, gas.expireAt - Date.now() + 1)
    );
    return () => clearTimeout(timer);
  }, [gas, reloadGas]);
  const gasLevel =
    gas?.lastTimeSelect === 'gasPrice' ? 'custom' : gas?.gasLevel || 'normal';
  const gasPrice =
    gasLevel === 'custom'
      ? gas?.gasPrice
      : market.data?.find((g) => g.level === gasLevel)?.price;
  const pay = payQuery.data;
  const receive = receiveQuery.data;
  const balance = tokenBalance(pay);
  const native = payId === chain.nativeTokenAddress;
  const reserve = native
    ? new BigNumber(gasPrice || 0)
        .times(chain.enum === CHAINS_ENUM.ETH ? 1_000_000 : 2_000_000)
        .shiftedBy(-18)
        .toFixed()
    : '0';
  const display =
    percent === undefined
      ? input
      : amountAtPercent(balance, percent, pay?.decimals ?? 0, reserve);
  const amount = pay && parseAmount(display, pay.decimals);
  const insufficient = !!amount && new BigNumber(amount).gt(balance);
  function setAmount(value: string) {
    if (
      !/^\d*\.?\d*$/.test(value) ||
      (value.split('.')[1]?.length || 0) > (pay?.decimals ?? 0)
    )
      return;
    setPercent(undefined);
    setInput(value);
  }
  function setPair(from: string, to?: string) {
    setPay(from);
    setReceive(to);
    setAmount('');
    setSlippage(undefined);
  }
  async function changeGas(next: ChainGas) {
    if (savingGas) return;
    setSavingGas(true);
    setGasError(false);
    try {
      await wallet.updateLastTimeGasSelection(chain.id, next);
      reloadGas();
    } catch {
      setGasError(true);
    } finally {
      setSavingGas(false);
    }
  }
  return {
    address,
    chain,
    pay,
    receive,
    amount,
    display,
    balance,
    insufficient,
    percent:
      percent ??
      (Number(balance) && amount
        ? Math.min(
            100,
            new BigNumber(amount).times(100).div(balance).toNumber()
          )
        : 0),
    setAmount,
    setPercent,
    canMax: !native || !!gasPrice,
    select(side: 'pay' | 'receive', id: string) {
      if (id === (side === 'pay' ? receiveId : payId)) {
        if (receiveId) setPair(receiveId, payId);
      } else if (side === 'pay') setPair(id, receiveId);
      else setPair(payId, id);
    },
    reverse: () => receiveId && setPair(receiveId, payId),
    loading: payQuery.isPending || (!!receiveId && receiveQuery.isPending),
    failed: payQuery.isError || receiveQuery.isError,
    retry: () => {
      payQuery.refetch();
      if (receiveId) receiveQuery.refetch();
    },
    slippage,
    setSlippage,
    gas,
    gasLevel,
    gasPrice,
    changeGas,
    savingGas,
    gasError: gasError || !!selection.error,
  };
}

export type SwapForm = ReturnType<typeof useSwapForm>;
