import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { isSameAccount } from '@/utils/account';
import { AccountLabel } from '../AccountLabel';
import {
  SelectorDialog,
  SelectorLoading,
  SelectorOption,
  SelectorStatus,
} from '../SelectorDialog';

type AddressOption = {
  account: Account;
  detail?: React.ReactNode;
};

type AddressRowProps = {
  account: Account;
  selected: boolean;
  onSelect: (account: Account) => void;
};

export function AddressPicker({
  title,
  options,
  loading,
  renderRow,
  value,
  onSelect,
  onClose,
}: {
  title: string;
  options: AddressOption[];
  loading?: boolean;
  renderRow?: (props: AddressRowProps) => React.ReactNode;
  value?: Account;
  onSelect: (account: Account) => void;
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
    <SelectorDialog<Account>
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
            {rows.map(({ account, detail }) => {
              const key = [
                account.type,
                account.brandName,
                account.address,
              ].join(':');
              const selected = !!value && isSameAccount(value, account);
              if (renderRow) {
                return (
                  <React.Fragment key={key}>
                    {renderRow({ account, selected, onSelect: choose })}
                  </React.Fragment>
                );
              }
              return (
                <SelectorOption
                  key={key}
                  selected={selected}
                  onClick={() => choose(account)}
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
              );
            })}
          </ul>
        ) : loading && !options.length ? (
          <SelectorLoading />
        ) : (
          <SelectorStatus>
            {t('component.AccountSearchInput.noMatchAddress')}
          </SelectorStatus>
        )
      }
    </SelectorDialog>
  );
}
