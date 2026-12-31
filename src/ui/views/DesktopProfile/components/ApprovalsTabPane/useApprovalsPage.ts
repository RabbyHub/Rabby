/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useState, useRef, useMemo, useLayoutEffect } from 'react';

import PQueue from 'p-queue';

import { useRabbySelector } from '@/ui/store';
import { useWallet } from '@/ui/utils';
import { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import {
  ApprovalItem,
  AssetApprovalItem,
  AssetApprovalSpender,
  ContractApprovalItem,
  NftApprovalItem,
  TokenApprovalItem,
} from '@/utils/approval';
import {
  ApprovalsData,
  fetchApprovalsOnChains,
} from '@/ui/utils/approvals/fetchApprovals';

import { groupBy, sortBy, flatten, debounce } from 'lodash';
import useSyncStaleValue from '@/ui/hooks/useDebounceValue';
import { HandleClickTableRow } from './components/Table';
import {
  dedupeSelectedRows,
  encodeRevokeItemIndex,
  isSelectedAllAssetApprovals,
  isSelectedAllContract,
} from './utils';
import {
  findIndexRevokeList,
  toRevokeItem,
} from '@/ui/utils/approvals/approvalItem';
import { summarizeRevoke } from '@/utils/approve';
import { Chain, CHAINS_ENUM } from '@/types/chain';
import { findChainByServerID } from '@/utils/chain';
import { useRequest } from 'ahooks';

/**
 * The table gets the window height minus the page chrome above it (200px) and
 * the sticky revoke footer below it (148px).
 */
function getYValue() {
  return window.innerHeight - 200 - 148;
}

export function useTableScrollableHeight() {
  const [yValue, setYValue] = useState(getYValue);

  useLayoutEffect(() => {
    const listener = debounce(() => {
      setYValue(getYValue());
    }, 500);

    window.addEventListener('resize', listener);

    return () => {
      window.removeEventListener('resize', listener);
    };
  }, []);

  return {
    yValue,
  };
}

const FILTER_TYPES = {
  contract: 'By Contracts',
  assets: 'By Assets',
} as const;

function sortTokenOrNFTApprovalsSpenderList(
  item: Record<string, TokenApprovalItem> | Record<string, NftApprovalItem>
) {
  Object.keys(item).forEach((t) => {
    item[t].list
      .sort((a, b) => b.value - a.value)
      .sort((a, b) => {
        const numMap: Record<string, number> = {
          safe: 1,
          warning: 10,
          danger: 100,
        };
        return numMap[b.risk_level] - numMap[a.risk_level];
      });
  });
}

export function useApprovalsPage(options?: { chain?: CHAINS_ENUM }) {
  const wallet = useWallet();

  const account = useRabbySelector((state) => state.account.currentAccount);

  const [filterType, setFilterType] =
    useState<keyof typeof FILTER_TYPES>('contract');

  const [skContracts, setSKContracts] = useState('');
  const [skAssets, setSKAssets] = useState('');

  const setSearchKw = useMemo(
    () => (filterType === 'contract' ? setSKContracts : setSKAssets),
    [filterType]
  );
  const searchKw = useMemo(
    () => (filterType === 'contract' ? skContracts : skAssets),
    [filterType, skContracts, skAssets]
  );

  const debouncedSearchKw = useSyncStaleValue(searchKw, 250);

  const queueRef = useRef(new PQueue({ concurrency: 40 }));

  const [isLoadingOnAsyncFn, setIsLoadingOnAsyncFn] = useState(false);
  const [approvalsData, setApprovalsData] = useState<ApprovalsData>({
    contractMap: {},
    tokenMap: {},
    nftMap: {},
  });
  const {
    loading: loadingMaybeWrong,
    error,
    run: loadApprovals,
  } = useRequest(
    async () => {
      setIsLoadingOnAsyncFn(true);

      const openapiClient = wallet.openapi;

      const userAddress = account!.address;
      const usedChainList = await openapiClient.usedChainList(userAddress);
      await queueRef.current.clear();

      const nextApprovalsData = await fetchApprovalsOnChains({
        openapi: openapiClient,
        address: userAddress,
        chains: usedChainList,
        queue: queueRef.current,
        displayFallbacks: true,
      });

      sortTokenOrNFTApprovalsSpenderList(nextApprovalsData.tokenMap);
      sortTokenOrNFTApprovalsSpenderList(nextApprovalsData.nftMap);

      setIsLoadingOnAsyncFn(false);

      setApprovalsData(nextApprovalsData);

      return [
        nextApprovalsData.contractMap,
        nextApprovalsData.tokenMap,
        nextApprovalsData.nftMap,
      ];
    },
    { manual: true }
  );

  const isLoading = isLoadingOnAsyncFn && loadingMaybeWrong;

  if (error) {
    console.log('error', error);
  }

  const sortedContractList: ContractApprovalItem[] = useMemo(() => {
    if (approvalsData.contractMap) {
      const contractMapArr = Object.values(approvalsData.contractMap);
      const l = contractMapArr.length;
      const dangerList: ContractApprovalItem[] = [];
      const warnList: ContractApprovalItem[] = [];
      const safeList: ContractApprovalItem[] = [];
      const numMap: Record<string, string> = {
        safe: 'safe',
        warning: 'warning',
        danger: 'danger',
      };
      for (let i = 0; i < l; i++) {
        const item = contractMapArr[i];
        if (item.risk_level === numMap.warning) {
          warnList.push(item);
        } else if (item.risk_level === numMap.danger) {
          dangerList.push(item);
        } else {
          safeList.push(item);
        }
      }

      const groupedSafeList = groupBy(safeList, (item) => item.chain);
      const sorted = sortBy(Object.values(groupedSafeList), 'length');
      const sortedList = sorted.map((e) =>
        sortBy(e, (a) => a.list.length).reverse()
      );
      const list = [
        ...dangerList,
        ...warnList,
        ...flatten(sortedList.reverse()),
      ];

      // filter chain
      if (options?.chain) {
        return list.filter(
          (e) =>
            findChainByServerID(e.chain as Chain['serverId'])?.enum ===
            options.chain
        );
      }

      return list;
    }
    return [];
  }, [approvalsData.contractMap, options?.chain]);

  const sortedAssetsList = useMemo(() => {
    const assetsList = [
      ...flatten(
        Object.values(approvalsData.tokenMap || {}).map(
          (item: TokenApprovalItem) => item.list
        )
      ),
      ...flatten(
        Object.values(approvalsData.nftMap || {}).map((item) => item.list)
      ),
    ] as AssetApprovalItem['list'][number][];

    // filter chain
    if (options?.chain) {
      return assetsList.filter(
        (e) =>
          findChainByServerID(e.$assetParent?.chain as Chain['serverId'])
            ?.enum === options.chain
      );
    }
    return assetsList;
    // return [...dangerList, ...warnList, ...flatten(sortedList.reverse())];
  }, [approvalsData.tokenMap, approvalsData.nftMap, options?.chain]);

  const { displaySortedContractList, displaySortedAssetsList } = useMemo(() => {
    if (!debouncedSearchKw || debouncedSearchKw.trim() === '') {
      return {
        displaySortedContractList: sortedContractList,
        displaySortedAssetsList: sortedAssetsList,
      };
    }

    const keywords = debouncedSearchKw.toLowerCase();
    return {
      displaySortedContractList: sortedContractList.filter((e) => {
        return [e.id, e.risk_alert || '', e.name, e.id, e.chain].some((i) =>
          i.toLowerCase().includes(keywords)
        );
      }),
      displaySortedAssetsList: sortedAssetsList.filter((e) => {
        return [
          e.id,
          e.risk_alert || '',
          e.$assetParent?.name,
          e.id,
          e.$assetParent?.chain,
        ].some((i) => i?.toLowerCase().includes(keywords));
      }),
    };
  }, [sortedContractList, sortedAssetsList, debouncedSearchKw]);

  return {
    isLoading,
    loadApprovals,
    searchKw,
    setSearchKw,

    filterType,
    setFilterType,

    account,
    contractEmptyStatus: useMemo(() => {
      if (!sortedContractList.length) return 'none' as const;

      if (!displaySortedContractList.length) return 'no-matched' as const;

      return false as const;
    }, [sortedContractList, displaySortedContractList]),
    displaySortedContractList,
    assetEmptyStatus: useMemo(() => {
      if (!sortedAssetsList.length) return 'none' as const;

      if (!displaySortedAssetsList.length) return 'no-matched' as const;

      return false as const;
    }, [sortedAssetsList, displaySortedAssetsList]),
    displaySortedAssetsList,
  };
}

export type IHandleChangeSelectedSpenders<T extends ApprovalItem> = (ctx: {
  approvalItem: T;
  selectedRevokeItems: ApprovalSpenderItemToBeRevoked[];
}) => any;
export function useSelectSpendersToRevoke({
  filterType,
  displaySortedContractList,
  displaySortedAssetsList,
}: {
  filterType: keyof typeof FILTER_TYPES;
  displaySortedContractList: ContractApprovalItem[];
  displaySortedAssetsList: AssetApprovalSpender[];
}) {
  const [assetRevokeList, setAssetRevokeList] = React.useState<
    ApprovalSpenderItemToBeRevoked[]
  >([]);
  const handleClickAssetRow: HandleClickTableRow<AssetApprovalSpender> =
    React.useCallback(
      (ctx) => {
        const record = ctx.record;
        const index = findIndexRevokeList(assetRevokeList, {
          item: record.$assetContract!,
          spenderHost: record.$assetToken!,
          assetApprovalSpender: record,
        });
        if (index > -1) {
          setAssetRevokeList((prev) => prev.filter((item, i) => i !== index));
        } else {
          const revokeItem = toRevokeItem(
            record.$assetContract!,
            record.$assetToken!,
            record
          );
          if (revokeItem) {
            setAssetRevokeList((prev) => [...prev, revokeItem]);
          }
        }
      },
      [assetRevokeList]
    );

  const assetSelectResult = useMemo(() => {
    return isSelectedAllAssetApprovals(
      displaySortedAssetsList,
      assetRevokeList
    );
  }, [displaySortedAssetsList, assetRevokeList]);

  const toggleAllAssetRevoke = React.useCallback(
    (list: AssetApprovalSpender[]) => {
      if (assetSelectResult.isSelectedAll) {
        setAssetRevokeList([]);
      } else {
        const revokeList = list.map((record) =>
          toRevokeItem(record.$assetContract!, record.$assetToken!, record)
        );
        setAssetRevokeList(
          dedupeSelectedRows(
            revokeList.filter(Boolean) as ApprovalSpenderItemToBeRevoked[]
          )
        );
      }
    },
    [assetSelectResult.isSelectedAll]
  );

  const [contractRevokeMap, setContractRevokeMap] = React.useState<
    Record<string, ApprovalSpenderItemToBeRevoked[]>
  >({});
  const contractRevokeList = useMemo(() => {
    return Object.values(contractRevokeMap).flat();
  }, [contractRevokeMap]);

  const currentRevokeList = useMemo(() => {
    return filterType === 'contract'
      ? contractRevokeList
      : filterType === 'assets'
        ? assetRevokeList
        : [];
  }, [contractRevokeList, assetRevokeList, filterType]);

  const contractSelectResult = useMemo(() => {
    return isSelectedAllContract(displaySortedContractList, contractRevokeList);
  }, [displaySortedContractList, contractRevokeList]);

  const clearRevoke = React.useCallback(() => {
    setContractRevokeMap({});
    setAssetRevokeList([]);
  }, []);

  const patchContractRevokeMap = React.useCallback(
    (key: string, list: ApprovalSpenderItemToBeRevoked[]) => {
      setContractRevokeMap((prev) => ({
        ...prev,
        [key]: list,
      }));
    },
    [setContractRevokeMap]
  );

  const onChangeSelectedContractSpenders: IHandleChangeSelectedSpenders<ContractApprovalItem> =
    React.useCallback((ctx) => {
      const selectedItemKey = encodeRevokeItemIndex(ctx.approvalItem);

      setContractRevokeMap((prev) => ({
        ...prev,
        [selectedItemKey]: ctx.selectedRevokeItems,
      }));
    }, []);

  const toggleAllContractRevoke = React.useCallback(
    (list: ContractApprovalItem[]) => {
      if (contractSelectResult.isSelectedAll) {
        setContractRevokeMap({});
      } else {
        const nextContractRevokeMap: Record<
          string,
          ApprovalSpenderItemToBeRevoked[]
        > = {};
        list.forEach((record) => {
          const key = encodeRevokeItemIndex(record);
          nextContractRevokeMap[key] = dedupeSelectedRows(
            record.list
              .map((contract) => {
                return toRevokeItem(record, contract, true);
              })
              .filter(Boolean) as ApprovalSpenderItemToBeRevoked[]
          );
        });
        setContractRevokeMap(nextContractRevokeMap);
      }
    },
    [contractSelectResult.isSelectedAll]
  );

  const revokeSummary = useMemo(() => {
    const summary = summarizeRevoke(currentRevokeList);

    return {
      currentRevokeList,
      ...summary,
    };
  }, [currentRevokeList]);

  return {
    handleClickAssetRow,
    contractRevokeMap,
    contractRevokeList,
    contractSelectResult,
    assetRevokeList,
    assetSelectResult,
    revokeSummary,
    clearRevoke,
    patchContractRevokeMap,
    onChangeSelectedContractSpenders,
    toggleAllAssetRevoke,
    toggleAllContractRevoke,
  };
}
