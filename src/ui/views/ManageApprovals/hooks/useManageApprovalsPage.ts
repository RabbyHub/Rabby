import React from 'react';
import { useRequest } from 'ahooks';
import PQueue from 'p-queue';
import { flatten, groupBy, sortBy } from 'lodash';

import { useWallet } from '@/ui/utils';
import type { Account } from '@/background/service/preference';
import {
  ApprovalItem,
  AssetApprovalItem,
  AssetApprovalSpender,
  ContractApprovalItem,
  NftApprovalItem,
  TokenApprovalItem,
  RiskNumMap,
} from '@/utils/approval';
import { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import { summarizeRevoke } from '@/utils/approve';
import { getAddressScanLink } from '@/utils';
import { obj2query } from '@/ui/utils/url';
import { findChainByServerID } from '@/utils/chain';
import { useBatchRevoke } from '../../ManageBatchApprovals/hooks/useBatchRevoke';
import type { NFTApproval, Spender } from '@/background/service/openapi';
import { checkCompareContractItem } from '../../DesktopProfile/components/ApprovalsTabPane/utils';
import { getAbiType, toRevokeItem } from '@/ui/utils/approvals/approvalItem';
import {
  ApprovalsData,
  fetchApprovalsOnChains,
} from '@/ui/utils/approvals/fetchApprovals';

export const FILTER_TYPES = {
  contract: 'contract',
  assets: 'assets',
  EIP7702: 'EIP7702',
} as const;

type ApprovalProcessType = 'contract' | 'assets';
type RevokeItemDict = Record<string, ApprovalSpenderItemToBeRevoked>;

const EMPTY_APPROVALS_DATA: ApprovalsData = {
  contractMap: {},
  tokenMap: {},
  nftMap: {},
};

function sortTokenOrNFTApprovalsSpenderList(
  approval: TokenApprovalItem | NftApprovalItem
) {
  approval.list = approval.list.sort((left, right) => {
    const riskComparison =
      RiskNumMap[right.risk_level as keyof typeof RiskNumMap] -
      RiskNumMap[left.risk_level as keyof typeof RiskNumMap];
    if (riskComparison !== 0) {
      return riskComparison;
    }

    return right.value - left.value;
  });
}

function getAssetApprovalTime(approval: AssetApprovalItem) {
  return approval.list.reduce(
    (latestApproveTime, spender) =>
      Math.max(latestApproveTime, spender.last_approve_at || 0),
    approval.$riskAboutValues.last_approve_at || 0
  );
}

function sortByApprovalTimeDesc<T extends ApprovalItem>(left: T, right: T) {
  const leftApprovalTime =
    left.type === 'contract'
      ? left.$riskAboutValues.last_approve_at || 0
      : getAssetApprovalTime(left);
  const rightApprovalTime =
    right.type === 'contract'
      ? right.$riskAboutValues.last_approve_at || 0
      : getAssetApprovalTime(right);

  return rightApprovalTime - leftApprovalTime;
}

function sortAssetApproval<T extends ApprovalItem>(approvals: T[]) {
  const dangerList: T[] = [];
  const warningList: T[] = [];
  const safeList: T[] = [];

  approvals.forEach((item) => {
    if (item.risk_level === 'danger') {
      dangerList.push(item);
      return;
    }
    if (item.risk_level === 'warning') {
      warningList.push(item);
      return;
    }
    safeList.push(item);
  });

  const groupedSafeList = groupBy(safeList, (item) => item.chain);
  const sortedSafeGroups = sortBy(
    Object.values(groupedSafeList),
    'length'
  ).map((items) => sortBy(items, (item) => item.list.length).reverse());

  return {
    finalList: [
      ...dangerList,
      ...warningList,
      ...flatten(sortedSafeGroups.reverse()),
    ].sort(sortByApprovalTimeDesc),
  };
}

function sortContractApprovalTimeWithRiskFirst(
  left: ContractApprovalItem,
  right: ContractApprovalItem
) {
  const checkResult = checkCompareContractItem(
    left,
    right,
    { field: 'last_approve_at', order: 'descend' },
    'contractApprovalTime'
  );

  if (checkResult.shouldEarlyReturn) {
    return -checkResult.keepRiskFirstReturnValue;
  }

  return (
    (right.$riskAboutValues.last_approve_at || 0) -
    (left.$riskAboutValues.last_approve_at || 0)
  );
}

function encodeApprovalKey(approvalItem: ApprovalItem) {
  return `${approvalItem.type}-${approvalItem.chain}-${approvalItem.id}`;
}

function makeApprovalIndexURLBase(approval: ApprovalItem) {
  return `approval://${encodeApprovalKey(approval)}`;
}

export function encodeApprovalSpenderKey<T extends ApprovalItem>(
  approval: T,
  spenderHost: T['list'][number],
  assetApprovalSpenderOrIsContractItem?: AssetApprovalSpender | true
) {
  const approvalIndexBase = makeApprovalIndexURLBase(approval);

  if (approval.type === 'contract') {
    const assetApprovalSpender =
      assetApprovalSpenderOrIsContractItem === true
        ? '$indexderSpender' in spenderHost
          ? spenderHost.$indexderSpender
          : null
        : assetApprovalSpenderOrIsContractItem ?? null;

    const permit2Id = assetApprovalSpender?.permit2_id;

    if ('inner_id' in spenderHost) {
      return `${approvalIndexBase}/contract-token/?${obj2query({
        chainServerId: spenderHost.chain,
        contractId: spenderHost.contract_id,
        permit2Id: permit2Id ?? '',
        spender: spenderHost.spender.id,
        abi: getAbiType(spenderHost),
        nftTokenId: spenderHost.inner_id,
        isApprovedForAll: 'false',
      })}`;
    }

    if ('contract_name' in spenderHost) {
      return `${approvalIndexBase}/contract/?${obj2query({
        chainServerId: spenderHost.chain,
        contractId: spenderHost.contract_id,
        permit2Id: permit2Id ?? '',
        spender: spenderHost.spender.id,
        abi: getAbiType(spenderHost),
        isApprovedForAll: 'true',
      })}`;
    }

    return `${approvalIndexBase}/contract/?${obj2query({
      chainServerId: approval.chain,
      permit2Id: permit2Id ?? '',
      tokenId: spenderHost.id,
      id: spenderHost.id,
      spender: approval.id,
    })}`;
  }

  if (approval.type === 'token') {
    return `${approvalIndexBase}/token/?${obj2query({
      spender: (spenderHost as Spender).id,
      chainServerId: approval.chain,
      id: approval.id,
    })}`;
  }

  const nftInfo = approval.nftContract || approval.nftToken;
  return `${approvalIndexBase}/nft/?${obj2query({
    chainServerId: approval.chain,
    contractId: nftInfo?.contract_id || '',
    spender: (spenderHost as Spender).id,
    nftTokenId: (nftInfo as NFTApproval)?.inner_id || '',
    abi: nftInfo ? getAbiType(nftInfo) : '',
    isApprovedForAll: nftInfo && 'inner_id' in nftInfo ? 'false' : 'true',
  })}`;
}

export function parseApprovalSpenderSelection(
  approval: ApprovalItem | null,
  type: ApprovalProcessType,
  maps: {
    curAllSelectedMap: RevokeItemDict;
    nextKeepMap?: RevokeItemDict;
  }
) {
  const preset = {
    curSelectedSpenderKeys: new Set<string>(),
    curSelectedMap: {} as RevokeItemDict,
    isSelectedAll: false,
    isSelectedPartial: false,
    postSelectedMap: {
      ...maps.curAllSelectedMap,
    } as RevokeItemDict,
  };

  if (!approval) {
    return preset;
  }

  approval.list.forEach((member) => {
    const selectionKey =
      type === 'assets'
        ? encodeApprovalSpenderKey(
            (member as AssetApprovalSpender).$assetContract!,
            (member as AssetApprovalSpender).$assetToken!,
            member as AssetApprovalSpender
          )
        : encodeApprovalSpenderKey(approval, member, true);

    const nextSelected = maps.nextKeepMap?.[selectionKey];

    if (maps.curAllSelectedMap[selectionKey]) {
      preset.curSelectedSpenderKeys.add(selectionKey);
      preset.curSelectedMap[selectionKey] =
        maps.curAllSelectedMap[selectionKey];

      if (!nextSelected) {
        delete preset.postSelectedMap[selectionKey];
      }
    }

    if (nextSelected) {
      preset.postSelectedMap[selectionKey] = nextSelected;
    }
  });

  preset.isSelectedAll =
    approval.list.length === preset.curSelectedSpenderKeys.size;
  preset.isSelectedPartial =
    !preset.isSelectedAll && preset.curSelectedSpenderKeys.size > 0;

  return preset;
}

export function buildSelectionMapForApproval(
  approval: ApprovalItem,
  type: ApprovalProcessType,
  nextSelectAll: boolean
) {
  const nextSelectedMap: RevokeItemDict = {};

  if (!nextSelectAll) {
    return nextSelectedMap;
  }

  approval.list.forEach((member) => {
    const revokeItem =
      type === 'assets'
        ? toRevokeItem(
            (member as AssetApprovalSpender).$assetContract!,
            (member as AssetApprovalSpender).$assetToken!,
            member as AssetApprovalSpender
          )
        : toRevokeItem(approval, member, true);

    const key =
      type === 'assets'
        ? encodeApprovalSpenderKey(
            (member as AssetApprovalSpender).$assetContract!,
            (member as AssetApprovalSpender).$assetToken!,
            member as AssetApprovalSpender
          )
        : encodeApprovalSpenderKey(approval, member, true);

    if (revokeItem) {
      nextSelectedMap[key] = revokeItem;
    }
  });

  return nextSelectedMap;
}

function mergeSelectionMapForApproval(
  approval: ApprovalItem,
  type: ApprovalProcessType,
  currentMap: RevokeItemDict,
  draftMap: RevokeItemDict
) {
  return parseApprovalSpenderSelection(approval, type, {
    curAllSelectedMap: currentMap,
    nextKeepMap: draftMap,
  }).postSelectedMap;
}

export function getAssetApprovalPrimaryText(assetApproval: AssetApprovalItem) {
  if (assetApproval.type === 'token') {
    return assetApproval.name || 'Unknown';
  }

  if (assetApproval.nftToken) {
    return `${assetApproval.name || 'Unknown'} #${
      assetApproval.nftToken.inner_id
    }`;
  }

  return assetApproval.name || 'Unknown';
}

function useManageApprovalsPage(options: { account: Account | null }) {
  const { account } = options;
  const wallet = useWallet();

  const [filterType, setFilterType] = React.useState<keyof typeof FILTER_TYPES>(
    'contract'
  );
  const queueRef = React.useRef(new PQueue({ concurrency: 40 }));

  const {
    loading: isLoading,
    runAsync: loadApprovals,
    data: approvalsData = EMPTY_APPROVALS_DATA,
  } = useRequest(
    async () => {
      if (!account?.address) {
        return EMPTY_APPROVALS_DATA;
      }

      const openapiClient = wallet.openapi;
      const usedChainList = await openapiClient.usedChainList(account.address);
      queueRef.current.clear();

      const nextApprovalsData = await fetchApprovalsOnChains({
        openapi: openapiClient,
        address: account.address,
        chains: usedChainList,
        queue: queueRef.current,
      });

      Object.values(nextApprovalsData.tokenMap).forEach((item) =>
        sortTokenOrNFTApprovalsSpenderList(item)
      );
      Object.values(nextApprovalsData.nftMap).forEach((item) =>
        sortTokenOrNFTApprovalsSpenderList(item)
      );

      return nextApprovalsData;
    },
    {
      manual: true,
      cacheKey: `manage-approvals-${account?.address}`,
      staleTime: 1000,
    }
  );

  const sortedContractList = React.useMemo(() => {
    return Object.values(approvalsData.contractMap).sort(
      sortContractApprovalTimeWithRiskFirst
    );
  }, [approvalsData.contractMap]);

  const sortedAssetsList = React.useMemo(() => {
    return [
      ...flatten(
        Object.values(approvalsData.tokenMap).map((item) => item.list)
      ),
      ...flatten(Object.values(approvalsData.nftMap).map((item) => item.list)),
    ] as AssetApprovalSpender[];
  }, [approvalsData.nftMap, approvalsData.tokenMap]);

  const sortedAssetApprovalList = React.useMemo(() => {
    const tokenAssets = Object.values(approvalsData.tokenMap);
    const nftAssets = Object.values(approvalsData.nftMap);
    return [
      ...sortAssetApproval(tokenAssets).finalList,
      ...sortAssetApproval(nftAssets).finalList,
    ];
  }, [approvalsData.nftMap, approvalsData.tokenMap]);

  return {
    isLoading,
    loadApprovals,
    filterType,
    setFilterType,
    account,
    displaySortedContractList: sortedContractList,
    displaySortedAssetApprovalList: sortedAssetApprovalList,
    displaySortedAssetsList: sortedAssetsList,
  };
}

function openExternalLink(url?: string | null) {
  if (!url) {
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function openAddressOnScan(chainServerId: string | undefined, address: string) {
  if (!chainServerId || !address) {
    return;
  }
  const chain = findChainByServerID(chainServerId);
  openExternalLink(
    chain?.scanLink ? getAddressScanLink(chain.scanLink, address) : null
  );
}

export function useApprovalsPageOnTop(options: {
  account: Account | null;
  batchRevokePath: string;
}) {
  const approvalsPage = useManageApprovalsPage(options);
  const {
    loadApprovals,
    filterType,
    displaySortedAssetsList,
    account,
  } = approvalsPage;
  const batchRevoke = useBatchRevoke({
    account,
    batchRevokePath: options.batchRevokePath,
    loadApprovals,
  });

  const [
    contractRevokeMap,
    setContractRevokeMap,
  ] = React.useState<RevokeItemDict>({});
  const [assetRevokeMap, setAssetRevokeMap] = React.useState<RevokeItemDict>(
    {}
  );
  const [
    focusedContract,
    setFocusedContract,
  ] = React.useState<ContractApprovalItem | null>(null);
  const [
    focusedAsset,
    setFocusedAsset,
  ] = React.useState<AssetApprovalItem | null>(null);
  const [
    contractDraftMap,
    setContractDraftMap,
  ] = React.useState<RevokeItemDict>({});
  const [assetDraftMap, setAssetDraftMap] = React.useState<RevokeItemDict>({});

  const currentRevokeList = React.useMemo(() => {
    if (filterType === FILTER_TYPES.contract) {
      return Object.values(contractRevokeMap);
    }
    if (filterType === FILTER_TYPES.assets) {
      return Object.values(assetRevokeMap);
    }
    return [] as ApprovalSpenderItemToBeRevoked[];
  }, [assetRevokeMap, contractRevokeMap, filterType]);

  const revokeSummary = React.useMemo(
    () => summarizeRevoke(currentRevokeList),
    [currentRevokeList]
  );

  const onRevoke = React.useCallback(async () => {
    if (!currentRevokeList.length) {
      return;
    }

    const navigated = await batchRevoke(
      currentRevokeList,
      displaySortedAssetsList
    );

    if (navigated) {
      return;
    }

    setContractRevokeMap({});
    setAssetRevokeMap({});
  }, [batchRevoke, currentRevokeList, displaySortedAssetsList]);

  const toggleContractSelection = React.useCallback(
    (approval: ContractApprovalItem) => {
      setContractRevokeMap((previous) => {
        const result = parseApprovalSpenderSelection(approval, 'contract', {
          curAllSelectedMap: previous,
        });

        return mergeSelectionMapForApproval(
          approval,
          'contract',
          previous,
          buildSelectionMapForApproval(
            approval,
            'contract',
            !result.isSelectedAll
          )
        );
      });
    },
    []
  );

  const toggleAssetSelection = React.useCallback(
    (approval: AssetApprovalItem) => {
      setAssetRevokeMap((previous) => {
        const result = parseApprovalSpenderSelection(approval, 'assets', {
          curAllSelectedMap: previous,
        });

        return mergeSelectionMapForApproval(
          approval,
          'assets',
          previous,
          buildSelectionMapForApproval(
            approval,
            'assets',
            !result.isSelectedAll
          )
        );
      });
    },
    []
  );

  const openContractDetail = React.useCallback(
    (approval: ContractApprovalItem) => {
      setFocusedContract(approval);
      setContractDraftMap(
        parseApprovalSpenderSelection(approval, 'contract', {
          curAllSelectedMap: contractRevokeMap,
        }).curSelectedMap
      );
    },
    [contractRevokeMap]
  );

  const openAssetDetail = React.useCallback(
    (approval: AssetApprovalItem) => {
      setFocusedAsset(approval);
      setAssetDraftMap(
        parseApprovalSpenderSelection(approval, 'assets', {
          curAllSelectedMap: assetRevokeMap,
        }).curSelectedMap
      );
    },
    [assetRevokeMap]
  );

  const commitContractDraft = React.useCallback(() => {
    if (!focusedContract) {
      return;
    }
    setContractRevokeMap((previous) =>
      mergeSelectionMapForApproval(
        focusedContract,
        'contract',
        previous,
        contractDraftMap
      )
    );
    setFocusedContract(null);
    setContractDraftMap({});
  }, [contractDraftMap, focusedContract]);

  const commitAssetDraft = React.useCallback(() => {
    if (!focusedAsset) {
      return;
    }
    setAssetRevokeMap((previous) =>
      mergeSelectionMapForApproval(
        focusedAsset,
        'assets',
        previous,
        assetDraftMap
      )
    );
    setFocusedAsset(null);
    setAssetDraftMap({});
  }, [assetDraftMap, focusedAsset]);

  return {
    ...approvalsPage,
    contractRevokeMap,
    assetRevokeMap,
    focusedContract,
    setFocusedContract,
    focusedAsset,
    setFocusedAsset,
    contractDraftMap,
    setContractDraftMap,
    assetDraftMap,
    setAssetDraftMap,
    currentRevokeList,
    revokeSummary,
    onRevoke,
    toggleContractSelection,
    toggleAssetSelection,
    openContractDetail,
    openAssetDetail,
    commitContractDraft,
    commitAssetDraft,
    openAddressOnScan,
  };
}

const ApprovalsPageContext = React.createContext<ReturnType<
  typeof useApprovalsPageOnTop
> | null>(null);

export { ApprovalsPageContext };

export function useApprovalsPage() {
  const context = React.useContext(ApprovalsPageContext);

  if (!context) {
    throw new Error(
      'useApprovalsPage must be used within ApprovalsPageContext.Provider'
    );
  }

  return context;
}
