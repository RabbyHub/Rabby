import { useEffect, useMemo } from 'react';
import {
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import PQueue from 'p-queue';
import { useTranslation } from 'react-i18next';
import { EVENTS } from '@/constant';
import eventBus from '@/eventBus';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { wallet } from '@/ui/wallet';
import {
  supportHistoryQueryKey,
  supportRecordsQueryKey,
} from '../supportQueries';
import {
  approvalOptions,
  latestOptions,
  signatureOptions,
  transactionOptions,
} from '.';
import type { RecordOption } from '.';
import { fetchRecentHistory } from './recentHistory';

/** Transactions and signatures are offered for two days. */
const WINDOW_MS = 48 * 60 * 60 * 1000;
/** For this long the service's list is shown again without being asked for. */
const HISTORY_FRESH_MS = 60_000;
const NO_OPTIONS: RecordOption[] = [];

/**
 * An address can have used dozens of networks: they are asked as the
 * extension's own approvals page asks them, forty at a time.
 */
const approvalQueue = new PQueue({ concurrency: 40 });

/** What this wallet sent and signed. The wallet is asked, no service. */
const localRecordsQueryOptions = (address: string) =>
  queryOptions({
    queryKey: supportRecordsQueryKey(address),
    queryFn: async () => {
      const [local, signed] = await Promise.all([
        wallet.getTransactionHistory(address),
        wallet.getSignTextHistory(address),
      ]);
      return { local, signed };
    },
  });

/**
 * What the service knows of the address's last two days. It takes a while
 * to answer, so its answer is kept: the list opens with it, and asks again
 * only once it is a minute old.
 */
const indexedRecordsQueryOptions = (address: string) =>
  queryOptions({
    queryKey: supportHistoryQueryKey(address),
    queryFn: async () => {
      const since = Date.now() - WINDOW_MS;
      return {
        since,
        rows: await fetchRecentHistory(wallet.openapi, address, since),
      };
    },
    staleTime: HISTORY_FRESH_MS,
  });

/** Asks ahead of the list being opened, so that it has less to wait for. */
export const prefetchRecentRecords = (
  queryClient: QueryClient,
  address: string
) => void queryClient.prefetchQuery(indexedRecordsQueryOptions(address));

/**
 * The wallet's latest transaction and signature, read again whenever one of
 * its transactions is sent or changes. Nothing is asked while not enabled.
 */
export const useLatestRecords = (
  address: string | undefined,
  enabled: boolean
) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const watched = enabled ? address : undefined;
  const { data, dataUpdatedAt } = useQuery({
    ...localRecordsQueryOptions(watched ?? ''),
    enabled: Boolean(watched),
  });

  useEffect(() => {
    if (!watched) return;
    const refresh = () => {
      void queryClient.invalidateQueries({
        queryKey: supportRecordsQueryKey(watched),
      });
      // The service's list is asked again when it is next shown.
      void queryClient.invalidateQueries({
        queryKey: supportHistoryQueryKey(watched),
      });
    };
    eventBus.addEventListener(EVENTS.RELOAD_TX, refresh);
    eventBus.addEventListener(EVENTS.TX_SUBMITTING, refresh);
    return () => {
      eventBus.removeEventListener(EVENTS.RELOAD_TX, refresh);
      eventBus.removeEventListener(EVENTS.TX_SUBMITTING, refresh);
    };
  }, [watched, queryClient]);

  return useMemo(
    () =>
      data && watched
        ? latestOptions(data.local, data.signed, dataUpdatedAt, t)
        : NO_OPTIONS,
    [data, watched, dataUpdatedAt, t]
  );
};

/**
 * What this wallet sent and signed, and what the service knows besides.
 * The wallet's own is shown at once; the service's joins it when it comes.
 */
export const useRecentRecords = (address: string) => {
  const { t } = useTranslation();
  const local = useQuery(localRecordsQueryOptions(address));
  const indexed = useQuery(indexedRecordsQueryOptions(address));
  // Until the service has answered, the two days end where the wallet was
  // last read.
  const since = indexed.data?.since ?? local.dataUpdatedAt - WINDOW_MS;
  const rows = indexed.data?.rows;
  const transactions = useMemo(
    () =>
      local.data && transactionOptions(local.data.local, rows ?? [], since, t),
    [local.data, rows, since, t]
  );
  const signatures = useMemo(
    () => local.data && signatureOptions(local.data.signed, since, t),
    [local.data, since, t]
  );
  return {
    transactions,
    signatures,
    loading: local.isPending,
    /** The service has not answered yet: transactions may still be added. */
    loadingMore: indexed.isPending,
    failed: local.isError,
    /** The list may miss transactions. */
    transactionsFailed: local.isError || indexed.isError,
    retry: () => {
      if (local.isError) void local.refetch();
      if (indexed.isError) void indexed.refetch();
    },
  };
};

/** The address's token approvals, asked for on every network it has used. */
export const useApprovalRecords = (address: string) => {
  const { t } = useTranslation();
  const chains = useQuery(
    openapiQueryOptions('usedChainList', [address], { address })
  );
  const lists = useQueries({
    queries: (chains.data ?? []).map(({ id }) => ({
      ...openapiQueryOptions(
        'tokenAuthorizedList',
        [address, id, { restfulPrefix: 'v2' }],
        { address, chainId: id }
      ),
      queryFn: () =>
        approvalQueue.add(() =>
          wallet.openapi.tokenAuthorizedList(address, id, {
            restfulPrefix: 'v2',
          })
        ),
    })),
    combine: (results) => ({
      tokens: results.flatMap(({ data }) => data ?? []),
      loading: results.some(({ isPending }) => isPending),
      failed: results.some(({ isError }) => isError),
      retry: () =>
        results.forEach(({ isError, refetch }) => {
          if (isError) void refetch();
        }),
    }),
  });
  const approvals = useMemo(() => approvalOptions(lists.tokens, t), [
    lists.tokens,
    t,
  ]);
  return {
    approvals,
    loading: chains.isPending || lists.loading,
    /** Some network did not answer, so the list may miss approvals. */
    failed: chains.isError || lists.failed,
    retry: chains.isError ? () => void chains.refetch() : lists.retry,
  };
};
