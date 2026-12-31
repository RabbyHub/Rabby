import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import BigNumber from 'bignumber.js';
import { CHAINS_ENUM, Chain } from '@/types/chain';
import { getDefaultSwapToTokenItem } from '@/constant/dex-swap';
import { wallet } from '@/ui/wallet';
import { createQueryKey } from '@/ui/query/queryKey';
import { tokenQueryOptions } from '@/ui/query/resources/token';
import { getChainDefaultToken } from '@/ui/utils/token';
import { amountAtPercent, parseAmount, SWAP_GAS, tokenBalance } from './quotes';

export function useSwapForm(address: string, chain: Chain) {
  const [payId, setPay] = useState(() => getChainDefaultToken(chain.enum).id);
  const [receiveId, setReceive] = useState(
    () => getDefaultSwapToTokenItem(chain.enum)?.id
  );
  const [input, setInput] = useState('');
  const [percent, setPercent] = useState<number>();
  const [slippage, setSlippage] = useState<string>();
  const chainServerId = chain.serverId;
  const payQuery = useQuery({
    ...tokenQueryOptions({ address, chainServerId, tokenId: payId }),
    refetchInterval: 30_000,
  });
  const receiveQuery = useQuery({
    ...tokenQueryOptions({ address, chainServerId, tokenId: receiveId }),
    refetchInterval: 30_000,
  });
  // Only native Max needs a reserve estimate before a quote exists.
  const native = payId === chain.nativeTokenAddress;
  const market = useQuery({
    enabled: native,
    queryKey: createQueryKey('swapGasMarket', { chainId: chainServerId }),
    queryFn: () => wallet.gasMarketV2({ chainId: chainServerId }),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });
  const gasPrice = market.data?.find((g) => g.level === SWAP_GAS.gasLevel)
    ?.price;
  const pay = payQuery.data;
  const receive = receiveQuery.data;
  const balance = tokenBalance(pay);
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
  };
}

export type SwapForm = ReturnType<typeof useSwapForm>;
