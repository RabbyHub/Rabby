import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { gasAccountActions } from '@/ui/state/gasAccount';
import { formatUsdValue } from '@/ui/utils/number';
import { useGasAccountList } from '@/ui/views/GasAccount/hooks/useGasAccountList';
import { AddressMenu } from '../../../components/AddressPicker/AddressMenu';

function refreshDiscovery() {
  // Reuse the same cache as the extension when reopening the list.
  gasAccountActions.discoverRuntimeState().catch((error) => {
    console.error('[terminal] failed to refresh Gas Account list', error);
  });
}

export function AccountSwitcher({
  account,
  accountId,
  balance,
  disabled,
  onSelect,
}: {
  account?: Account;
  accountId?: string;
  balance?: number;
  disabled?: boolean;
  onSelect: (account: Account) => void;
}) {
  const { t } = useTranslation();
  const list = useGasAccountList(true);
  const address = accountId || account?.address;
  if (!address && !list.length) return null;

  // A session can outlive its local keyring. Never substitute a payment wallet.
  const current =
    account?.address.toLowerCase() === address?.toLowerCase()
      ? account
      : undefined;
  const matches = (candidate: Account) =>
    candidate.address.toLowerCase() === address?.toLowerCase() &&
    (!current || candidate.type === current.type);
  const active =
    list.find(
      (row) =>
        matches(row.account) &&
        row.account.brandName?.toLowerCase() ===
          current?.brandName?.toLowerCase()
    ) ?? list.find((row) => matches(row.account));
  const canSwitch = list.some((row) => !accountId || !matches(row.account));
  const gasBalance = balance ?? active?.gasBalance;

  return (
    <AddressMenu
      account={active?.account ?? current}
      disabled={disabled}
      onSelect={onSelect}
      menu={{
        label: t('page.terminal.more.gasAccount'),
        balanceLabel: t('page.gasAccount.gasBalance'),
        triggerFallback: address
          ? t('page.terminal.more.gasAccount')
          : t('page.gasAccount.switchAccount'),
        onOpen: refreshDiscovery,
        rows: canSwitch
          ? list.map((row) => {
              // The signed-in balance may be fresher than discovery's cache.
              const value = row === active ? gasBalance : row.gasBalance;
              return {
                account: row.account,
                balance: value == null ? '—' : formatUsdValue(value),
              };
            })
          : [],
      }}
    />
  );
}
