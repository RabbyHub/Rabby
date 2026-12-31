import { Account } from '@/background/service/preference';
import { formatUsdValue, useAlias } from '@/ui/utils';
import React, { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useBrandIcon } from '@/ui/hooks/useBrandIcon';
import { AddressViewer, Item } from '@/ui/component';
import { Virtuoso } from 'react-virtuoso';
import { IDisplayedAccountWithBalance } from '@/ui/state/accountToDisplay';
import { CopyChecked } from '@/ui/component/CopyChecked';
import clsx from 'clsx';
import { useGasAccountList } from '../hooks/useGasAccountList';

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
  const list = useGasAccountList(!!isGasAccount);

  return (
    <>
      <div className="w-full flex justify-between px-20 mb-8 text-r-neutral-foot">
        <div>{t('page.gasAccount.gasAccountList.address')}</div>
        <div>{t('page.gasAccount.gasBalance')}</div>
      </div>
      <div className="w-full flex flex-1 flex-col px-20 overflow-auto">
        <Virtuoso
          data={list}
          style={{ height: '100%' }}
          totalCount={list.length}
          fixedItemHeight={56 + 12}
          itemContent={React.useCallback(
            (_, row: typeof list[number]) => {
              // The row is exactly fixedItemHeight (68) tall: the 12px gap is
              // bottom padding, which stays inside the box Virtuoso positions.
              return (
                <div className="pb-12">
                  <AccountItem
                    onChange={onChange}
                    account={row.account}
                    gasBalance={row.gasBalance}
                  />
                </div>
              );
            },
            [onChange]
          )}
          components={{
            Footer: () => <div className="h-[36px] w-full" />,
          }}
        />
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
  onChange?: (account: Account) => void;
}) {
  const { account, gasBalance } = props;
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
      bgColor="var(--r-neutral-card1, #F2F4F7)"
      className="h-[56px] rounded-[6px]"
      left={<img src={addressTypeIcon} className={'w-[24px] h-[24px]'} />}
      right={
        <div className="ml-auto">
          <GasAccountBalance gasBalance={gasBalance} />
        </div>
      }
    >
      <div className="ml-10">
        <div className="text-13 font-medium text-r-neutral-title-1">
          {alias}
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
