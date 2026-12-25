import { Account } from '@/background/service/preference';
import { KEYRING_CLASS } from '@/constant';
import { ReactComponent as RcIconChecked } from '@/ui/assets/check-2.svg';
import { AddressViewer, Item } from '@/ui/component';
import { CopyChecked } from '@/ui/component/CopyChecked';
import { useBrandIcon } from '@/ui/hooks/useBrandIcon';
import { IDisplayedAccountWithBalance } from '@/ui/state/accountToDisplay';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import {
  formatUsdValue,
  isSameAddress,
  splitNumberByStep,
  useAlias,
  useWallet,
} from '@/ui/utils';
import { sortAccountsByBalance } from '@/ui/utils/account';
import { ClearinghouseState } from '@rabby-wallet/hyperliquid-sdk';
import { useMemoizedFn, useRequest } from 'ahooks';
import clsx from 'clsx';
import { range, sortBy, uniqBy } from 'lodash';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GroupedVirtuoso, TopItemListProps } from 'react-virtuoso';
import { ReactComponent as RcIconLoginLoading } from 'ui/assets/perps/IconLoginLoading.svg';
import { Skeleton } from 'antd';
import { getCustomClearinghouseState } from '@/ui/views/DesktopPerps/utils';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';

// Debug-only toggle: when truthy in localStorage, the WATCH-only filter below
// is bypassed so QA can pick watch-mode addresses inside Perps for testing.
// Flipped from the Settings → Debug Kits panel.
export const PERPS_TEST_INCLUDE_WATCH_KEY = '__perps_test_include_watch__';

export const SelectAddressList = ({
  currentAccount,
  onChange,
  visible,
}: {
  onChange: (account: Account) => Promise<void>;
  visible: boolean;
  currentAccount?: Account | null;
}) => {
  const { t } = useTranslation();
  const wallet = useWallet();
  const accounts = useRabbySelector((s) => s.accountToDisplay.accountsList);
  const [lastUsedAccount, setLastUsedAccount] = useState<Account | null>(null);
  const [loadingAddress, setLoadingAddress] = useState<Account | null>(null);

  useEffect(() => {
    if (visible) {
      setLoadingAddress(null);
      wallet
        .getPerpsLastUsedAccount()
        .then((account) => setLastUsedAccount(account));
    }
  }, [wallet, visible]);

  // Production builds must never honor this flag even if a stale value sits in
  // localStorage — gate the read with the same DEBUG check that hides the
  // toggle in Settings.
  const includeWatchForTest = useMemo(
    () =>
      !!process.env.DEBUG &&
      localStorage.getItem(PERPS_TEST_INCLUDE_WATCH_KEY) === '1',
    []
  );

  const accountsList = React.useMemo(
    () =>
      sortAccountsByBalance(
        [...accounts].filter(
          (a) =>
            (includeWatchForTest || a.type !== KEYRING_CLASS.WATCH) &&
            a.type !== KEYRING_CLASS.GNOSIS
        )
      ),
    [accounts, includeWatchForTest]
  );

  const dispatch = useRabbyDispatch();
  const clearinghouseStateMap = useRabbySelector(
    (s) => s.perps.clearinghouseStateMap
  );

  const CLEARINGHOUSE_STATE_EXPIRE_TIME = 1000 * 60 * 10;

  const { loading, runAsync: runFetchPerpsInfo } = useRequest(
    async () => {
      const list = uniqBy(accountsList, (i) => i.address.toLowerCase());
      const currentTs = Date.now();

      const accountsToFetch = list.slice(0, 10).filter((item) => {
        const state = clearinghouseStateMap[item.address.toLowerCase()];
        return (
          !state ||
          (state?.time &&
            currentTs - state.time > CLEARINGHOUSE_STATE_EXPIRE_TIME)
        );
      });

      if (accountsToFetch.length === 0) {
        return;
      }

      const newMap: Record<string, ClearinghouseState | null> = {};
      const promises = accountsToFetch.map(async (item) => {
        try {
          const res = await getCustomClearinghouseState(item.address);
          newMap[item.address.toLowerCase()] = res;
        } catch (error) {
          console.error(
            `Failed to fetch clearinghouse state for ${item.address}:`,
            error
          );
        }
      });

      await Promise.all(promises);
      dispatch.perps.setClearinghouseStateMap(newMap);
    },
    {
      manual: true,
      cacheKey: `PerpsAccountSelectorPopup-fetchPerpsInfo-${accountsList
        .map((i) => i.address)
        .join('-')}`,
      staleTime: 10 * 1000,
    }
  );

  const data = useMemo(() => {
    const listWithInfo = accountsList.map((account) => ({
      account,
      info: clearinghouseStateMap[account.address.toLowerCase()] || undefined,
    }));

    const sorted = sortBy(
      listWithInfo,
      (item) => -(item.info?.assetPositions?.length || 0),
      (item) => -Number(item.info?.withdrawable || 0)
    );

    return {
      groupCounts: [sorted.length],
      groups: ['all'],
      list: sorted,
      dict: { active: sorted, inactive: [] },
    };
  }, [accountsList, clearinghouseStateMap]);

  const handleChange = useMemoizedFn(async (account: Account) => {
    if (loadingAddress) {
      return;
    }

    try {
      setLoadingAddress(account);
      await onChange(account);
      setLoadingAddress(null);
    } catch (error) {
      setLoadingAddress(null);
    }
  });

  const renderGroupContent = useCallback(
    (index: number) => {
      if (data.list.length) {
        // return (
        //   <div className="text-[12px] leading-[14px] text-r-neutral-body font-normal pb-[8px] flex items-center justify-between">
        //     <div>{t('page.perps.accountSelector.selectAddress')}</div>
        //     <div>{t('page.perps.accountSelector.hyperliquidBalance')}</div>
        //   </div>
        // );
        return null;
      }
      return <div className="h-[1px]" />;
    },
    [data]
  );

  const renderItemContent = useCallback(
    (index) => {
      const item = data.list[index];
      const account = item?.account;
      const info = item?.info;
      if (!account) {
        return <div className="h-[1px]" />;
      }
      return (
        // Padding, not a margin on the row. A margin collapses out of the
        // wrapper Virtuoso measures, which then sizes every row 12px short.
        <div className="pb-12">
          <AccountItem
            loading={
              loadingAddress?.address === account.address &&
              loadingAddress?.type === account.type
            }
            onChange={handleChange}
            account={account}
            info={info}
            isCurrent={
              isSameAddress(account.address, currentAccount?.address || '') &&
              account.type === currentAccount?.type
            }
            isLastUsed={
              !loadingAddress &&
              isSameAddress(account.address, lastUsedAccount?.address || '') &&
              account.type === lastUsedAccount?.type
            }
            isLogin={!!currentAccount}
          />
        </div>
      );
    },
    [data.list, handleChange, currentAccount, lastUsedAccount, loadingAddress]
  );

  useEffect(() => {
    if (visible) {
      runFetchPerpsInfo().catch(ignoreCancelledError);
    }
  }, [visible, runFetchPerpsInfo]);

  return (
    <>
      <div className="w-full flex flex-1 flex-col px-20 overflow-auto">
        {loading && !data.list.length ? (
          <div className="flex flex-col gap-[8px]">
            {range(0, 5).map((i) => {
              return (
                <div
                  className="flex justify-between items-center bg-r-neutral-card1 rounded-[6px] py-[13px] px-[16px]"
                  key={i}
                >
                  <div className="gap-x-12 flex items-center">
                    <Skeleton.Input
                      active
                      classNames={{
                        root:
                          'rounded-full w-[24px] h-[24px] bg-r-neutral-bg-1',
                        content:
                          'rounded-full w-[24px] h-[24px] bg-r-neutral-bg-1',
                      }}
                    />
                    <div className="gap-y-[4px] flex flex-col">
                      <Skeleton.Input
                        active
                        classNames={{
                          root:
                            'bg-r-neutral-bg-1 rounded-[2px] w-[84px] h-[13px]',
                          content:
                            'bg-r-neutral-bg-1 rounded-[2px] w-[84px] h-[13px]',
                        }}
                      />
                      <Skeleton.Input
                        active
                        classNames={{
                          root:
                            'bg-r-neutral-bg-1 rounded-[2px] w-[52px] h-[13px]',
                          content:
                            'bg-r-neutral-bg-1 rounded-[2px] w-[52px] h-[13px]',
                        }}
                      />
                    </div>
                  </div>
                  <div className="gap-y-[4px] flex flex-col items-end">
                    <Skeleton.Input
                      active
                      classNames={{
                        root:
                          'bg-r-neutral-bg-1 rounded-[2px] w-[84px] h-[13px]',
                        content:
                          'bg-r-neutral-bg-1 rounded-[2px] w-[84px] h-[13px]',
                      }}
                    />
                    <Skeleton.Input
                      active
                      classNames={{
                        root:
                          'bg-r-neutral-bg-1 rounded-[2px] w-[52px] h-[13px]',
                        content:
                          'bg-r-neutral-bg-1 rounded-[2px] w-[52px] h-[13px]',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <GroupedVirtuoso
            style={{ height: '100%' }}
            groupCounts={data.groupCounts}
            // fixedItemHeight={56 + 12}
            groupContent={renderGroupContent}
            itemContent={renderItemContent}
            components={{
              TopItemList: GroupHeaderContainer,
              Footer: () => <div className="h-[36px] w-full" />,
            }}
          />
        )}
      </div>
    </>
  );
};

function AccountItem(props: {
  account: IDisplayedAccountWithBalance;
  info?: ClearinghouseState;
  isLastUsed?: boolean;
  isCurrent?: boolean;
  isLogin?: boolean;
  loading: boolean;
  onChange?: (account: Account) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { account, isLastUsed, loading, info, isCurrent, isLogin } = props;
  const addressTypeIcon = useBrandIcon({
    address: account.address,
    brandName: account.brandName,
    type: account.type,
    forceLight: false,
  });
  const [_alias] = useAlias(account.address);
  const alias = _alias || (account as { aliasName?: string })?.aliasName;

  const positionAllPnl = useMemo(() => {
    return info?.assetPositions?.length
      ? info?.assetPositions?.reduce((acc, asset) => {
          return acc + Number(asset.position.unrealizedPnl || 0);
        }, 0) || 0
      : null;
  }, [info?.assetPositions]);

  const positionCount = useMemo(() => {
    return info?.assetPositions?.length || 0;
  }, [info?.assetPositions]);

  const RightArea = useMemo(() => {
    if (loading) {
      return (
        <div className="flex items-center w-full justify-end">
          <RcIconLoginLoading className="w-16 h-16 animate-spin" />
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-[4px] items-end ml-auto flex-shrink-0">
        <div className="text-[13px] leading-[16px] text-r-neutral-body font-medium">
          {info ? formatUsdValue(Number(info?.withdrawable || 0)) : ''}
        </div>
        {info ? (
          positionCount > 0 ? (
            <div className="text-[12px] leading-[14px] font-medium text-r-neutral-foot">
              {positionCount}{' '}
              {positionCount > 1
                ? t('page.perps.accountSelector.positions')
                : t('page.perps.accountSelector.position')}
            </div>
          ) : (
            <div className="text-[12px] leading-[14px] font-normal text-r-neutral-foot">
              {t('page.perps.accountSelector.noPosition')}
            </div>
          )
        ) : null}
      </div>
    );
  }, [loading, info, positionCount, t]);

  return (
    <Item
      onClick={async () => {
        await props?.onChange?.(account);
      }}
      px={16}
      py={0}
      right={RightArea}
      bgColor="var(--r-neutral-card1, #FFF)"
      className="h-[56px] rounded-[6px]"
      left={
        <img
          src={addressTypeIcon}
          className={'w-[28px] h-[28px] rounded-full'}
        />
      }
    >
      <div className="ml-10 flex-1 min-w-0">
        <div className="flex items-center gap-[4px]">
          <div
            className={clsx(
              'text-r-neutral-title1 font-medium leading-[16px] text-[13px] truncate'
            )}
          >
            {alias}
          </div>
          <div className="flex-shrink-0">
            {isCurrent ? (
              <RcIconChecked className="text-r-green-default w-[16px] h-[16px]" />
            ) : isLogin ? null : isLastUsed ? (
              <span className="text-[11px] leading-[13px] px-6 py-2 bg-r-blue-light1 rounded-[4px] font-medium text-r-blue-default">
                {t('page.perps.lastUsed')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex items-center">
          <AddressViewer
            address={account.address}
            showArrow={false}
            className={clsx(
              'text-[12px] font-normal text-r-neutral-body leading-[14px]'
            )}
          />
          <CopyChecked
            addr={account.address}
            className={clsx('copy-icon w-[12px] h-[12px] ml-4 text-12')}
            // copyClassName={clsx()}
            checkedClassName={clsx('text-r-green-default')}
          />
          <span className="ml-[4px] text-13 text-r-neutral-body leading-[16px] truncate flex-1 block">
            ${splitNumberByStep(account.balance?.toFixed(2))}
          </span>
        </div>
      </div>
    </Item>
  );
}

// Virtuoso passes `style` (overridden here) and `context`; neither belongs on the div.
const GroupHeaderContainer = ({ children }: TopItemListProps) => {
  return <div style={{ position: 'static' }}>{children}</div>;
};
