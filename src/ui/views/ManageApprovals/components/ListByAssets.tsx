import React from 'react';
import { useTranslation } from 'react-i18next';

import type { AssetApprovalItem } from '@/utils/approval';
import {
  getAssetApprovalPrimaryText,
  parseApprovalSpenderSelection,
  useApprovalsPage,
} from '../hooks/useManageApprovalsPage';
import { ApprovalCard } from './ApprovalCard';
import { EmptyState } from './EmptyState';
import { SkeletonLoading } from './SkeletonLoading';

const AssetCard = React.memo(
  ({
    assetApproval,
    selected,
    partial,
    onToggle,
    onOpenDetail,
  }: {
    assetApproval: AssetApprovalItem;
    selected: boolean;
    partial: boolean;
    onToggle: (assetApproval: AssetApprovalItem) => void;
    onOpenDetail: (assetApproval: AssetApprovalItem) => void;
  }) => (
    <ApprovalCard
      selected={selected}
      partial={partial}
      title={getAssetApprovalPrimaryText(assetApproval)}
      logoUrl={assetApproval.logo_url}
      chainServerId={assetApproval.chain}
      count={assetApproval.list.length}
      selectedBackground={selected || partial}
      onToggle={() => onToggle(assetApproval)}
      onOpenDetail={() => onOpenDetail(assetApproval)}
      isNFT={assetApproval.type === 'nft'}
      badge={
        assetApproval.type === 'nft' ? (
          <div className="mt-[2px] text-[12px] leading-[13px] text-r-neutral-foot">
            {assetApproval.nftToken ? 'NFT' : 'Collection'}
          </div>
        ) : null
      }
    />
  )
);

export const ListByAssets: React.FC = () => {
  const {
    isLoading,
    displaySortedAssetApprovalList,
    assetRevokeMap,
    toggleAssetSelection,
    openAssetDetail,
  } = useApprovalsPage();

  const { t } = useTranslation();

  if (isLoading) {
    return <SkeletonLoading />;
  }

  if (!displaySortedAssetApprovalList.length) {
    return (
      <EmptyState text={t('page.manageApprovals.ListByAssets.noApprovals')} />
    );
  }

  return (
    <div className="flex flex-col gap-[8px] pb-[16px]">
      {displaySortedAssetApprovalList.map((assetApproval) => {
        const selection = parseApprovalSpenderSelection(
          assetApproval,
          'assets',
          assetRevokeMap
        );
        return (
          <AssetCard
            key={`${assetApproval.type}-${assetApproval.chain}-${
              assetApproval.id
            }-${
              (assetApproval.type === 'nft' &&
                assetApproval.nftToken?.inner_id) ||
              ''
            }`}
            assetApproval={assetApproval}
            selected={selection.isSelectedAll}
            partial={selection.isSelectedPartial}
            onToggle={toggleAssetSelection}
            onOpenDetail={openAssetDetail}
          />
        );
      })}
    </div>
  );
};
