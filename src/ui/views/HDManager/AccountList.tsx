import { message, Table } from 'antd';
import React, { useEffect, useRef } from 'react';
import { ReactComponent as RcCopySVG } from 'ui/assets/icon-copy-cc.svg';
import { AddToRabby } from './AddToRabby';
import { MAX_ACCOUNT_COUNT } from './AdvancedSettings';
import { AccountListSkeleton } from './AccountListSkeleton';
import { UsedChain } from '@rabby-wallet/rabby-api/dist/types';
import { isSameAddress, splitNumberByStep, useWallet } from '@/ui/utils';
import dayjs from 'dayjs';
import { ReactComponent as RcArrowSVG } from 'ui/assets/ledger/arrow.svg';
import clsx from 'clsx';
import { HDManagerStateContext } from './utils';
import { AliasName } from './AliasName';
import { ChainList } from './ChainList';
import { HARDWARE_KEYRING_TYPES, KEYRING_CLASS } from '@/constant';
import { useImportMnemonicsStore } from '@/ui/state/importMnemonics';
import type { Account as ImportMnemonicsAccount } from '@/background/service/preference';
import { useTranslation } from 'react-i18next';
import { detectClientOS } from '@/ui/utils/os';
import { useQueryAccountsInfo } from './hooks/useQueryAccontsInfo';
import { InViewport } from './InViewport';
import { useMemoizedFn } from 'ahooks';
import { generateAliasName } from '@/utils/account';
import { copyTextToClipboard } from '@/ui/utils/clipboard';
import { uniqBy, values } from 'lodash';
import { ReactComponent as IconInfoCC } from '@/ui/assets/address/info-cc.svg';
const isWin32 = detectClientOS() === 'win32';

// The slots `.AccountList` in index.css styles. `.ant-table`, the scroll
// header and body, and the scrollbar cell have no slot and keep antd's class.
const TABLE_CLASS_NAMES = {
  header: { wrapper: 'account-list-thead', cell: 'account-list-cell' },
  body: {
    wrapper: 'account-list-tbody',
    row: 'account-list-row',
    cell: 'account-list-cell',
  },
};

export interface Account {
  address: string;
  balance?: number;
  index: number;
  chains?: UsedChain[];
  firstTxTime?: number;
  aliasName?: string;
}

export interface Props {
  loading: boolean;
  data?: Account[];
  preventLoading?: boolean;
  brand?: string;
}

export const AccountList: React.FC<Props> = ({
  loading,
  data,
  preventLoading,
}) => {
  const wallet = useWallet();
  const [list, setList] = React.useState<Account[]>(data || []);
  const currentAccountsRef = React.useRef<Account[]>([]);
  const {
    currentAccounts,
    selectedAccounts,
    setSelectedAccounts,
    isLazyImport,
    getCurrentAccounts,
    createTask,
    keyringId,
    removeCurrentAccount,
    updateCurrentAccountAliasName,
    updateSelectedAccountAliasName,
    keyring,
    tab,
    brand,
  } = React.useContext(HDManagerStateContext);
  const [loadNum, setLoadNum] = React.useState(0);
  const [hoverEnabled, setHoverEnabled] = React.useState(false);
  const firstPointerRef = useRef<{ x: number; y: number }>();

  useEffect(() => {
    currentAccountsRef.current = currentAccounts;
  }, [currentAccounts]);

  const { t } = useTranslation();

  const copy = React.useCallback(
    async (value: string) => {
      if (!(await copyTextToClipboard(value))) {
        return;
      }
      message.success({
        content: t('global.copied'),
        key: 'ledger-success',
      });
    },
    [t]
  );

  React.useEffect(() => {
    setList(data ?? []);
  }, [data]);

  const currentIndex = React.useMemo(() => {
    if (!preventLoading && list?.length) {
      return list.findIndex((item) => !item.address);
    }
    return -1;
  }, [list, preventLoading]);

  const handleAddAccount = React.useCallback(
    async (checked: boolean, account: Account, isHideToast?: boolean) => {
      if (checked) {
        await createTask(async () => {
          if (keyring === KEYRING_CLASS.MNEMONIC) {
            // The row was derived from this keyring, so it is authoritative;
            // re-seed the store's cache in case it was reset since loading.
            useImportMnemonicsStore.getState().memorizeQuriedAccounts({
              accounts: [
                {
                  address: account.address,
                  index: account.index,
                } as ImportMnemonicsAccount,
              ],
            });
            await useImportMnemonicsStore
              .getState()
              .setSelectedAccounts([account.address]);
            await useImportMnemonicsStore
              .getState()
              .confirmAllImportingAccountsAsync();
          } else {
            await wallet.unlockHardwareAccount(
              keyring,
              [account.index - 1],
              keyringId,
              brand
            );
          }
        });

        await createTask(() =>
          wallet.requestKeyring(keyring, 'setCurrentUsedHDPathType', keyringId)
        );

        // update current account list
        await createTask(() => getCurrentAccounts());
      } else {
        await createTask(() =>
          wallet.removeAddress(
            account.address,
            keyring,
            undefined,
            keyring !== KEYRING_CLASS.MNEMONIC &&
              keyring !== KEYRING_CLASS.HARDWARE.KEYSTONE &&
              keyring !== KEYRING_CLASS.HARDWARE.GRIDPLUS
          )
        );
        removeCurrentAccount(account.address);
      }

      return;
    },
    [
      keyring,
      keyringId,
      wallet,
      brand,
      createTask,
      getCurrentAccounts,
      removeCurrentAccount,
    ]
  );

  const handleSelectAccount = useMemoizedFn(
    async (checked: boolean, account: Account) => {
      const addressCount =
        uniqBy([...currentAccounts, ...selectedAccounts], (item) =>
          item.address.toLowerCase()
        ).length || 0;

      if (checked) {
        const accountWithAlias = { ...account };
        if (keyring === KEYRING_CLASS.MNEMONIC) {
          const index = (await wallet.getKeyringIndex(keyring, keyringId)) || 0;

          const alias = generateAliasName({
            keyringType: keyring,
            keyringCount: index,
            addressCount,
          });
          wallet.updateCacheAlias({
            address: account.address,
            name: alias,
          });
          accountWithAlias.aliasName = alias;
        } else {
          const { brandName } = Object.keys(HARDWARE_KEYRING_TYPES)
            .map((key) => HARDWARE_KEYRING_TYPES[key])
            .find((item) => item.type === keyring);
          const alias = generateAliasName({
            brandName: brand || brandName,
            keyringType: keyring,
            addressCount,
          });
          wallet.updateCacheAlias({
            address: account.address,
            name: alias,
          });
          accountWithAlias.aliasName = alias;
        }
        setSelectedAccounts((pre) => {
          return [...pre, accountWithAlias];
        });
      } else {
        setSelectedAccounts((pre) => {
          return pre.filter(
            (item) => !isSameAddress(item.address, account.address)
          );
        });
      }
    }
  );

  const handleChangeAliasName = useMemoizedFn(
    async (value: string, account?: Account) => {
      if (!account) {
        return;
      }
      await wallet.updateAlianName(account.address, value);
      if (tab === 'hd' && isLazyImport) {
        updateSelectedAccountAliasName(account.address, value);
      } else {
        updateCurrentAccountAliasName(account.address, value);
      }
    }
  );

  const isEmptySeedPhraseAccount =
    currentAccounts?.length === 0 && keyring === KEYRING_CLASS.MNEMONIC;
  // fake loading progress
  React.useEffect(() => {
    let timer;
    if (loading) {
      setLoadNum(0);
      timer = setInterval(() => {
        setLoadNum((num) => {
          const random = Math.floor(Math.random() * 10) + 10;
          return num + random > 99 ? 99 : num + random;
        });
      }, 1000);
    } else {
      setLoadNum(0);
      timer && clearInterval(timer);
    }
    return () => {
      setLoadNum(0);
      timer && clearInterval(timer);
    };
  }, [loading]);

  const {
    accountsMap,
    pendingMap,
    createQueryAccountJob,
  } = useQueryAccountsInfo();

  const initRef = useRef(false);

  useEffect(() => {
    if (initRef.current) {
      return;
    }
    if (tab === 'hd' && data?.[0]?.address) {
      if (isLazyImport && !selectedAccounts?.length) {
        handleSelectAccount(true, data[0]);
      }
      if (!isLazyImport && !currentAccounts?.length) {
        handleAddAccount(true, data[0], true);
      }
      initRef.current = true;
    }
  }, [isLazyImport, tab, data, selectedAccounts, currentAccounts]);

  return (
    <>
      {isEmptySeedPhraseAccount && (
        <>
          <div className="flex justify-center items-center">
            <div className="flex justify-center items-center gap-4 px-18 py-10 bg-r-neutral-card-1 rounded-[8px] text-r-neutral-body text-13 font-medium mb-[26px]">
              <IconInfoCC
                className="text-r-neutral-body w-14 h-14"
                viewBox="0 0 14 14"
              />
              <span>{t('page.newAddress.hd.nonAddr')}</span>
            </div>
          </div>
        </>
      )}
      <Table<Account>
        scroll={{ y: 'calc(100vh - 352px)' }}
        dataSource={list}
        rowKey={(record) => record.address || record.index}
        className={clsx(
          'AccountList',
          isWin32 && 'is-win32',
          hoverEnabled && 'hover-enabled'
        )}
        classNames={TABLE_CLASS_NAMES}
        onRow={() => ({
          // ignore synthetic moves from rows remounting under a still cursor
          onMouseMove: hoverEnabled
            ? undefined
            : (e) => {
                const p = firstPointerRef.current;
                if (!p) {
                  firstPointerRef.current = { x: e.screenX, y: e.screenY };
                } else if (p.x !== e.screenX || p.y !== e.screenY) {
                  setHoverEnabled(true);
                }
              },
        })}
        loading={
          !preventLoading && loading
            ? {
                description:
                  t('page.newAddress.hd.waiting') +
                  (loadNum ? ` - ${loadNum}%` : ''),
              }
            : false
        }
        pagination={false}
      >
        <Table.Column<Account>
          title={t('page.newAddress.hd.addToRabby')}
          key="add"
          render={(val, record) =>
            record.address ? (
              isLazyImport && tab === 'hd' ? (
                <AddToRabby
                  checked={selectedAccounts?.some((item) =>
                    isSameAddress(item.address, record.address)
                  )}
                  onChange={(val) => handleSelectAccount(val, record)}
                />
              ) : (
                <AddToRabby
                  checked={currentAccounts?.some((item) =>
                    isSameAddress(item.address, record.address)
                  )}
                  onChange={(val) => handleAddAccount(val, record)}
                />
              )
            ) : (
              <AccountListSkeleton width={52} />
            )
          }
          width={120}
          align="center"
          className="cell-add"
        />

        <Table.ColumnGroup
          title={
            <div className="column-group">
              {t('page.newAddress.hd.basicInformation')}
            </div>
          }
          className="column-group-wrap"
        >
          <Table.Column
            width={45}
            title="#"
            dataIndex="index"
            key="index"
            className="cell-index"
          />
          <Table.Column<Account>
            title={t('page.newAddress.hd.addresses')}
            dataIndex="address"
            key="address"
            render={(value: string, record, index) =>
              value ? (
                <div className="cell-address text-r-neutral-title-1">
                  <span>{value.toLowerCase()}</span>
                  <RcCopySVG
                    onClick={() => copy(value.toLowerCase())}
                    className="copy-icon"
                  />
                </div>
              ) : (
                <AccountListSkeleton align="left" height={28} width={300}>
                  {index === currentIndex
                    ? t('page.newAddress.hd.loadingAddress', [
                        index + 1,
                        MAX_ACCOUNT_COUNT,
                      ])
                    : ''}
                </AccountListSkeleton>
              )
            }
          />
          <Table.Column<Account>
            width={200}
            title={t('page.newAddress.hd.notes')}
            dataIndex="aliasName"
            key="aliasName"
            className="cell-note"
            render={(value, record) => {
              const account = (isLazyImport && tab === 'hd'
                ? selectedAccounts
                : currentAccounts
              )?.find((item) => isSameAddress(item.address, record.address));
              return !record.address ? (
                <AccountListSkeleton align="left" width={100} />
              ) : (
                <AliasName
                  address={record.address}
                  aliasName={account?.aliasName}
                  cacheAliasName={record?.aliasName}
                  disabled={!account}
                  onChange={(val) => handleChangeAliasName(val, record)}
                />
              );
            }}
          />
        </Table.ColumnGroup>

        <Table.ColumnGroup className="column-group-wrap">
          <Table.Column<Account>
            title={t('page.newAddress.hd.usedChains')}
            dataIndex="usedChains"
            key="usedChains"
            width={140}
            render={(value, record) => {
              const account =
                accountsMap[record.address?.toLowerCase()] || record;
              return (
                <InViewport
                  callback={() => {
                    createQueryAccountJob(record);
                  }}
                >
                  {!record.address ||
                  pendingMap[record.address?.toLowerCase()] ? (
                    <AccountListSkeleton width={100} />
                  ) : account.chains?.length ? (
                    <ChainList account={account} />
                  ) : (
                    '-'
                  )}
                </InViewport>
              );
            }}
          />
          <Table.Column<Account>
            title={t('page.newAddress.hd.firstTransactionTime')}
            dataIndex="firstTxTime"
            key="firstTxTime"
            width={160}
            render={(_, record) => {
              const account =
                accountsMap[record.address?.toLowerCase()] || record;
              const value = account.firstTxTime;
              return !record.address ||
                pendingMap[record.address?.toLowerCase()] ? (
                <AccountListSkeleton width={100} />
              ) : value && !isNaN(value) ? (
                dayjs.unix(value).format('YYYY-MM-DD')
              ) : (
                '-'
              );
            }}
          />
          <Table.Column<Account>
            title={t('page.newAddress.hd.balance')}
            dataIndex="balance"
            key="balance"
            width={200}
            ellipsis
            render={(balance, record) => {
              const account =
                accountsMap[record.address?.toLowerCase()] || record;
              return !record.address ||
                pendingMap[record.address?.toLowerCase()] ? (
                <AccountListSkeleton width={100} />
              ) : typeof account.balance === 'number' &&
                Number.isFinite(account.balance) ? (
                `$${splitNumberByStep(account.balance.toFixed(2))}`
              ) : (
                '-'
              );
            }}
          />
        </Table.ColumnGroup>
      </Table>
    </>
  );
};
