import type { Account } from '@/background/service/preference';
import { UI_TYPE } from '@/constant/ui';
import { useWhitelistStore } from '@/ui/state/whitelist';
import { useWallet } from '@/ui/utils';
import { filterMyAccounts, isSupportDBAccount } from '@/utils/account';
import { findChain } from '@/utils/chain';
import {
  isHiddenByScamFilter,
  markGasDepositTxs,
  transformToHistory,
} from '@/utils/history';
import { useInfiniteScroll, useRequest } from 'ahooks';
import { useLiveQuery } from 'dexie-react-hooks';
import { last, sortBy } from 'lodash';
import { useCallback, useMemo, useState } from 'react';
import { historyDbService } from '../services/historyDbService';
import { TxHistoryItemRow } from '../schema/history';

export type TxHistoryItemWithGasDeposit = TxHistoryItemRow & {
  isGasDeposit?: boolean;
};

export const useSyncDbHistory = (options: { account?: Account | null }) => {
  const wallet = useWallet();
  const isSupportAccount = isSupportDBAccount(options.account);

  return useRequest(
    async () => {
      const { account } = options;
      if (
        !account?.address ||
        !isSupportAccount ||
        !(UI_TYPE.isDesktop || UI_TYPE.isPop)
      ) {
        return;
      }
      return historyDbService.sync({
        openapi: wallet.openapi,
        address: account.address,
      });
    },
    {
      refreshDeps: [options.account?.address, isSupportAccount],
      cacheKey: `syncHistory-${options.account?.address}-${isSupportAccount}`,
      staleTime: 10 * 1000,
    }
  );
};

const PAGE_COUNT = 20;
const DB_PAGE_COUNT = 50;

const useTrustedSigners = (enabled: boolean) => {
  const wallet = useWallet();
  // Small txs from the whitelist or the user's own addresses are not spam.
  const whitelist = useWhitelistStore((state) => state.whitelists);
  const { data: myAddresses } = useRequest(
    async () => {
      const accounts = await wallet.getAllVisibleAccountsArray();
      return accounts
        .filter((item) => filterMyAccounts(item).isMyImported)
        .map((item) => item.address);
    },
    { ready: enabled }
  );
  return useMemo(
    () =>
      new Set(
        [...whitelist, ...(myAddresses || [])].map((item) => item.toLowerCase())
      ),
    [whitelist, myAddresses]
  );
};

const useLocalHistory = ({
  address,
  isFilterScam,
  trustedSigners,
  serverChainId,
  tokenId,
  pageSize = DB_PAGE_COUNT,
}: {
  address?: string;
  isFilterScam?: boolean;
  trustedSigners: ReadonlySet<string>;
  serverChainId?: string;
  tokenId?: string;
  pageSize?: number;
}) => {
  // Keyed so a new account or filter starts again from the first page
  // without an effect.
  const dbQueryKey = [
    address?.toLowerCase() || '',
    isFilterScam ? 'noScam' : '',
    serverChainId || '',
    tokenId?.toLowerCase() || '',
  ].join(':');
  const [dbLimitState, setDbLimitState] = useState({
    key: dbQueryKey,
    limit: pageSize,
  });
  const dbLimit =
    dbLimitState.key === dbQueryKey ? dbLimitState.limit : pageSize;

  const page = useLiveQuery(async () => {
    const rows = address
      ? await historyDbService.queryRecent({
          address,
          isFilterScam,
          trustedSigners,
          serverChainId,
          tokenId,
          limit: dbLimit,
        })
      : [];
    return { key: dbQueryKey, rows };
  }, [
    dbQueryKey,
    address,
    isFilterScam,
    trustedSigners,
    serverChainId,
    tokenId,
    dbLimit,
  ]);

  // Dexie keeps the previous result while subscribing to a new query.
  const rows = page?.key === dbQueryKey ? page.rows : undefined;
  const count = rows?.length ?? 0;
  const loadMore = useCallback(() => {
    // queryRecent includes all transactions in the last second of a page.
    if (count >= dbLimit) {
      setDbLimitState({ key: dbQueryKey, limit: count + pageSize });
    }
  }, [dbQueryKey, dbLimit, count, pageSize]);

  return { rows, loadMore, noMore: count < dbLimit };
};

export const useQueryDbHistory = (options: {
  account?: Account | null;
  isFilterScam?: boolean;
  serverChainId?: string;
}) => {
  const { account, isFilterScam, serverChainId } = options;
  const wallet = useWallet();
  const { loading: isSyncing } = useSyncDbHistory({ account });
  const isSupportAccount = isSupportDBAccount(account);
  const trustedSigners = useTrustedSigners(!!isFilterScam);
  const local = useLocalHistory({
    address: isSupportAccount ? account?.address : undefined,
    isFilterScam,
    trustedSigners,
    serverChainId,
  });

  const apiQueryKey = [
    account?.address?.toLowerCase() || '',
    serverChainId || '',
  ].join(':');

  const {
    data: apiHistory,
    loading: isLoadingApiHistory,
    loadingMore,
    loadMore,
    noMore,
  } = useInfiniteScroll(
    async (currentData) => {
      const address = account?.address;
      if (!address || isSupportAccount) {
        return {
          queryKey: apiQueryKey,
          last: undefined,
          list: [],
          pageSize: 0,
        };
      }

      const startTime =
        currentData?.queryKey === apiQueryKey ? currentData.last || 0 : 0;
      const res = await wallet.openapi.listTxHistory({
        id: address,
        start_time: startTime,
        page_count: PAGE_COUNT,
        chain_id: serverChainId,
      });
      const list = sortBy(
        transformToHistory({ data: res, address }),
        (item) => -item.time_at
      );

      return {
        queryKey: apiQueryKey,
        last: last(list)?.time_at,
        list,
        pageSize: res.history_list.length,
      };
    },
    {
      manual: !account?.address || isSupportAccount,
      reloadDeps: [apiQueryKey, account?.type, isSupportAccount],
      isNoMore: (data) => {
        return !data?.last || data.pageSize < PAGE_COUNT;
      },
    }
  );

  const list = useMemo(() => {
    const data =
      apiHistory?.queryKey === apiQueryKey ? apiHistory.list || [] : [];
    return data.filter((item) => {
      let flag = true;
      if (isFilterScam) {
        flag = !isHiddenByScamFilter(item, trustedSigners);
      }
      if (serverChainId) {
        flag = flag && item.chain === serverChainId;
      }
      return flag;
    });
  }, [apiHistory, apiQueryKey, isFilterScam, trustedSigners, serverChainId]);

  const data = useHistoryWithGasDeposits(
    account?.address,
    isSupportAccount ? local.rows : list
  );
  return {
    data,
    loading: !isSupportAccount
      ? isLoadingApiHistory
      : isSyncing || local.rows === undefined,
    loadingMore: !isSupportAccount && loadingMore,
    loadMore: isSupportAccount ? local.loadMore : loadMore,
    noMore: isSupportAccount ? local.noMore : noMore,
  };
};

// Token details only read what the wallet has already synced, even for
// accounts where the main history view would fall back to the API.
export const useLocalTokenHistory = (
  address: string | undefined,
  token: { chain: string; id: string }
) => {
  const trustedSigners = useTrustedSigners(true);
  const { rows, loadMore, noMore } = useLocalHistory({
    address: token.chain && token.id ? address : undefined,
    serverChainId: token.chain,
    tokenId: token.id,
    isFilterScam: true,
    trustedSigners,
    pageSize: 10,
  });
  const data = useHistoryWithGasDeposits(address, rows);
  return { data, loading: rows === undefined, loadMore, noMore };
};

function useHistoryWithGasDeposits(
  address: string | undefined,
  result?: TxHistoryItemRow[]
) {
  const wallet = useWallet();
  // A new gas deposit tx is in the local tx store before it reaches history,
  // and lands at the top once it does, so refetching when the newest item
  // changes is enough.
  const newestKey = result?.[0] ? `${result[0].chain}:${result[0].id}` : '';
  const { data: gasDepositTxKeys } = useRequest(
    () =>
      wallet
        .getGasDepositTxKeys()
        .then((keys) => new Set(keys))
        .catch(() => new Set<string>()),
    {
      ready: !!newestKey,
      refreshDeps: [address, newestKey],
    }
  );

  return useMemo<TxHistoryItemWithGasDeposit[]>(
    () =>
      markGasDepositTxs(
        result ?? [],
        gasDepositTxKeys,
        (serverId) => findChain({ serverId })?.id
      ),
    [gasDepositTxKeys, result]
  );
}
