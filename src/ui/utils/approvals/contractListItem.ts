import type { NFTApproval } from '@rabby-wallet/rabby-api/dist/types';

import { getTokenSymbol } from '@/ui/utils/token';
import {
  ContractApprovalItem,
  getSpenderApprovalAmount,
  SpenderInNFTApproval,
} from '@/utils/approval';
import { ensureSuffix } from '@/utils/string';
import { maybeNFTLikeItem } from './approvalItem';

type ContractListItem = ContractApprovalItem['list'][number];

type NFTBadgeType = 'nft' | 'collection';
export function getContractNFTType(contractApprovalItem: ContractListItem) {
  const result = {
    nftBadgeType: null as null | NFTBadgeType,
    isNFTToken: false,
    isNFTCollection: false,
  };

  if ('spender' in contractApprovalItem) {
    const maybeNFTSpender =
      contractApprovalItem.spender as SpenderInNFTApproval;

    result.isNFTCollection = !!maybeNFTSpender.$assetParent?.nftContract;
    result.isNFTToken =
      !result.isNFTCollection && !!maybeNFTSpender.$assetParent?.nftToken;

    result.nftBadgeType = result.isNFTCollection ? 'collection' : 'nft';
  }

  return result;
}

export function getContractListItemInfo(spenderHost: ContractListItem) {
  const isNFTLike = maybeNFTLikeItem(spenderHost);

  const itemName = !isNFTLike
    ? getTokenSymbol(spenderHost)
    : 'inner_id' in spenderHost
      ? ensureSuffix(
          spenderHost.contract_name || 'Unknown',
          ` #${spenderHost.inner_id}`
        )
      : spenderHost.contract_name || 'Unknown';
  /**
   * @description
   * 1. In general, the items from [host].spenders/[host].spender have same properties about nft/nft-collection/amounts, so we just need to check the first of them
   * 2. It must not be non-token type contract
   */
  const associatedSpender =
    '$indexderSpender' in spenderHost ? spenderHost.$indexderSpender : null;

  return {
    isNFTLike,
    itemName,
    associatedSpender,
    spenderValues: associatedSpender
      ? getSpenderApprovalAmount(associatedSpender)
      : null,
    nftImageURL:
      (spenderHost as NFTApproval)?.content ||
      ((spenderHost as any)?.collection?.logo_url as string),
  };
}
