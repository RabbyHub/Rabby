import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useRequest } from 'ahooks';
import PQueue from 'p-queue';
import { useTranslation } from 'react-i18next';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { wallet } from '@/ui/wallet';
import { approvalOptions, signatureOptions, transactionOptions } from '.';
import { fetchRecentHistory } from './recentHistory';

/** Transactions and signatures are offered for two days. */
const WINDOW_MS = 48 * 60 * 60 * 1000;

/** An address can have used dozens of networks: not all are asked at once. */
const approvalQueue = new PQueue({ concurrency: 5 });

/** What this wallet sent and signed, and what the service knows besides. */
export const useRecentRecords = (address: string) => {
  const { t } = useTranslation();
  const { data, loading, error, refresh } = useRequest(
    async () => {
      const since = Date.now() - WINDOW_MS;
      const [local, signed, indexed] = await Promise.all([
        wallet.getTransactionHistory(address),
        wallet.getSignTextHistory(address),
        // Without it, what this wallet sent can still be picked.
        fetchRecentHistory(wallet.openapi, address, since).catch(() => null),
      ]);
      return { local, signed, indexed, since };
    },
    { refreshDeps: [address] }
  );
  const transactions = useMemo(
    () =>
      data && transactionOptions(data.local, data.indexed ?? [], data.since, t),
    [data, t]
  );
  const signatures = useMemo(
    () => data && signatureOptions(data.signed, data.since, t),
    [data, t]
  );
  return {
    transactions,
    signatures,
    loading,
    failed: !!error,
    /** The list may miss transactions. */
    transactionsFailed: !!error || data?.indexed === null,
    retry: refresh,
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
