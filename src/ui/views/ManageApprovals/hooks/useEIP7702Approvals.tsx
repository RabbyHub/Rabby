import { findChainByEnum } from '@/utils/chain';
import { CHAINS_ENUM } from '@/types/chain';

import { Account } from '@/background/service/preference';
import { KEYRING_TYPE } from '@/constant';
import { getEIP7702RevokeSupportedChains } from '@/constant/eip7702';
import { useWallet } from '@/ui/utils';
import { useRequest } from 'ahooks';
import PQueue from 'p-queue';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

const EIP7702SupportedAccountType = [
  KEYRING_TYPE.SimpleKeyring,
  KEYRING_TYPE.HdKeyring,
];

type EIP7702Delegated = {
  chain: CHAINS_ENUM;
  delegatedAddress: string;
  address: string;
  alias: string;
  list: EIP7702Delegated[];
};

async function checkEIP7702Delegation({
  address,
  chains,
  concurrency = 10,
  wallet,
}: {
  address: string;
  chains: CHAINS_ENUM[];
  concurrency?: number;
  wallet: ReturnType<typeof useWallet>;
}): Promise<({ delegatedAddress: string; chain: CHAINS_ENUM } | undefined)[]> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    throw new Error('Invalid Ethereum address');
  }

  const queue = new PQueue({ concurrency });

  const tasks = chains
    .filter((chain) => {
      const chainInfo = findChainByEnum(chain);
      return !!chainInfo;
    })
    .map((chain) => async () => {
      const chainInfo = findChainByEnum(chain)!;

      try {
        const code = await wallet.requestETHRpc<string>(
          {
            method: 'eth_getCode',
            params: [address, 'latest'],
          },
          chainInfo!.serverId
        );

        if (!code || code === '0x') {
          console.log(
            `[${chainInfo.name}] No delegate code found for address ${address}. Likely a plain EOA.`
          );
          return;
        }

        if (code.startsWith('0xef0100')) {
          const delegatedAddress = '0x' + code.slice(8);
          console.log(
            `[${chainInfo.name}] EIP-7702 delegation detected! Delegate address: ${delegatedAddress}`
          );

          return {
            delegatedAddress,
            chain: chainInfo.enum,
          };
        }
        return;
      } catch (error) {
        console.error(
          `[${chainInfo.name}] Error querying address:`,
          (error as Error).message
        );
        return;
      }
    });

  return await queue.addAll(tasks);
}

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

  const { data: value, loading, error } = useRequest(
    async () => {
      if (!isActive || !accountAddress || !wallet.requestETHRpc) {
        return [];
      }
      return await checkEIP7702Delegation({
        address: accountAddress,
        chains: getEIP7702RevokeSupportedChains(),
        wallet,
      });
    },
    {
      refreshDeps: [accountAddress, isActive, refreshKey, wallet],
    }
  );

  const delegationAddresses = useMemo(() => {
    if (!currentAccount) {
      return [];
    }

    return (error ? [] : value || [])
      ?.filter((item) => !!item)
      .map(
        (e, _, arr) =>
          (({
            ...e!,
            address: currentAccount.address,
            alias: currentAccount.alianName,
            list: arr,
          } as any) as EIP7702Delegated)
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

const EIP7702ApprovalsContext = React.createContext<EIP7702ApprovalsContextValue>(
  {
    isLoading: false,
    data: [],
    totalCount: 0,
    isSupportedAccount: false,
    selectedRows: [],
    setSelectedRows: () => {},
    refresh: () => {},
    handleEIP7702Revoke: async () => {},
  }
);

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
  const isSupportedAccount = useMemo(() => {
    if (!account?.type) {
      return false;
    }
    return EIP7702SupportedAccountType.includes(account.type as any);
  }, [account?.type]);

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
