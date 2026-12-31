import React, { useEffect, useState } from 'react';
import { useMemoizedFn } from 'ahooks';
import { groupBy, uniqBy } from 'lodash';
import dayjs from 'dayjs';
import type BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { SwapItem } from '@rabby-wallet/rabby-api/dist/types';
import type { Chain } from '@/types/chain';
import type { SwapProgress } from './useSwapExecution';
import { DEX_WITH_WRAP } from '@/constant';
import { findChainByServerID } from '@/utils/chain';
import { wallet } from '@/ui/wallet';
import { createQueryKey } from '@/ui/query/queryKey';
import { TerminalDialog } from '@/ui/terminal/components/TerminalDialog';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { getTokenSymbol } from '@/ui/utils/token';
import { formatSwapAmount } from './quotes';
import { Skeleton } from './Skeleton';

/** Snapshot of the swap being submitted, taken before the form is cleared. */
export type SubmittedSwap = {
  createAt: number;
  dex: string;
  pay: { symbol: string; logo?: string; amount: BigNumber.Value };
  receive: { symbol: string; logo?: string; amount: BigNumber.Value };
};

type HistoryItem = SubmittedSwap & {
  chain: string;
  txId: string;
  status: string;
  settled: boolean;
};

const id = (item: SwapItem) => `${item.chain}:${item.tx_id.toLowerCase()}`;

function fromSwap(item: SwapItem): HistoryItem {
  // The SDK only declares Pending, Completed (decoding) and Finished.
  // Never infer a failed transaction from missing decoded amounts.
  const status: string = item.status;
  const settled =
    status === 'Finished' &&
    Number.isFinite(item.actual?.receive_token_amount) &&
    Number.isFinite(item.actual?.pay_token_amount);
  const amounts = settled && item.actual ? item.actual : item.quote;
  return {
    chain: item.chain,
    txId: item.tx_id,
    createAt: item.create_at * 1000,
    dex:
      DEX_WITH_WRAP[item.dex_id as keyof typeof DEX_WITH_WRAP]?.name ||
      item.dex_id,
    status,
    settled,
    pay: {
      symbol: getTokenSymbol(item.pay_token),
      logo: item.pay_token.logo_url,
      amount: amounts.pay_token_amount,
    },
    receive: {
      symbol: getTokenSymbol(item.receive_token),
      logo: item.receive_token.logo_url,
      amount: amounts.receive_token_amount,
    },
  };
}

function SwapIcon({
  network,
  large = false,
}: {
  network: string;
  large?: boolean;
}) {
  const chain = findChainByServerID(network);
  return (
    <span
      title={chain?.name || network}
      className={cn(
        'relative grid shrink-0 place-items-center rounded-full bg-term-card-bg-small',
        large ? 'size-40' : 'size-32'
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn('text-term-title-1', large ? 'size-20' : 'size-16')}
      >
        <path d="M1 6h14l-5-5" />
        <path d="M15 10H1l5 5" className="text-term-brand-default" />
      </svg>
      {chain?.logo && (
        <img
          src={chain.logo}
          alt={chain.name}
          className={cn(
            'absolute -right-4 -top-4 rounded-[4px]',
            large ? 'size-18' : 'size-14'
          )}
        />
      )}
    </span>
  );
}

function statusKey(item: HistoryItem) {
  if (item.status === 'Unknown')
    return 'page.terminal.security.signaturesPage.status.uncertain';
  if (item.status === 'Failed') return 'global.failed';
  if (item.status === 'Completed' || item.status === 'Finished')
    return 'page.swap.Completed';
  return 'page.swap.Pending';
}

function HistoryDetails({
  item,
  account,
  onClose,
}: {
  item: HistoryItem;
  account: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const chain = findChainByServerID(item.chain);
  const failed = item.status === 'Failed';
  const amounts = [
    [
      item.receive.logo,
      `+${formatSwapAmount(item.receive.amount)} ${item.receive.symbol}`,
    ],
    [item.pay.logo, `−${formatSwapAmount(item.pay.amount)} ${item.pay.symbol}`],
  ];
  return (
    <TerminalDialog
      title={t('page.terminal.assets.txDetailTitle')}
      className="rounded-term-card [&>div>header]:min-h-[76px] [&>div>header]:border-b-0 [&>div>header]:pl-20"
      header={
        <>
          <SwapIcon network={item.chain} large />
          <h2 className="m-0 mr-auto truncate text-term-body-16 font-bold text-term-title-1">
            {t('page.swap.title')}
          </h2>
        </>
      }
      onClose={onClose}
    >
      <div className="overflow-y-auto overscroll-contain px-20 pb-20">
        <div className="flex flex-col gap-10 rounded-term-card bg-term-card-bg-small px-16 py-14 font-medium tabular-nums">
          {!item.settled && (
            <span className="text-term-caption-1 text-term-text-foot">
              {t('page.swap.estimate')}
            </span>
          )}
          {amounts.map(([logo, text], index) => (
            <div
              key={index}
              className={cn(
                'flex items-center gap-10 break-all',
                !index && item.settled && 'text-term-green-default',
                failed && 'opacity-50'
              )}
            >
              {logo && (
                <img
                  src={logo}
                  alt=""
                  className="size-24 shrink-0 rounded-full"
                />
              )}
              {text}
            </div>
          ))}
        </div>
        <dl className="m-0 mt-20 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-12 gap-y-16 text-term-caption-2 text-term-text-body [&>dd]:m-0 [&>dd]:break-words [&>dd]:text-right [&>dd]:text-term-title-1">
          <dt>{t('page.terminal.assets.txStatus')}</dt>
          <dd>
            <span className={failed ? 'text-term-red-default' : undefined}>
              {t(statusKey(item))}
            </span>
          </dd>
          <dt>{t('page.terminal.assets.txTime')}</dt>
          <dd>{dayjs(item.createAt).format('YYYY-MM-DD HH:mm')}</dd>
          <dt>{t('page.terminal.assets.txHash')}</dt>
          <dd className="break-all font-mono">{item.txId}</dd>
          <dt>{t('page.terminal.assets.txNetwork')}</dt>
          <dd className="flex items-center justify-end gap-6">
            {chain?.logo && (
              <img src={chain.logo} alt="" className="size-16 rounded-[4px]" />
            )}
            {chain?.name || item.chain}
          </dd>
          <dt>{t('page.terminal.assets.txProtocol')}</dt>
          <dd>{item.dex}</dd>
          <dt>{t('page.terminal.assets.txInitiatingAddress')}</dt>
          <dd title={account} className="text-term-text-body">
            {ellipsis(account)}
          </dd>
        </dl>
      </div>
    </TerminalDialog>
  );
}

function HistoryRow({
  item,
  account,
  current,
}: {
  item: HistoryItem;
  account: string;
  current: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const failed = item.status === 'Failed';
  return (
    <li
      className={cn('group', current && 'rounded-term-element bg-term-brand-1')}
      aria-current={current || undefined}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex w-full cursor-pointer items-center gap-12 rounded-term-element px-8 text-left hover:bg-term-card-bg-large focus-visible:-outline-offset-2"
      >
        <span className={failed ? 'opacity-50' : undefined}>
          <SwapIcon network={item.chain} />
        </span>
        <span className="flex min-h-[60px] min-w-0 flex-1 items-center justify-between gap-12 border-b border-solid border-term-line py-10 text-term-caption-1 text-term-text-body group-last:border-b-0">
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-6 font-medium">
              <span
                className={cn(
                  'text-term-body-14 text-term-title-1',
                  failed && 'opacity-50'
                )}
              >
                {t('page.swap.title')}
              </span>
              {(!item.settled || current) && (
                <span
                  className={
                    failed ? 'text-term-red-default' : 'text-term-blue-default'
                  }
                >
                  {t(statusKey(item))}
                </span>
              )}
            </span>
            <span
              className={cn('mt-2 block truncate', failed && 'opacity-50')}
              title={item.dex}
            >
              {item.dex}
            </span>
          </span>
          <span
            className={cn(
              'min-w-0 max-w-[60%] text-right tabular-nums',
              failed && 'opacity-50'
            )}
          >
            {!item.settled && !failed && (
              <span className="text-term-text-foot">
                {t('page.swap.estimate')}
              </span>
            )}
            <span
              className={cn(
                'block truncate text-term-body-14 font-medium',
                item.settled ? 'text-term-green-default' : 'text-term-title-1'
              )}
            >
              +{formatSwapAmount(item.receive.amount)} {item.receive.symbol}
            </span>
            <span className="mt-2 block truncate">
              −{formatSwapAmount(item.pay.amount)} {item.pay.symbol}
            </span>
          </span>
        </span>
      </button>
      {open && (
        <HistoryDetails
          item={item}
          account={account}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

export function History({
  address,
  chain,
  progress,
  submitted,
  refreshBalance,
}: {
  address: string;
  chain: Chain;
  progress?: SwapProgress;
  submitted?: SubmittedSwap;
  refreshBalance: () => void;
}) {
  const { t, i18n } = useTranslation();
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
  const { refetch } = history;
  useEffect(() => {
    if (hash) refetch();
  }, [hash, settled, refetch]);
  const rows = uniqBy(
    history.data?.pages.flatMap((page) => page.history_list) ?? [],
    id
  ).sort(
    (a, b) =>
      Number(b.status === 'Pending') - Number(a.status === 'Pending') ||
      b.create_at - a.create_at
  );
  const localStatus =
    local.data === 'failed'
      ? 'Failed'
      : local.data === 'success'
      ? 'Completed'
      : undefined;
  const items = rows.map(fromSwap);
  const indexed =
    hash &&
    items.find(
      (item) =>
        item.chain === chain.serverId &&
        item.txId.toLowerCase() === hash.toLowerCase()
    );
  let current = indexed;
  // A receipt confirms execution, not the amounts in the original quote.
  if (
    indexed &&
    localStatus &&
    (indexed.status === 'Pending' || localStatus === 'Failed')
  ) {
    indexed.status = localStatus;
    indexed.settled = false;
  } else if (submitted && hash && !indexed) {
    current = {
      ...submitted,
      chain: chain.serverId,
      txId: hash,
      status:
        localStatus ??
        (progress?.status === 'uncertain' ? 'Unknown' : 'Pending'),
      settled: false,
    };
    items.unshift(current);
  }
  const date = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const groups = groupBy(items, (item) => date.format(item.createAt));
  return (
    <div className="flex flex-col gap-12">
      {progress && (
        <div
          role="status"
          className="grid gap-4 break-all text-term-caption-1 text-term-text-foot"
        >
          {progress.status === 'busy' &&
            t('page.terminal.security.signaturesPage.signingBusy')}
          {!hash && progress.hashes.length > 0 && (
            <>
              {t('page.terminal.trade.partialSwap')}
              {progress.hashes.map((id) => (
                <span key={id}>{id}</span>
              ))}
            </>
          )}
          {progress.status === 'submitting' &&
            t('page.terminal.security.signaturesPage.status.signing')}
          {progress.status === 'uncertain' &&
            t('page.terminal.security.signaturesPage.status.uncertain')}
          {progress.status === 'failed' && t('global.failed')}
          {hash && !indexed && (
            <span>
              {t(
                localStatus === 'Failed'
                  ? 'global.failed'
                  : localStatus === 'Completed'
                  ? 'page.swap.Completed'
                  : 'page.swap.Pending'
              )}{' '}
              · {chain.name} · {hash}
            </span>
          )}
        </div>
      )}
      {history.isPending && !items.length ? (
        <div
          aria-label={t('page.swap.swap-history')}
          aria-busy="true"
          className="flex flex-col gap-2"
        >
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-[52px] w-full" />
          ))}
        </div>
      ) : history.isError ? (
        <button
          type="button"
          className="self-start text-term-brand-default hover:underline"
          onClick={() => history.refetch()}
        >
          {t('global.tryAgain')}
        </button>
      ) : (
        !progress && !items.length && t('page.swap.no-transaction-records')
      )}
      <div className="max-h-[488px] overflow-y-auto overscroll-contain">
        {Object.entries(groups).map(([day, dayItems]) => (
          <section key={day} className="[&+section]:mt-12">
            <h3 className="m-0 text-term-caption-1 font-medium text-term-text-body">
              {day}
            </h3>
            <ul className="m-0 list-none p-0">
              {dayItems.map((item) => (
                <HistoryRow
                  key={`${item.chain}:${item.txId}`}
                  item={item}
                  account={address}
                  current={item === current}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {history.hasNextPage && (
        <button
          type="button"
          disabled={history.isFetching}
          onClick={() => history.fetchNextPage()}
          className="self-start text-term-brand-default hover:underline disabled:opacity-40"
        >
          {t('page.terminal.nav.more')}
        </button>
      )}
    </div>
  );
}
