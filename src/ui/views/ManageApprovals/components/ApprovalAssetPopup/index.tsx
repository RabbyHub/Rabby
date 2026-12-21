import React from 'react';
import { useTranslation } from 'react-i18next';

import type { AssetApprovalItem, AssetApprovalSpender } from '@/utils/approval';
import { useApprovalsPage } from '../../hooks/useManageApprovalsPage';
import { ApprovalDetailPopup, SpenderArgs } from '../ApprovalDetailPopup';
import { ApprovalCardAsset } from './ApprovalCardAsset';
import { MemoInModalApprovalAssetRow } from './InModalApprovalAssetRow';

const assetSpenderArgs = (
  _asset: AssetApprovalItem,
  spender: AssetApprovalSpender
): SpenderArgs => [spender.$assetContract!, spender.$assetToken!, spender];

export const ApprovalAssetPopup: React.FC = () => {
  const { t } = useTranslation();
  const {
    focusedAsset,
    assetDraftMap,
    setAssetDraftMap,
    setFocusedAsset,
    commitAssetDraft,
  } = useApprovalsPage();

  return (
    <ApprovalDetailPopup
      approval={focusedAsset}
      type="assets"
      draftMap={assetDraftMap}
      setDraftMap={setAssetDraftMap}
      onClose={() => setFocusedAsset(null)}
      onConfirm={commitAssetDraft}
      spenderArgs={assetSpenderArgs}
      contentClassName="flex h-full min-h-0 flex-col"
      card={(asset) => <ApprovalCardAsset assetItem={asset} />}
      title={t(
        'page.manageApprovals.ApprovalAssetPopup.approvedContractsAndAmount'
      )}
      renderRow={({ key, approval, member, isSelected, onToggleSelection }) => (
        <MemoInModalApprovalAssetRow
          key={key}
          approval={approval}
          spender={member}
          isSelected={isSelected}
          onToggleSelection={onToggleSelection}
        />
      )}
    />
  );
};
