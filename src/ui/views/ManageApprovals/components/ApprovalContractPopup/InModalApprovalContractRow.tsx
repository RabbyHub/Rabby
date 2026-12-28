import NFTAvatar from '@/ui/views/Dashboard/components/NFT/NFTAvatar';
import React from 'react';

import { CheckboxV2 } from '@/ui/views/DesktopSmallSwap/components/Checkbox';
import { NFTApproval } from '@rabby-wallet/rabby-api/dist/types';
import { useMemoizedFn } from 'ahooks';
import clsx from 'clsx';
import type { ContractApprovalItem } from '@/utils/approval';
import { checkoutContractSpender } from '../../utils';
import {
  getContractListItemInfo,
  getContractNFTType,
} from '@/ui/utils/approvals/contractListItem';
import { AssetAvatar } from '../AssetAvatar';
import { ViaPermit2Badge } from '../ApprovalDetailPopup';

const ApprovalAmountInfo: React.FC<{
  amountValue: string | number;
  balanceValue: string | number;
}> = ({ amountValue, balanceValue }) => {
  return (
    <div className="flex flex-col items-end justify-start text-right">
      {amountValue ? (
        <div className="text-[13px] leading-[16px] font-medium text-r-neutral-foot">
          {amountValue}
        </div>
      ) : null}
      {balanceValue ? (
        <div className="text-[13px] leading-[16px] font-medium text-r-neutral-title1">
          {balanceValue}
        </div>
      ) : null}
    </div>
  );
};

type InModalApprovalContractRowProps = {
  contractApproval: ContractApprovalItem['list'][number];
  isSelected: boolean;
  onToggleSelection: () => void;
};

const InModalApprovalContractRow: React.FC<InModalApprovalContractRowProps> = ({
  contractApproval,
  isSelected,
  onToggleSelection,
}) => {
  const spender = checkoutContractSpender(contractApproval);
  const { info, nftBadgeType } = React.useMemo(() => {
    const info = getContractListItemInfo(contractApproval);
    return {
      info,
      nftBadgeType: info.isNFTLike
        ? getContractNFTType(contractApproval).nftBadgeType
        : null,
    };
  }, [contractApproval]);

  const handleToggleSelection = useMemoizedFn(() => {
    onToggleSelection();
  });

  if (!spender) {
    return null;
  }

  return (
    <div
      className={clsx(
        'flex items-center gap-[12px] rounded-[8px] p-[11px] cursor-pointer',
        'border-[1px] hover:border-rabby-blue-default',
        isSelected
          ? 'bg-r-blue-light1 border-rabby-blue-default'
          : 'bg-r-neutral-card1 border-transparent'
      )}
    >
      <div
        onClick={handleToggleSelection}
        className="flex min-w-0 flex-1 items-center justify-between gap-[12px] border-none bg-transparent p-0 text-left"
      >
        <div className="flex min-w-0 items-center gap-[12px]">
          <CheckboxV2
            checked={isSelected}
            indeterminate={false}
            onChange={handleToggleSelection}
          />

          {'logo_url' in contractApproval ? (
            <AssetAvatar
              chain={contractApproval.chain}
              logo={contractApproval.logo_url}
            />
          ) : (
            <NFTAvatar
              className="h-[28px] w-[28px] shrink-0"
              content={info.nftImageURL}
              type={(contractApproval as NFTApproval)?.content_type || 'image'}
            />
          )}

          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-[8px]">
              <div
                className="truncate text-[15px] leading-[18px] font-medium text-r-neutral-title1"
                style={{
                  maxWidth: info.associatedSpender?.permit2_id ? 85 : 150,
                }}
              >
                {info.itemName}
              </div>
              {info.associatedSpender?.permit2_id ? (
                <ViaPermit2Badge className="shrink-0 rounded-[4px] px-[8px] py-[2px] text-[12px] leading-[14px] text-r-neutral-foot" />
              ) : null}
            </div>

            {nftBadgeType ? (
              <div
                className={clsx(
                  'mt-[2px]',
                  'text-[11px] leading-[13px] text-r-neutral-foot'
                )}
              >
                {nftBadgeType === 'collection' ? 'Collection' : 'NFT'}
              </div>
            ) : null}
          </div>
        </div>

        <div className="ml-[8px] shrink-0">
          <ApprovalAmountInfo
            amountValue={
              info.spenderValues
                ? info.spenderValues.displayAmount
                : 'amount' in contractApproval
                  ? contractApproval.amount
                  : ''
            }
            balanceValue={
              info.spenderValues ? info.spenderValues.displayBalanceText : ''
            }
          />
        </div>
      </div>
    </div>
  );
};

export const MemoInModalApprovalContractRow = React.memo(
  InModalApprovalContractRow,
  (prevProps, nextProps) => {
    const prevSpender = checkoutContractSpender(prevProps.contractApproval);
    const nextSpender = checkoutContractSpender(nextProps.contractApproval);

    return (
      prevProps.isSelected === nextProps.isSelected &&
      prevSpender?.id === nextSpender?.id
    );
  }
);
