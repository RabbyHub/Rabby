import { useEffect, useMemo } from 'react';
import {
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useRequest } from 'ahooks';
import PQueue from 'p-queue';
import { useTranslation } from 'react-i18next';
import { EVENTS } from '@/constant';
import eventBus from '@/eventBus';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { wallet } from '@/ui/wallet';
import { supportRecordsQueryKey } from '../supportQueries';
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
const NO_OPTIONS: RecordOption[] = [];

/** An address can have used dozens of networks: not all are asked at once. */
const approvalQueue = new PQueue({ concurrency: 5 });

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
    const refresh = () =>
      void queryClient.invalidateQueries({
        queryKey: supportRecordsQueryKey(watched),
      });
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

/** What this wallet sent and signed, and what the service knows besides. */
export const useRecentRecords = (address: string) => {
  const { t } = useTranslation();
  const local = useQuery(localRecordsQueryOptions(address));
  const { data: indexed, loading, refresh } = useRequest(
    async () => {
      const since = Date.now() - WINDOW_MS;
      return {
        since,
        // Without it, what this wallet sent can still be picked.
        rows: await fetchRecentHistory(wallet.openapi, address, since).catch(
          () => null
        ),
      };
    },
    { refreshDeps: [address] }
  );
  const transactions = useMemo(
    () =>
      local.data &&
      indexed &&
      transactionOptions(
        local.data.local,
        indexed.rows ?? [],
        indexed.since,
        t
      ),
    [local.data, indexed, t]
  );
  const signatures = useMemo(
    () =>
      local.data &&
      indexed &&
      signatureOptions(local.data.signed, indexed.since, t),
    [local.data, indexed, t]
  );
  return {
    transactions,
    signatures,
    loading: local.isPending || loading,
    failed: local.isError,
    /** The list may miss transactions. */
    transactionsFailed: local.isError || indexed?.rows === null,
    retry: () => {
      void local.refetch();
      refresh();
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
