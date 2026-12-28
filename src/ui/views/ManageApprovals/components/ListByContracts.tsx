import React from 'react';
import { useTranslation } from 'react-i18next';

import type { ContractApprovalItem } from '@/utils/approval';
import {
  parseApprovalSpenderSelection,
  useApprovalsPage,
} from '../hooks/useManageApprovalsPage';
import { ApprovalCard } from './ApprovalCard';
import { ApprovalCardList } from './ApprovalCardList';
import { EmptyState } from './EmptyState';
import { SkeletonLoading } from './SkeletonLoading';

const ContractCard = React.memo(
  ({
    contract,
    selected,
    partial,
    onToggle,
    onOpenDetail,
  }: {
    contract: ContractApprovalItem;
    selected: boolean;
    partial: boolean;
    onToggle: (contract: ContractApprovalItem) => void;
    onOpenDetail: (contract: ContractApprovalItem) => void;
  }) => (
    <ApprovalCard
      selected={selected}
      partial={partial}
      title={contract.name}
      logoUrl={contract.logo_url}
      chainServerId={contract.chain}
      count={contract.list.length}
      riskyText={
        ['danger', 'warning'].includes(contract.risk_level)
          ? contract.risk_alert
          : undefined
      }
      selectedBackground={selected || partial}
      onToggle={() => onToggle(contract)}
      onOpenDetail={() => onOpenDetail(contract)}
    />
  )
);

export const ListByContracts: React.FC<{
  scrollParent: HTMLElement | null;
}> = ({ scrollParent }) => {
  const {
    isLoading,
    displaySortedContractList,
    contractRevokeMap,
    toggleContractSelection,
    openContractDetail,
  } = useApprovalsPage();

  const { t } = useTranslation();

  if (isLoading) {
    return <SkeletonLoading />;
  }

  if (!displaySortedContractList.length) {
    return (
      <EmptyState
        text={t('page.manageApprovals.ListByContracts.noApprovals')}
      />
    );
  }

  return (
    <ApprovalCardList
      scrollParent={scrollParent}
      items={displaySortedContractList}
      itemKey={(contract) => `${contract.chain}-${contract.id}`}
      renderItem={(contract) => {
        const selection = parseApprovalSpenderSelection(
          contract,
          'contract',
          contractRevokeMap
        );
        return (
          <ContractCard
            contract={contract}
            selected={selection.isSelectedAll}
            partial={selection.isSelectedPartial}
            onToggle={toggleContractSelection}
            onOpenDetail={openContractDetail}
          />
        );
      }}
    />
  );
};
