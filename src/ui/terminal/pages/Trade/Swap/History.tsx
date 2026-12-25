import React, { useEffect, useState } from 'react';
import { useMemoizedFn } from 'ahooks';
import type { Chain } from '@/types/chain';
import type { SwapProgress } from './useSwapExecution';
import { useTranslation } from 'react-i18next';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { uniqBy } from 'lodash';
import type { SwapItem } from '@rabby-wallet/rabby-api/dist/types';
import { DEX_WITH_WRAP } from '@/constant';
import { findChain } from '@/utils/chain';
import { wallet } from '@/ui/wallet';
import { createQueryKey } from '@/ui/query/queryKey';
import { TerminalDialog } from '@/ui/terminal/components/TerminalDialog';
import { getTokenSymbol } from '@/ui/utils/token';
import { formatTokenAmount } from '@/ui/utils/number';
import { Skeleton } from './Skeleton';

const id = (item: SwapItem) => `${item.chain}:${item.tx_id.toLowerCase()}`;
const time = (item: SwapItem) => new Date(item.create_at * 1000);
const group = (item: SwapItem) =>
  item.status === 'Pending' ? 'Pending' : time(item).toLocaleDateString();
function summary(item: SwapItem) {
  const amounts =
    item.status === 'Finished' && item.actual ? item.actual : item.quote;
  return `${formatTokenAmount(amounts.pay_token_amount, 8)} ${getTokenSymbol(
    item.pay_token
  )} → ${formatTokenAmount(amounts.receive_token_amount, 8)} ${getTokenSymbol(
    item.receive_token
  )}`;
}

export function History({
  address,
  chain,
  progress,
  refreshBalance,
}: {
  address: string;
  chain: Chain;
  progress?: SwapProgress;
  refreshBalance: () => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string>();
  const hash = progress?.hash;
  const chainId = chain.id;
  const local = useQuery({
    queryKey: createQueryKey(
      'terminalSwapReceipt',
      { address, chainId },
      { hash }
    ),
    enabled: !!hash,
    queryFn: async () => {
      if (!hash) throw new Error('Missing swap hash');
      const record = await wallet.getRecentTxHistory(
        address,
        hash,
        chainId,
        'swap'
      );
      return record?.status ?? null;
    },
    refetchInterval: (q) => (q.state.data === 'pending' ? 3000 : false),
  });
  const settled = local.data === 'success' || local.data === 'failed';
  const updateBalance = useMemoizedFn(refreshBalance);
  useEffect(() => {
    if (settled) updateBalance();
  }, [settled, updateBalance]);
  const history = useInfiniteQuery({
    queryKey: createQueryKey('terminalSwapHistory', { address }),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      wallet.openapi.getSwapTradeList({
        user_addr: address,
        start: String(pageParam),
        limit: '20',
      }),
    getNextPageParam: (last, _, start) =>
      last.history_list.length && start + 20 < last.total_cnt
        ? start + 20
        : undefined,
    refetchInterval: (query) =>
      (hash && !settled) ||
      query.state.data?.pages.some((page) =>
        page.history_list.some((item) => item.status !== 'Finished')
      )
        ? 5000
        : false,
  });
  const rows = uniqBy(
    history.data?.pages.flatMap((page) => page.history_list) ?? [],
    id
  ).sort(
    (a, b) =>
      Number(b.status === 'Pending') - Number(a.status === 'Pending') ||
      b.create_at - a.create_at
  );
  const detail = rows.find((row) => id(row) === selected);
  const status = (item: SwapItem) =>
    t(
      item.status === 'Pending'
        ? 'page.swap.Pending'
        : item.status === 'Completed'
        ? 'page.swap.completedTip'
        : 'page.swap.Completed'
    );
  const { refetch } = history;
  useEffect(() => {
    if (hash) refetch();
  }, [hash, settled, refetch]);
  const showHash =
    hash &&
    !rows.some((row) => id(row) === `${chain.serverId}:${hash.toLowerCase()}`);
  return (
    <div className="mt-16 max-h-[530px] overflow-y-auto">
      {progress && (
        <div
          role="status"
          className="mb-12 grid gap-4 break-all text-term-text-body"
        >
          {progress.status === 'submitting' &&
            t('page.terminal.security.signaturesPage.status.signing')}
          {progress.status === 'uncertain' &&
            t('page.terminal.security.signaturesPage.status.uncertain')}
          {progress.status === 'failed' && t('global.failed')}
          {progress.hashes
            .filter((h) => h !== hash)
            .map((h) => (
              <span key={h}>
                {t('page.swap.approve')}: {h}
              </span>
            ))}
          {showHash && (
            <span>
              {t(
                local.data === 'failed'
                  ? 'global.failed'
                  : local.data === 'success'
                  ? 'page.swap.Completed'
                  : 'page.swap.Pending'
              )}{' '}
              · {chain.name} · {hash}
            </span>
          )}
        </div>
      )}
      {history.isPending ? (
        <Skeleton />
      ) : history.isError ? (
        <button onClick={() => history.refetch()}>
          {t('global.tryAgain')}
        </button>
      ) : (
        !progress && !rows.length && t('page.swap.no-transaction-records')
      )}
      {rows.map((item, index) => (
        <React.Fragment key={id(item)}>
          {(!index || group(item) !== group(rows[index - 1])) && (
            <h3 className="py-8 text-term-text-foot">
              {item.status === 'Pending' ? t('page.swap.Pending') : group(item)}
            </h3>
          )}
          <button
            className="flex min-h-[52px] w-full items-center gap-12 rounded-term-element px-12 text-left hover:bg-term-card-bg-large"
            onClick={() => setSelected(id(item))}
          >
            <img
              className="h-28 w-28 rounded-full"
              src={item.pay_token.logo_url}
              alt=""
            />
            <span className="truncate">{summary(item)}</span>
            <span className="ml-auto shrink-0 text-term-text-foot">
              {time(item).toLocaleTimeString()}
            </span>
          </button>
        </React.Fragment>
      ))}
      {history.hasNextPage && (
        <button
          disabled={history.isFetching}
          onClick={() => history.fetchNextPage()}
          className="w-full p-12 text-term-brand-default"
        >
          {t('page.terminal.nav.more')}
        </button>
      )}
      {detail && (
        <TerminalDialog
          title={t('page.swap.swap-history')}
          onClose={() => setSelected(undefined)}
        >
          <div className="grid gap-16 break-all p-20 text-term-text-body">
            <strong className="text-term-title-20 text-term-title-1">
              {summary(detail)}
            </strong>
            <span>
              {status(detail)} · {time(detail).toLocaleString()}
            </span>
            <span>
              {findChain({ serverId: detail.chain })?.name || detail.chain} ·{' '}
              {DEX_WITH_WRAP[detail.dex_id as keyof typeof DEX_WITH_WRAP]
                ?.name || detail.dex_id}
            </span>
            <span>
              {t('page.swap.from')}: {address}
            </span>
            <span>{detail.tx_id}</span>
          </div>
        </TerminalDialog>
      )}
    </div>
  );
}
