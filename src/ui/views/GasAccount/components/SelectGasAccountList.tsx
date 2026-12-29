import { Account } from '@/background/service/preference';
import { KEYRING_CLASS } from '@/constant';
import { useRabbySelector } from '@/ui/store';
import { formatUsdValue, useAlias } from '@/ui/utils';
import { sortAccountsByBalance } from '@/ui/utils/account';
import { sortBy } from 'lodash';
import React, { ReactNode, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useBrandIcon } from '@/ui/hooks/useBrandIcon';
import { AddressViewer, Empty, Item } from '@/ui/component';
import { Virtuoso } from 'react-virtuoso';
import { IDisplayedAccountWithBalance } from '@/ui/state/accountToDisplay';
import { CopyChecked } from '@/ui/component/CopyChecked';
import clsx from 'clsx';
import IconCheck from 'ui/assets/check-3.svg';
import { isSameAccount } from '@/utils/account';
import { useGasAccountInfoV2, useGasAccountSign } from '../hooks';

type GasAccountListRow = {
  account: IDisplayedAccountWithBalance;
  /** undefined when discovery found no balance for the address */
  gasBalance?: number;
};

export const SelectGasAccountList = ({
  onChange,
  value: selectedAccount,
  title,
  listFooter,
  listHeader,
  isGasAccount,
}: {
  onChange?: (account: Account) => void;
  value?: Account;
  title?: string;
  listFooter?: ReactNode;
  listHeader?: ReactNode;
  isGasAccount?: boolean;
}) => {
  const { t } = useTranslation();
  const { accountsWithGasAccountBalance } = useGasAccountSign();

  const accounts = useRabbySelector((s) => s.accountToDisplay.accountsList);

  const _list = React.useMemo(
    () =>
      sortAccountsByBalance(
        [...accounts].filter(
          (a) =>
            a.type !== KEYRING_CLASS.WATCH &&
            a.type !== KEYRING_CLASS.GNOSIS &&
            a.type !== KEYRING_CLASS.CoboArgus
        )
      ),
    [accounts]
  );

  const list = useMemo<GasAccountListRow[]>(() => {
    if (!isGasAccount) {
      return _list.map((account) => ({ account }));
    }
    // a gas account belongs to an address, so every keyring holding the address
    // shares its balance
    const balances = new Map(
      accountsWithGasAccountBalance.map((item) => [
        item.address.toLowerCase(),
        item.balance,
      ])
    );
    // stable sort: addresses without a balance keep the total asset order
    return sortBy(
      _list.map((account) => ({
        account,
        gasBalance: balances.get(account.address.toLowerCase()),
      })),
      (row) => -(row.gasBalance || 0)
    );
  }, [_list, accountsWithGasAccountBalance, isGasAccount]);

  const renderRow = useCallback(
    (_: number, row: GasAccountListRow) => {
      // The row is exactly fixedItemHeight (68) tall: the 12px gap is
      // bottom padding, which stays inside the box Virtuoso positions.
      return (
        <div className="pb-12">
          <AccountItem
            onChange={onChange}
            account={row.account}
            gasBalance={row.gasBalance}
            isGasAccount={isGasAccount}
            isSelected={
              !!selectedAccount && isSameAccount(row.account, selectedAccount)
            }
          />
        </div>
      );
    },
    [isGasAccount, onChange, selectedAccount]
  );

  return (
    <>
      <div className="w-full flex justify-between px-20 mb-8 text-r-neutral-foot">
        <div>{t('page.gasAccount.gasAccountList.address')}</div>
        <div>{t('page.gasAccount.gasBalance')}</div>
      </div>
      <div className="w-full flex flex-1 flex-col px-20 overflow-auto">
        {list.length ? (
          <Virtuoso
            data={list}
            style={{ height: '100%' }}
            totalCount={list.length}
            fixedItemHeight={56 + 12}
            computeItemKey={(_, { account }) =>
              `${account.address}-${account.type}-${account.brandName}`
            }
            itemContent={renderRow}
            components={{
              Footer: () => <div className="h-[36px] w-full" />,
            }}
          />
        ) : (
          <Empty
            className="mt-[75px]"
            title={
              <span className="text-14 text-r-neutral-foot text-center">
                {t('page.manageAddress.no-address')}
              </span>
            }
          />
        )}
      </div>
    </>
  );
};

/** the gas account balance, not the account's on-chain balance */
const GasAccountBalance = ({ gasBalance }: { gasBalance?: number }) => {
  if (!gasBalance) {
    return null;
  }
  return (
    <div className="text-13 font-medium text-r-neutral-title1">
      {formatUsdValue(gasBalance)}
    </div>
  );
};

function AccountItem(props: {
  account: IDisplayedAccountWithBalance;
  gasBalance?: number;
  isGasAccount?: boolean;
  isSelected?: boolean;
  onChange?: (account: Account) => void;
}) {
  const { account, isGasAccount, isSelected } = props;
  // Discovery only queries the addresses with the most assets, so a row without
  // a balance may simply not have been queried. Only rows on screen are mounted.
  const { value: gasAccountInfo } = useGasAccountInfoV2({
    address: account.address,
    enabled: !!isGasAccount && props.gasBalance === undefined,
  });
  const gasBalance =
    props.gasBalance ??
    (gasAccountInfo?.account?.no_register
      ? undefined
      : gasAccountInfo?.account?.balance);
  const addressTypeIcon = useBrandIcon({
    address: account.address,
    brandName: account.brandName,
    type: account.type,
    forceLight: false,
  });
  const [_alias] = useAlias(account.address);
  const alias = _alias || (account as { aliasName?: string })?.aliasName;
  return (
    <Item
      onClick={() => {
        props?.onChange?.(account);
      }}
      px={16}
      py={0}
      // the current account looks the way Item does on hover
      bgColor={
        isSelected
          ? 'var(--r-blue-light-2, #eef1ff)'
          : 'var(--r-neutral-card1, #F2F4F7)'
      }
      className={clsx(
        'h-[56px] rounded-[6px]',
        isSelected && 'border-r-blue-default'
      )}
      left={<img src={addressTypeIcon} className={'w-[24px] h-[24px]'} />}
      right={
        <div className="ml-auto pl-10 shrink-0">
          <GasAccountBalance gasBalance={gasBalance} />
        </div>
      }
    >
      <div className="ml-10 min-w-0">
        <div className="flex items-center gap-6">
          <span className="text-13 font-medium text-r-neutral-title-1 truncate">
            {alias}
          </span>
          {isSelected && <img src={IconCheck} className="w-16 h-16 shrink-0" />}
        </div>
        <div className="flex items-center">
          <AddressViewer
            address={account.address}
            showArrow={false}
            className={'text-r-neutral-body'}
          />
          <CopyChecked
            addr={account.address}
            className={clsx(
              'w-[14px] h-[14px] ml-4 text-14 textgre cursor-pointer'
            )}
            // copyClassName={clsx()}
            checkedClassName={clsx('text-r-green-default')}
          />
        </div>
      </div>
    </Item>
  );
}
