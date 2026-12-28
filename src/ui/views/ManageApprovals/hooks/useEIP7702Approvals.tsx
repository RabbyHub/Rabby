import { Account } from '@/background/service/preference';
import { getEIP7702RevokeSupportedChains } from '@/constant/eip7702';
import { useWallet } from '@/ui/utils';
import {
  checkEIP7702Delegation,
  EIP7702Delegated,
  isEIP7702SupportedAccountType,
  toEIP7702DelegatedRows,
} from '@/ui/utils/approvals/eip7702';
import { useRequest } from 'ahooks';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

const useEIP7702ApprovalsQuery = ({
  isActive,
  account,
  refreshKey,
}: {
  isActive: boolean;
  account: Account | null;
  refreshKey: number;
}) => {
  const currentAccount = account;
  const { address: accountAddress } = currentAccount || {};
  const wallet = useWallet();

  const [selectedRows, setSelectedRows] = useState<EIP7702Delegated[]>([]);

  const {
    data: value,
    loading,
    error,
  } = useRequest(
    async () => {
      if (!isActive || !accountAddress || !wallet.requestETHRpc) {
        return [];
      }
      return await checkEIP7702Delegation(
        accountAddress,
        getEIP7702RevokeSupportedChains(),
        wallet.requestETHRpc
      );
    },
    {
      refreshDeps: [accountAddress, isActive, refreshKey, wallet],
    }
  );

  const delegationAddresses = useMemo(() => {
    if (!currentAccount) {
      return [];
    }

    return toEIP7702DelegatedRows(
      (error ? [] : value || []).filter((item) => !!item),
      currentAccount
    );
  }, [error, value, currentAccount]);

  const clearState = () => {
    setSelectedRows([]);
  };

  const handleEIP7702Revoke = async () => {
    if (!accountAddress || !currentAccount) {
      return;
    }

    if (!selectedRows.length) {
      return;
    }

    await wallet.revokeEIP7702V2({
      chainList: selectedRows?.map((e) => e.chain),
    });

    clearState();
  };

  return {
    isLoading: loading,
    data: delegationAddresses,
    selectedRows,
    setSelectedRows,
    handleEIP7702Revoke,
  };
};

const buildDelegationKey = (item: EIP7702Delegated) =>
  `${item.chain}:${item.delegatedAddress?.toLowerCase() || ''}`;

type EIP7702ApprovalsContextValue = {
  isLoading: boolean;
  data: EIP7702Delegated[];
  totalCount: number;
  isSupportedAccount: boolean;
  selectedRows: EIP7702Delegated[];
  setSelectedRows: React.Dispatch<React.SetStateAction<EIP7702Delegated[]>>;
  refresh: () => void;
  handleEIP7702Revoke: () => Promise<void>;
};

const EIP7702ApprovalsContext =
  React.createContext<EIP7702ApprovalsContextValue>({
    isLoading: false,
    data: [],
    totalCount: 0,
    isSupportedAccount: false,
    selectedRows: [],
    setSelectedRows: () => {},
    refresh: () => {},
    handleEIP7702Revoke: async () => {},
  });

export function useEIP7702Approvals() {
  return React.useContext(EIP7702ApprovalsContext);
}

export function EIP7702ApprovalsProvider({
  account,
  isActive,
  prefetch = false,
  children,
}: React.PropsWithChildren<{
  account: Account | null;
  isActive: boolean;
  prefetch?: boolean;
}>) {
  const [refreshKey, setRefreshKey] = useState(0);
  const shouldQuery = isActive || prefetch;

  const {
    isLoading,
    data,
    selectedRows,
    setSelectedRows,
    handleEIP7702Revoke,
  } = useEIP7702ApprovalsQuery({
    isActive: shouldQuery,
    account,
    refreshKey,
  });
  const totalCount = data.length;
  const isSupportedAccount = isEIP7702SupportedAccountType(account?.type);

  const clearSelectedRows = useCallback(() => {
    setSelectedRows([]);
  }, [setSelectedRows]);

  const refresh = useCallback(() => {
    clearSelectedRows();
    setRefreshKey((prev) => prev + 1);
  }, [clearSelectedRows]);

  useEffect(() => {
    if (!isActive) {
      clearSelectedRows();
    }
  }, [isActive, clearSelectedRows]);

  useEffect(() => {
    if (!selectedRows.length || !data.length) {
      if (selectedRows.length && !data.length) {
        clearSelectedRows();
      }
      return;
    }

    const dataKeySet = new Set(data.map(buildDelegationKey));
    const nextSelected = selectedRows.filter((item) =>
      dataKeySet.has(buildDelegationKey(item))
    );
    if (nextSelected.length !== selectedRows.length) {
      setSelectedRows(nextSelected);
    }
  }, [data, selectedRows, setSelectedRows, clearSelectedRows]);

  const value = useMemo<EIP7702ApprovalsContextValue>(
    () => ({
      isLoading,
      data,
      totalCount,
      isSupportedAccount,
      selectedRows,
      setSelectedRows,
      refresh,
      handleEIP7702Revoke,
    }),
    [
      isLoading,
      data,
      totalCount,
      isSupportedAccount,
      selectedRows,
      setSelectedRows,
      refresh,
      handleEIP7702Revoke,
    ]
  );

  return (
    <EIP7702ApprovalsContext.Provider value={value}>
      {children}
    </EIP7702ApprovalsContext.Provider>
  );
}
