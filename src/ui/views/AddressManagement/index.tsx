import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory, useLocation } from 'react-router-dom';
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso';
import { PageHeader } from 'ui/component';
import AddressItem from './AddressItem';
import { ReactComponent as RcIconPinned } from 'ui/assets/icon-pinned.svg';
import { ReactComponent as RcIconPinnedFill } from 'ui/assets/icon-pinned-fill.svg';

import './style.css';
import { obj2query } from '@/ui/utils/url';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import clsx from 'clsx';
import { ReactComponent as RcIconAddAddress } from '@/ui/assets/address/new-address.svg';
import { ReactComponent as RcIconRight } from '@/ui/assets/address/right.svg';
import { ReactComponent as RcNoMatchedAddress } from '@/ui/assets/address/no-matched-addr.svg';

import { EVENTS, KEYRING_CLASS } from '@/constant';
import { useDebounceFn, useRequest, useMount } from 'ahooks';
import { SessionStatusBar } from '@/ui/component/WalletConnect/SessionStatusBar';
import { LedgerStatusBar } from '@/ui/component/ConnectStatus/LedgerStatusBar';
import { GridPlusStatusBar } from '@/ui/component/ConnectStatus/GridPlusStatusBar';
import useSyncStaleValue from '@/ui/hooks/useDebounceValue';
// import { AddressSortIconMapping, AddressSortPopup } from './SortPopup';
import { IDisplayedAccountWithBalance } from '@/ui/state/accountToDisplay';
import { SortInput } from './SortInput';
import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import { KeystoneStatusBar } from '@/ui/component/ConnectStatus/KeystoneStatusBar';
import dayjs from 'dayjs';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { useWallet } from '@/ui/utils';
import { useCheckSeedPhraseBackup } from '@/ui/utils/useCheckSeedPhraseBackup';
import { useEnterPassphraseModal } from '@/ui/hooks/useEnterPassphraseModal';
import AuthenticationModal from '@/ui/component/AuthenticationModal';
import { UI_TYPE } from '@/constant/ui';
import { ReactComponent as RcIconArrowRight14 } from '@/ui/assets/address/arrow-right-14.svg';
import { useMemoizedFn } from 'ahooks';
import browser from 'webextension-polyfill';

function NoAddressUI() {
  const { t } = useTranslation();

  return (
    <div className="no-address min-h-[100vh] bg-r-neutral-bg-2 px-20 pt-[90px] pb-[30px]">
      <ThemeIcon
        className="no-data-image w-[52px] h-[52px]"
        src={RcNoMatchedAddress}
      />
      <p className="text-14 text-r-neutral-body mt-[24px]">
        {t('page.manageAddress.no-address')}
      </p>
    </div>
  );
}

function NoSearchedAddressUI() {
  const { t } = useTranslation();

  return (
    <div className="no-matched-address">
      <ThemeIcon
        className="no-data-image w-[52px] h-[52px]"
        src={RcNoMatchedAddress}
      />
      <p className="text-14 text-r-neutral-body mt-[24px]">
        {t('page.manageAddress.no-match')}
      </p>
    </div>
  );
}

const AddressManagement = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const location = useLocation();
  const enableSwitch = location.pathname === '/switch-address';
  const dispatch = useRabbyDispatch();

  const {
    sortedAccountsList,
    watchSortedAccountsList,
    addressSortStore,
    accountsList,
    highlightedAddresses,
    fetchAllAccounts,
    loadingAccounts,
    allSortedAccountList,
  } = useAccounts();
  const [searchKeyword, setSearchKeyword] = React.useState(
    addressSortStore?.search || ''
  );
  const debouncedSearchKeyword = useSyncStaleValue(searchKeyword, 250);
  const wallet = useWallet();

  const { accountList, filteredAccounts, noAnyAccount, noAnySearchedAccount } =
    useMemo(() => {
      const result = {
        accountList: allSortedAccountList,
        filteredAccounts: [] as typeof sortedAccountsList,
        noAnyAccount: false,
        noAnySearchedAccount: false,
      };

      result.filteredAccounts = [...result.accountList];
      if (addressSortStore.sortType === 'addressType') {
        result.filteredAccounts = sortedAccountsList;
      }

      if (debouncedSearchKeyword) {
        const lKeyword = debouncedSearchKeyword.toLowerCase();

        if (addressSortStore.sortType === 'addressType') {
          result.filteredAccounts = (
            result.filteredAccounts as IDisplayedAccountWithBalance[][]
          )
            .map((group) =>
              group.filter((account) => {
                const lowerAddress = account.address.toLowerCase();
                const aliasName = account.alianName?.toLowerCase();
                let addrIncludeKw = false;
                if (lKeyword.replace(/^0x/, '').length >= 2) {
                  addrIncludeKw = account.address
                    .toLowerCase()
                    .includes(lKeyword.toLowerCase());
                }

                return (
                  lowerAddress === lKeyword ||
                  aliasName?.includes(lKeyword) ||
                  addrIncludeKw
                );
              })
            )
            .filter((group) => group.length > 0);
        } else {
          result.filteredAccounts = result.accountList.filter((account) => {
            const lowerAddress = account.address.toLowerCase();
            const aliasName = account.alianName?.toLowerCase();
            let addrIncludeKw = false;
            if (lKeyword.replace(/^0x/, '').length >= 2) {
              addrIncludeKw = account.address
                .toLowerCase()
                .includes(lKeyword.toLowerCase());
            }

            return (
              lowerAddress === lKeyword ||
              aliasName?.includes(lKeyword) ||
              addrIncludeKw
            );
          });
        }
      }

      result.noAnyAccount = result.accountList.length <= 0 && !loadingAccounts;
      result.noAnySearchedAccount =
        result.filteredAccounts.length <= 0 && !loadingAccounts;

      return result;
    }, [
      sortedAccountsList,
      debouncedSearchKeyword,
      addressSortStore.sortType,
      allSortedAccountList,
      loadingAccounts,
    ]);

  useMount(() => {
    fetchAllAccounts();
  });

  const {
    runAsync: handleUpdateAllBalance,
    loading: isUpdateAllBalanceLoading,
  } = useRequest(() => dispatch.accountToDisplay.updateAllBalance(), {
    manual: true,
    // onError: (e) => {
    //   message.error('Update balance failed');
    // },
  });

  const currentAccount = useRabbySelector((s) => s.account.currentAccount);

  const { hasBackup } = useCheckSeedPhraseBackup(
    {
      address: currentAccount?.address || '',
      type: currentAccount?.type || '',
    },
    {
      refreshOnWindowFocus: true,
    }
  );

  const invokeEnterPassphrase = useEnterPassphraseModal('address');

  const handleBackupSeedPhrase = useMemoizedFn(async () => {
    const address = currentAccount?.address;
    if (!address) return;

    let data = '';
    if (UI_TYPE.isDesktop) {
      await wallet.setPageStateCache({
        path: '/switch-address',
        params: {
          action: 'address-backup',
          backupType: 'mneonics',
        },
        states: {
          action: 'address-backup',
        },
      });
      try {
        await browser.action.openPopup();
      } catch (e) {
        console.error('open popup failed', e);
      }
    } else {
      await AuthenticationModal({
        confirmText: t('global.confirm'),
        cancelText: t('global.Cancel'),
        title: t('page.addressDetail.backup-seed-phrase'),
        validationHandler: async (password: string) => {
          await invokeEnterPassphrase(address);
          data = await wallet.getMnemonics(password, address);
        },
        onFinished() {
          history.push({
            pathname: '/settings/address-backup/mneonics',
            state: {
              data: data,
              goBack: true,
            },
          });
        },
        onCancel() {},
        wallet,
      });
    }
  });

  const currentAccountIndex = useMemo(() => {
    if (!currentAccount || !enableSwitch) {
      return -1;
    }
    return accountList.findIndex((e) =>
      (['address', 'brandName', 'type'] as const).every(
        (key) => e[key]?.toLowerCase() === currentAccount[key]?.toLowerCase()
      )
    );
  }, [accountList, currentAccount, enableSwitch]);

  const gotoAddAddress = useCallback(() => {
    history.push('/add-address');
  }, [history]);

  const gotoManageAddress = useCallback(() => {
    history.push('/settings/address?back=true');
  }, [history]);

  const switchAccount = useCallback(
    async (account: (typeof accountsList)[number]) => {
      await dispatch.account.changeAccountAsync(account);
      history.push('/dashboard');
    },
    [dispatch.account, history]
  );

  const AddNewAddressColumn = useMemo(() => {
    return (
      <div
        onClick={gotoAddAddress}
        className="address-add-button mt-20 h-[52px] flex items-center justify-center gap-[8px] rounded-lg cursor-pointer transition-colors"
      >
        <RcIconAddAddress className={clsx('w-[20px] h-[20px]')} />

        <span className="text-13 font-medium">
          {t('page.manageAddress.addNewAddress')}
        </span>
      </div>
    );
  }, [gotoAddAddress, t]);

  const renderRow = useCallback(
    (
      index: number,
      account: (typeof accountsList)[number] | typeof accountsList
    ) => {
      const isLast = index === filteredAccounts.length - 1;
      // The last non-watch address, followed by a gap before the watch-only
      // ones. The index is from the unfiltered list, so a search can move it.
      const isLastNormal = index === sortedAccountsList.length - 1;
      // Rows size themselves: AddressItem is 52px, and this padding makes a
      // 60px pitch, 16px more after the last non-watch address, and 24px of
      // bottom space under the add-address button on the last row.
      const rowPadding = isLast
        ? isLastNormal
          ? 'pb-[48px]'
          : 'pb-32'
        : isLastNormal
          ? 'pb-24'
          : 'pb-8';

      const render = (
        account: (typeof accountsList)[number],
        isGroup = false
      ) => {
        const favorited = highlightedAddresses.some(
          (highlighted) =>
            account.address === highlighted.address &&
            account.brandName === highlighted.brandName
        );

        return (
          <>
            <div
              className={clsx(
                'address-wrap-with-padding px-[20px]',
                isGroup ? 'row-group' : rowPadding
              )}
              key={account.address}
            >
              <AddressItem
                balance={account.balance}
                address={account.address}
                type={account.type}
                brandName={account.brandName}
                alias={account.alianName}
                isUpdatingBalance={isUpdateAllBalanceLoading}
                extra={
                  <div
                    className={clsx(
                      'icon-star border-none px-0',
                      favorited
                        ? 'is-active'
                        : 'opacity-0 group-hover:opacity-100'
                    )}
                    onClick={(e) => {
                      e.stopPropagation();
                      dispatch.addressManagement.toggleHighlightedAddressAsync({
                        address: account.address,
                        brandName: account.brandName,
                      });
                      wallet.emitEvent(EVENTS.RELOAD_ACCOUNT_LIST);
                    }}
                  >
                    <ThemeIcon
                      className="w-[13px] h-[13px]"
                      src={favorited ? RcIconPinnedFill : RcIconPinned}
                    />
                  </div>
                }
                onClick={() => {
                  history.push(
                    `/settings/address-detail?${obj2query({
                      address: account.address,
                      type: account.type,
                      brandName: account.brandName,
                      byImport: account.byImport || '',
                    })}`
                  );
                }}
                onSwitchCurrentAccount={() => {
                  switchAccount(account);
                }}
                enableSwitch={enableSwitch}
              />

              {!isGroup && isLast ? AddNewAddressColumn : null}
            </div>
          </>
        );
      };

      if (addressSortStore.sortType === 'addressType') {
        // 20px between groups, plus 24px under the add-address button.
        return (
          <div
            className={clsx(
              'address-type-container',
              isLast ? 'pb-[44px]' : 'pb-20'
            )}
          >
            {(account as typeof accountsList)?.map((e) => render(e, true))}
            {isLast ? <div className="mx-20">{AddNewAddressColumn}</div> : null}
          </div>
        );
      }

      return render(account as (typeof accountsList)[number]);
    },
    [
      highlightedAddresses,
      isUpdateAllBalanceLoading,
      switchAccount,
      addressSortStore?.sortType,
      dispatch?.addressManagement?.toggleHighlightedAddressAsync,
      filteredAccounts.length,
      sortedAccountsList.length,
    ]
  );

  const isWalletConnect =
    accountList[currentAccountIndex]?.type === KEYRING_CLASS.WALLETCONNECT;
  const isLedger =
    accountList[currentAccountIndex]?.type === KEYRING_CLASS.HARDWARE.LEDGER;
  const isKeystone = accountList[currentAccountIndex]?.brandName === 'Keystone';
  const isGridPlus =
    accountList[currentAccountIndex]?.type === KEYRING_CLASS.HARDWARE.GRIDPLUS;
  const isCoinbase =
    accountList[currentAccountIndex]?.type === KEYRING_CLASS.Coinbase;
  const hasStatusBar =
    isWalletConnect || isLedger || isKeystone || isGridPlus || isCoinbase;
  const showBackupWarning =
    currentAccountIndex !== -1 &&
    accountList[currentAccountIndex]?.type === KEYRING_CLASS.MNEMONIC &&
    !hasBackup;

  useEffect(() => {
    dispatch.preference.setAddressSortStoreValue({
      key: 'search',
      value: searchKeyword,
    });
  }, [searchKeyword, dispatch.preference]);

  const { run: saveScrollOffset } = useDebounceFn(
    (scrollOffset: number) => {
      dispatch.preference.setAddressSortStoreValue({
        key: 'lastScrollOffset',
        value: scrollOffset,
      });
    },
    {
      wait: 500,
    }
  );

  const listKey = addressSortStore.sortType + debouncedSearchKeyword;
  // Every (re)mounted list starts at the top, so record offset 0.
  useEffect(() => {
    saveScrollOffset(0);
  }, [listKey, saveScrollOffset]);

  const listHeight =
    currentAccountIndex === -1
      ? 461
      : hasStatusBar
        ? 358
        : showBackupWarning
          ? 372
          : 416;

  // Only the list's first mount restores the saved offset; a list remounted
  // by a sort or search change starts at the top.
  const listRef = useRef<VirtuosoHandle>(null);
  const firstListKeyRef = useRef(listKey);
  const [initialScrollTop] = React.useState(() => {
    const { lastCurrentRecordTime, lastScrollOffset } = addressSortStore;
    if (
      !lastCurrentRecordTime ||
      !lastScrollOffset ||
      !filteredAccounts?.length ||
      dayjs().isAfter(dayjs.unix(lastCurrentRecordTime).add(15, 'minute'))
    ) {
      return undefined;
    }
    return lastScrollOffset;
  });
  const pendingScrollTopRef = useRef(initialScrollTop);
  // Not Virtuoso's initialScrollTop: it waits for two rendered items, and the
  // address-type sort often renders a single group. Scroll once the list,
  // with its estimated heights, is tall enough that the offset isn't clamped.
  const restoreScrollTop = (totalHeight: number) => {
    const top = pendingScrollTopRef.current;
    if (top === undefined) return;
    if (listKey !== firstListKeyRef.current) {
      pendingScrollTopRef.current = undefined;
      return;
    }
    if (totalHeight - listHeight < top) return;
    pendingScrollTopRef.current = undefined;
    requestAnimationFrame(() => listRef.current?.scrollTo({ top }));
  };

  useEffect(() => {
    if (
      addressSortStore.lastCurrentRecordTime &&
      dayjs().isAfter(
        dayjs.unix(addressSortStore.lastCurrentRecordTime).add(15, 'minute')
      )
    ) {
      setSearchKeyword('');
      return () => {
        dispatch.preference.setAddressSortStoreValue({
          key: 'lastCurrentRecordTime',
          value: dayjs().unix(),
        });
      };
    }

    if (
      addressSortStore.lastCurrentRecordTime &&
      addressSortStore.lastScrollOffset &&
      filteredAccounts?.length
    ) {
      // The scroll itself is restored by restoreScrollTop.
      return () => {
        dispatch.preference.setAddressSortStoreValue({
          key: 'lastCurrentRecordTime',
          value: dayjs().unix(),
        });
      };
    }
  }, []);

  return (
    <div className="page-address-management px-0 overflow-hidden">
      <PageHeader className="mx-[20px] h-[60px] pt-0 mb-10" backCn="bottom-20">
        {enableSwitch
          ? t('page.manageAddress.current-address')
          : t('page.manageAddress.address-management')}
        <div
          className="address-header-add rounded absolute top-20 right-0 w-[32px] h-[28px] flex items-center justify-center cursor-pointer transition-colors"
          onClick={gotoAddAddress}
        >
          <RcIconAddAddress className={clsx('w-[20px] h-[20px]')} />
        </div>
      </PageHeader>
      {currentAccountIndex !== -1 && accountList[currentAccountIndex] && (
        <>
          <div className="address-wrap-with-padding px-[20px]">
            <AddressItem
              balance={accountList[currentAccountIndex].balance || 0}
              address={accountList[currentAccountIndex].address || ''}
              type={accountList[currentAccountIndex].type || ''}
              brandName={accountList[currentAccountIndex].brandName || ''}
              alias={accountList[currentAccountIndex].alianName}
              isCurrentAccount
              isUpdatingBalance={isUpdateAllBalanceLoading}
              onClick={() => {
                history.push(
                  `/settings/address-detail?${obj2query({
                    address: accountList[currentAccountIndex].address,
                    type: accountList[currentAccountIndex].type,
                    brandName: accountList[currentAccountIndex].brandName,
                    byImport:
                      (accountList[currentAccountIndex]
                        .byImport as unknown as string) || '',
                  })}`
                );
              }}
            >
              {isWalletConnect && (
                <SessionStatusBar
                  address={accountList[currentAccountIndex].address || ''}
                  brandName={accountList[currentAccountIndex].brandName || ''}
                  className="m-[16px] mt-0 text-white bg-r-neutral-black/10"
                  type={accountList[currentAccountIndex].type}
                />
              )}
              {isLedger && (
                <LedgerStatusBar className="m-[16px] mt-0 text-white bg-r-neutral-black/10" />
              )}
              {isKeystone && (
                <KeystoneStatusBar className="m-[16px] mt-0 text-white bg-r-neutral-black/10" />
              )}
              {isGridPlus && (
                <GridPlusStatusBar className="m-[16px] mt-0 text-white bg-r-neutral-black/10" />
              )}
              {isCoinbase && (
                <SessionStatusBar
                  address={accountList[currentAccountIndex].address || ''}
                  brandName={KEYRING_CLASS.Coinbase}
                  className="m-[16px] mt-0 text-white bg-r-neutral-black/10"
                  type={KEYRING_CLASS.Coinbase}
                />
              )}
              {accountList[currentAccountIndex]?.type ===
                KEYRING_CLASS.MNEMONIC &&
                !hasBackup && (
                  <div
                    className="mx-[16px] mb-[16px] px-[8px] h-[28px] bg-[rgba(0,0,0,0.1)] rounded-[4px] flex items-center cursor-pointer"
                    onClick={handleBackupSeedPhrase}
                  >
                    <div className="w-[6px] h-[6px] rounded-full bg-r-orange-default shrink-0" />
                    <span className="text-13 text-r-orange-default font-medium flex-1 ml-[4px]">
                      {t('page.manageAddress.seedPhraseNotBackedUp')}
                    </span>
                    <div className="flex items-center shrink-0">
                      <span className="text-12 leading-[14px] text-white font-medium text-right whitespace-nowrap">
                        {t('page.manageAddress.backupSeedPhraseNow')}
                      </span>
                      <RcIconArrowRight14 className="w-[14px] h-[14px] shrink-0 text-white" />
                    </div>
                  </div>
                )}
            </AddressItem>
          </div>
        </>
      )}
      <div className="address-toolbar flex justify-between items-center text-r-neutral-body text-13 px-20 pt-[20px] pb-[8px]">
        <SortInput
          value={searchKeyword}
          onChange={(e) => setSearchKeyword(e.target.value)}
        />
        <div
          className="flex items-center cursor-pointer"
          onClick={gotoManageAddress}
        >
          <span>{t('page.manageAddress.manage-address')}</span>
          <RcIconRight className="relative top-1" />
        </div>
      </div>
      {noAnyAccount ? (
        <NoAddressUI />
      ) : noAnySearchedAccount ? (
        <NoSearchedAddressUI />
      ) : (
        <div className={'address-group-list management'}>
          <Virtuoso<
            IDisplayedAccountWithBalance | IDisplayedAccountWithBalance[]
          >
            key={listKey}
            ref={listRef}
            style={{ height: listHeight, width: '100%' }}
            className="address-scroll-container"
            data={filteredAccounts}
            itemContent={renderRow}
            // About six 60px rows beyond each edge of the viewport
            increaseViewportBy={360}
            totalListHeightChanged={restoreScrollTop}
            onScroll={(e) => saveScrollOffset(e.currentTarget.scrollTop)}
          />
        </div>
      )}
    </div>
  );
};

export default AddressManagement;
