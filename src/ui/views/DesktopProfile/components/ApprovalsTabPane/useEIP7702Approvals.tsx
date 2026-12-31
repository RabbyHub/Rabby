import React from 'react';
import { EVENTS } from '@/constant';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useWallet } from '@/ui/utils';
import { getEIP7702RevokeSupportedChains } from '@/constant/eip7702';
import { CHAINS_ENUM } from '@/types/chain';
import {
  checkEIP7702Delegation,
  EIP7702Delegated,
  isEIP7702SupportedAccountType,
  toEIP7702DelegatedRows,
} from '@/ui/utils/approvals/eip7702';

import { useMemo, useState } from 'react';
import { Modal } from 'antd';
import { useTranslation } from 'react-i18next';
import eventBus from '@/eventBus';
import { useRequest } from 'ahooks';

export const useEIP7702ApprovalsQuery = ({
  chain,
}: {
  chain?: CHAINS_ENUM;
}) => {
  const { t } = useTranslation();
  const currentAccount = useCurrentAccount();
  const { address: accountAddress } = currentAccount || {};

  const [searchEIP7702Kw, setSearchEIP7702Kw] = useState('');

  const wallet = useWallet();

  const [selectedRows, setSelectedRows] = useState<EIP7702Delegated[]>([]);

  const {
    data: value,
    loading,
    error,
    refresh: retry,
  } = useRequest(
    async () => {
      if (!accountAddress || !wallet.requestETHRpc) {
        return [];
      }
      return await checkEIP7702Delegation(
        accountAddress,
        getEIP7702RevokeSupportedChains(),
        wallet.requestETHRpc
      );
    },
    { refreshDeps: [accountAddress] }
  );

  const delegationAddresses = useMemo(
    () =>
      toEIP7702DelegatedRows(
        (error ? [] : value || []).filter(
          (item) =>
            !!item &&
            (chain ? item.chain === chain : true) &&
            (searchEIP7702Kw?.trim()
              ? item?.delegatedAddress
                  ?.toLowerCase()
                  .includes(searchEIP7702Kw?.trim().toLowerCase())
              : true)
        ),
        currentAccount!
      ),
    [value, currentAccount, chain, searchEIP7702Kw, error]
  );

  const clearState = () => {
    setSelectedRows([]);
  };

  const handleEIP7702Revoke = async () => {
    if (!wallet.revokeEIP7702 || !accountAddress) {
      throw new Error('Wallet not connected or account address not available');
    }

    if (!isEIP7702SupportedAccountType(currentAccount?.type)) {
      Modal.info({
        centered: true,
        title: (
          <div className="text-[16px] text-r-neutral-title1 font-medium ">
            {t('page.approvals.component.RevokeButton.notSupport7702Title')}
          </div>
        ),
        className: 'am-revoke-info-modal modal-support-darkmode',
        content: (
          <div className="text-[15px] text-r-neutral-body text-center">
            {t('page.approvals.component.RevokeButton.notSupport7702Content')}
          </div>
        ),
        okText: t('global.ok'),
        okButtonProps: {
          block: true,
          className: 'h-[44px]',
        },
        onOk: () => {
          clearState();
        },
      });
      return;
    }

    await wallet.revokeEIP7702({
      chainList: selectedRows?.map((e) => e.chain),
    });

    // Listen for transaction completion to refresh delegation status
    const handleTxReload = () => {
      retry();
      eventBus.removeEventListener(EVENTS.RELOAD_TX, handleTxReload);
    };
    eventBus.addEventListener(EVENTS.RELOAD_TX, handleTxReload);

    clearState();
  };

  return {
    isLoading: loading,
    data: delegationAddresses,
    searchEIP7702Kw,
    setSearchEIP7702Kw,
    selectedRows,
    setSelectedRows,
    handleEIP7702Revoke,
  };
};
