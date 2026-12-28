import React from 'react';
import { useMemoizedFn } from 'ahooks';
import { useNavigate } from 'react-router';

import type { Account } from '@/background/service/preference';
import { useWallet } from '@/ui/utils';
import { AssetApprovalSpender } from '@/utils/approval';
import { ApprovalSpenderItemToBeRevoked } from '@/utils/approve';
import {
  filterRowsToRevoke,
  getBatchRevokeAccountMode,
} from './useBatchRevokeTask';
import { useRevokeOne } from './useRevokeOne';
import { message } from 'antd';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';

export const useBatchRevoke = ({
  account: currentAccount,
  batchRevokePath,
  loadApprovals,
}: {
  account: Account | null;
  batchRevokePath: string;
  loadApprovals: () => Promise<any>;
}) => {
  const navigate = useNavigate();
  const wallet = useWallet();
  const handleRevokeOne = useRevokeOne({
    account: currentAccount!,
  });

  const accountMode = React.useMemo(
    () => getBatchRevokeAccountMode(currentAccount?.type),
    [currentAccount?.type]
  );
  const canUseDirectBatchRevoke = accountMode !== 'legacy';

  return useMemoizedFn(
    async (
      revokeList: ApprovalSpenderItemToBeRevoked[],
      dataSource: AssetApprovalSpender[]
    ) => {
      if (!revokeList.length) {
        return false;
      }

      if (revokeList.length > 1 && canUseDirectBatchRevoke) {
        navigate(batchRevokePath, {
          state: {
            revokeList,
            dataSource: filterRowsToRevoke(dataSource, revokeList),
          },
        });
        return true;
      }

      if (revokeList.length === 1 && canUseDirectBatchRevoke) {
        try {
          await handleRevokeOne(revokeList[0]);
          message.success('Approval Revoked');
          // The revoke went through; a dropped list refresh is not a failure.
          await loadApprovals().catch(ignoreCancelledError);
        } catch (e) {
          console.error('Revoke failed', e);
        }
        return false;
      }

      await wallet.revoke({ list: revokeList });
      await loadApprovals().catch(ignoreCancelledError);
      return false;
    }
  );
};
