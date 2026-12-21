import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { AccountLabel } from './AccountLabel';
import {
  SelectorDialog,
  SelectorOption,
  SelectorStatus,
} from './SelectorDialog';

type AddressOption = {
  account: Account;
  detail?: React.ReactNode;
};

export function AddressPicker({
  title,
  options,
  value,
  onSelect,
  onClose,
}: {
  title: string;
  options: AddressOption[];
  value?: string;
  onSelect: (address: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const rows = options.filter(
    ({ account }) =>
      account.address.toLowerCase().includes(needle) ||
      account.alianName?.toLowerCase().includes(needle)
  );

  return (
    <SelectorDialog<string>
      title={title}
      placeholder={t('page.swap.search-by-name-address')}
      search={search}
      onSearch={setSearch}
      onSelect={onSelect}
      onClose={onClose}
    >
      {(choose) =>
        rows.length ? (
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {rows.map(({ account, detail }) => (
              <SelectorOption
                key={account.address}
                selected={
                  value?.toLowerCase() === account.address.toLowerCase()
                }
                onClick={() => choose(account.address)}
              >
                <span title={account.address} className="min-w-0 flex-1">
                  <AccountLabel
                    account={account}
                    iconClassName="h-28 w-28"
                    className="gap-10 font-medium"
                  />
                </span>
                {detail != null && (
                  <span className="shrink-0 text-term-text-body tabular-nums">
                    {detail}
                  </span>
                )}
              </SelectorOption>
            ))}
          </ul>
        ) : (
          <SelectorStatus>
            {t('component.AccountSearchInput.noMatchAddress')}
          </SelectorStatus>
        )
      }
    </SelectorDialog>
  );
}
