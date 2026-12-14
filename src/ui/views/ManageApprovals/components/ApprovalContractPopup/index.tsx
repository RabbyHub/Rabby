import React from 'react';
import { useTranslation } from 'react-i18next';

import type { ContractApprovalItem } from '@/utils/approval';
import { useApprovalsPage } from '../../hooks/useManageApprovalsPage';
import { ApprovalDetailPopup, SpenderArgs } from '../ApprovalDetailPopup';
import { ApprovalCardContract } from './ApprovalCardContract';
import { MemoInModalApprovalContractRow } from './InModalApprovalContractRow';

const contractSpenderArgs = (
  contract: ContractApprovalItem,
  member: ContractApprovalItem['list'][number]
): SpenderArgs => [contract, member, true];

export const ApprovalContractPopup: React.FC = () => {
  const { t } = useTranslation();
  const {
    focusedContract,
    contractDraftMap,
    setContractDraftMap,
    commitContractDraft,
    setFocusedContract,
  } = useApprovalsPage();

  return (
    <ApprovalDetailPopup
      approval={focusedContract}
      type="contract"
      draftMap={contractDraftMap}
      setDraftMap={setContractDraftMap}
      onClose={() => setFocusedContract(null)}
      onConfirm={commitContractDraft}
      spenderArgs={contractSpenderArgs}
      contentClassName="h-full flex flex-col"
      card={(contract) => <ApprovalCardContract contract={contract} />}
      title={t(
        'page.manageApprovals.ApprovalContractPopup.approvedAssetsAmountAndBalance'
      )}
      selectAllAsButton
      renderRow={({ key, member, isSelected, onToggleSelection }) => (
        <MemoInModalApprovalContractRow
          key={key}
          contractApproval={member}
          isSelected={isSelected}
          onToggleSelection={onToggleSelection}
        />
      )}
    />
  );
};
