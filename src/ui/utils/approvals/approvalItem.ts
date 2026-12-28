import type {
  NFTApproval,
  NFTApprovalContract,
  Spender,
} from '@rabby-wallet/rabby-api/dist/types';

import type {
  ApprovalItem,
  AssetApprovalSpender,
  ContractApprovalItem,
} from '@/utils/approval';
import type { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';

type SpendersHost = ApprovalItem['list'][number];

export function getAbiType(spenderHost: SpendersHost) {
  if ('is_erc721' in spenderHost && spenderHost.is_erc721) return 'ERC721';
  if ('is_erc1155' in spenderHost && spenderHost.is_erc1155) return 'ERC1155';

  return '';
}

export function toRevokeItem<T extends ApprovalItem>(
  item: T,
  spenderHost: T['list'][number],
  assetApprovalSpenderOrIsContractItem?: AssetApprovalSpender | true
): ApprovalSpenderItemToBeRevoked {
  if (item.type === 'contract') {
    const assetApprovalSpender =
      assetApprovalSpenderOrIsContractItem === true
        ? '$indexderSpender' in spenderHost
          ? spenderHost.$indexderSpender
          : null
        : (assetApprovalSpenderOrIsContractItem ?? null);
    const permit2Id = assetApprovalSpender?.permit2_id;

    if ('inner_id' in spenderHost) {
      return {
        approvalType: 'contract',
        chainServerId: spenderHost.chain,
        contractId: spenderHost.contract_id,
        permit2Id,
        spender: spenderHost.spender.id,
        abi: getAbiType(spenderHost),
        nftTokenId: spenderHost.inner_id,
        isApprovedForAll: false,
      };
    }

    if ('contract_name' in spenderHost) {
      return {
        approvalType: 'contract',
        chainServerId: spenderHost.chain,
        contractId: spenderHost.contract_id,
        permit2Id,
        spender: spenderHost.spender.id,
        nftTokenId: null,
        nftContractName: spenderHost.contract_name,
        abi: getAbiType(spenderHost),
        isApprovedForAll: true,
      };
    }

    return {
      approvalType: 'contract',
      chainServerId: item.chain,
      permit2Id,
      tokenId: spenderHost.id,
      id: spenderHost.id,
      spender: item.id,
    };
  }

  if (item.type === 'token') {
    return {
      approvalType: 'token',
      chainServerId: item.chain,
      tokenId: (spenderHost as Spender).id,
      id: item.id,
      spender: (spenderHost as Spender).id,
    };
  }

  const nftInfo = item.nftContract || item.nftToken;
  return {
    approvalType: 'nft',
    chainServerId: item.chain,
    contractId: nftInfo?.contract_id || '',
    spender: (spenderHost as Spender).id,
    nftTokenId: (nftInfo as NFTApproval)?.inner_id || null,
    abi: nftInfo ? getAbiType(nftInfo) : '',
    isApprovedForAll: nftInfo && 'inner_id' in nftInfo ? false : true,
  };
}

export function findIndexRevokeList<T extends SpendersHost = SpendersHost>(
  list: ApprovalSpenderItemToBeRevoked[],
  input: {
    spenderHost: T;
  } & (
    | {
        item: ContractApprovalItem;
        itemIsContractApproval?: true;
      }
    | {
        item: Exclude<ApprovalItem, ContractApprovalItem>;
        assetApprovalSpender?: AssetApprovalSpender;
      }
  )
) {
  const { item, spenderHost } = input;

  if (item.type === 'contract') {
    let assetApprovalSpender =
      'assetApprovalSpender' in input
        ? (input.assetApprovalSpender ?? null)
        : null;
    const itemIsContractApproval =
      'itemIsContractApproval' in input ? input.itemIsContractApproval : false;
    if (itemIsContractApproval && '$indexderSpender' in spenderHost) {
      assetApprovalSpender = spenderHost.$indexderSpender ?? null;
    }
    const permit2IdToMatch = assetApprovalSpender?.permit2_id;
    const matchesPermit2 = (revoke: ApprovalSpenderItemToBeRevoked) =>
      permit2IdToMatch
        ? revoke.permit2Id === permit2IdToMatch
        : !revoke.permit2Id;

    if ('inner_id' in spenderHost) {
      return list.findIndex(
        (revoke) =>
          revoke.contractId === spenderHost.contract_id &&
          revoke.spender === spenderHost.spender.id &&
          revoke.abi === getAbiType(spenderHost) &&
          matchesPermit2(revoke) &&
          revoke.nftTokenId === spenderHost.inner_id &&
          revoke.chainServerId === spenderHost.chain
      );
    }

    if ('contract_name' in spenderHost) {
      return list.findIndex(
        (revoke) =>
          revoke.contractId === spenderHost.contract_id &&
          revoke.spender === spenderHost.spender.id &&
          revoke.abi === getAbiType(spenderHost) &&
          revoke.nftContractName === spenderHost.contract_name &&
          matchesPermit2(revoke) &&
          revoke.chainServerId === spenderHost.chain
      );
    }

    return list.findIndex(
      (revoke) =>
        revoke.spender === item.id &&
        matchesPermit2(revoke) &&
        revoke.tokenId === spenderHost.id &&
        revoke.chainServerId === item.chain
    );
  }

  if (item.type === 'token') {
    return list.findIndex(
      (revoke) =>
        revoke.spender === (spenderHost as Spender).id &&
        revoke.tokenId === item.id &&
        revoke.chainServerId === item.chain
    );
  }

  if (item.type === 'nft') {
    const nftInfo = item.nftContract || item.nftToken;
    return list.findIndex(
      (revoke) =>
        revoke.spender === (spenderHost as Spender).id &&
        revoke.tokenId === (nftInfo as NFTApproval).inner_id &&
        revoke.chainServerId === item.chain
    );
  }

  return -1;
}

export function maybeNFTLikeItem(
  contractListItem: ContractApprovalItem['list'][number]
): contractListItem is NFTApproval | NFTApprovalContract {
  return (
    'spender' in contractListItem &&
    (contractListItem.is_erc1155 || contractListItem.is_erc721)
  );
}
