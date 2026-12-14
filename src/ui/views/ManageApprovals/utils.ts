import {
  NFTApproval,
  NFTApprovalContract,
  Spender,
} from '@rabby-wallet/rabby-api/dist/types';
import { Chain } from '@/types/chain';

import {
  ApprovalItem,
  AssetApprovalSpender,
  ContractApprovalItem,
  SpenderInNFTApproval,
} from '@/utils/approval';
import { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import { getAddressScanLink } from '@/utils';
import { openInTab } from '@/ui/utils';

type SpendersHost = ApprovalItem['list'][number];

export function getAbiType<
  T extends SpendersHost = ApprovalItem['list'][number],
>(spenderHost: T) {
  if ('is_erc721' in spenderHost && spenderHost.is_erc721) return 'ERC721';
  if ('is_erc1155' in spenderHost && spenderHost.is_erc1155) return 'ERC1155';

  return '';
}

export function checkoutContractSpender(
  contractApproval: ContractApprovalItem['list'][number]
) {
  return 'spender' in contractApproval
    ? contractApproval.spender
    : 'spenders' in contractApproval
      ? contractApproval.spenders?.[0]
      : null;
}

export function openScanLinkFromChainItem(
  scanLink: Chain['scanLink'] | null | undefined,
  address: string
) {
  if (!scanLink) return;

  openInTab(getAddressScanLink(scanLink, address));
}

export function openNFTLinkFromChainItem(
  chainOrScanLink: Chain | Chain['scanLink'] | null | undefined,
  address: string
) {
  const scanLink =
    typeof chainOrScanLink === 'string'
      ? chainOrScanLink
      : chainOrScanLink?.scanLink;
  return openScanLinkFromChainItem(scanLink, address);
}

export function maybeNFTLikeItem(
  contractListItem: ContractApprovalItem['list'][number]
): contractListItem is NFTApproval | NFTApprovalContract {
  return (
    'spender' in contractListItem &&
    (contractListItem.is_erc1155 || contractListItem.is_erc721)
  );
}

export type NFTBadgeType = 'nft' | 'collection';
export function getContractNFTType(
  contractApprovalItem: ContractApprovalItem['list'][number]
) {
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

export const findIndexRevokeList = <
  T extends SpendersHost = ApprovalItem['list'][number],
>(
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
) => {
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

    if ('inner_id' in spenderHost) {
      return list.findIndex((revoke) => {
        if (
          revoke.contractId === spenderHost.contract_id &&
          revoke.spender === spenderHost.spender.id &&
          revoke.abi === getAbiType(spenderHost) &&
          (permit2IdToMatch
            ? revoke.permit2Id === permit2IdToMatch
            : !revoke.permit2Id) &&
          revoke.nftTokenId === spenderHost.inner_id &&
          revoke.chainServerId === spenderHost.chain
        ) {
          return true;
        }
      });
    }

    if ('contract_name' in spenderHost) {
      return list.findIndex((revoke) => {
        if (
          revoke.contractId === spenderHost.contract_id &&
          revoke.spender === spenderHost.spender.id &&
          revoke.abi === getAbiType(spenderHost) &&
          revoke.nftContractName === spenderHost.contract_name &&
          (permit2IdToMatch
            ? revoke.permit2Id === permit2IdToMatch
            : !revoke.permit2Id) &&
          revoke.chainServerId === spenderHost.chain
        ) {
          return true;
        }
      });
    }

    return list.findIndex((revoke) => {
      if (
        revoke.spender === item.id &&
        (permit2IdToMatch
          ? revoke.permit2Id === permit2IdToMatch
          : !revoke.permit2Id) &&
        revoke.tokenId === spenderHost.id &&
        revoke.chainServerId === item.chain
      ) {
        return true;
      }
    });
  }

  if (item.type === 'token') {
    return list.findIndex((revoke) => {
      if (
        revoke.spender === (spenderHost as Spender).id &&
        revoke.tokenId === item.id &&
        revoke.chainServerId === item.chain
      ) {
        return true;
      }
    });
  }

  if (item.type === 'nft') {
    return list.findIndex((revoke) => {
      const isNftContracts = !!item.nftContract;
      const nftInfo = isNftContracts ? item.nftContract : item.nftToken;

      if (
        revoke.spender === (spenderHost as Spender).id &&
        revoke.tokenId === (nftInfo as NFTApproval).inner_id &&
        revoke.chainServerId === item.chain
      ) {
        return true;
      }
    });
  }

  return -1;
};
