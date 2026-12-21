import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { AddressPicker } from './AddressPicker';
import { AddressRow, isPinned, walletBalance } from './AddressRow';

/** All visible wallet accounts, in wallet order. The caller owns the switch. */
export function WalletAddressPicker({
  value,
  onSelect,
  onClose,
}: {
  value: Account;
  onSelect: (account: Account) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const {
    allSortedAccountList,
    highlightedAddresses,
    fetchAllAccounts,
    loadingAccounts,
  } = useAccounts();
  useEffect(() => {
    fetchAllAccounts();
  }, [fetchAllAccounts]);
  return (
    <AddressPicker
      title={t('page.terminal.addressSwitcher.label')}
      options={allSortedAccountList.map((account) => ({ account }))}
      loading={loadingAccounts}
      value={value}
      onSelect={onSelect}
      onClose={onClose}
      renderRow={({ account, selected, onSelect }) => (
        <AddressRow
          account={account}
          selected={selected}
          onSelect={onSelect}
          pinned={isPinned(account, highlightedAddresses)}
          balance={walletBalance(account)}
        />
      )}
    />
  );
}
