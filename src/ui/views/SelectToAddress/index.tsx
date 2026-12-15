/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import {
  Location,
  NavigateFunction,
  useNavigate,
  useLocation,
  useSearchParams,
} from 'react-router';
import { isValidAddress } from '@ethereumjs/util';
import { useTranslation } from 'react-i18next';
import { Tabs } from 'antd';
import { groupBy } from 'lodash';
import PQueue from 'p-queue';

import { findAccountByPriority } from '@/utils/account';
import { FullscreenContainer } from '@/ui/component/FullscreenContainer';
import { getUiType, isSameAddress } from '@/ui/utils';
import { PageHeader } from '@/ui/component';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { useWhitelistStore } from '@/ui/state/whitelist';
import { EnterAddress } from './components/EnterAddress';
import { padWatchAccount } from './util';
import { AddressRiskAlert } from '@/ui/component/AddressRiskAlert';
import { useWallet } from '@/ui/utils/WalletContext';

// icons
import { ReactComponent as RcWhitelistGuardCC } from '@/ui/assets/component/whitelist-guard-cc.svg';

import TabWhitelist from './components/TabWhitelist';

const unimportedBalancesCache: Record<string, number> = {};
const queue = new PQueue({ interval: 1000, intervalCap: 8, concurrency: 8 }); // 每秒最多5个

import sendPageStyles from '@/ui/component/SendLike/sendPage.module.css';
import './style.css';
import TabImported from './components/TabImported';
import { useThemeMode } from '@/ui/hooks/usePreference';
import {
  PwdForNonWhitelistedTxModal,
  VerifyPwdForNonWhitelisted,
} from '@/ui/component/Whitelist/Modal';
import styles from './index.module.css';

const isTab = getUiType().isTab;
const isDesktop = getUiType().isDesktop;
const getContainer =
  isTab || isDesktop ? '.js-rabby-popup-container' : undefined;

function getDefaultState() {
  return {
    showAddressRiskAlert: false,
    address: '',
    addressType: '',
  };
}

const handleGotoSendToken = (
  navigate: NavigateFunction,
  location: Location,
  address: string,
  type?: string
) => {
  const query = new URLSearchParams(location.search);
  query.set('to', address);
  if (type) {
    query.set('type', type);
  } else {
    query.delete('type');
  }
  if (isDesktop) {
    query.set('action', 'send');
    query.set('sendPageType', 'sendToken');
    navigate(`${location.pathname}?${query.toString()}`, { replace: true });
  } else {
    navigate(`/send-token?${query.toString()}`, { replace: true });
  }
};

const SelectToAddress = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const dispatch = useRabbyDispatch();
  const wallet = useWallet();
  const { t } = useTranslation();

  const accountsList = useRabbySelector(
    (state) => state.accountToDisplay.accountsList
  );
  const whitelist = useWhitelistStore((state) => state.whitelists);
  const isInWhitelist = useWhitelistStore((state) => state.isInWhitelist);

  // main state
  const [inputingAddress, setInputingAddress] = useState(false);
  const [selectedAddrInfo, setSelectedAddrInfo] = useState(getDefaultState());

  const [unimportedBalances, setUnimportedBalances] = useState<
    Record<string, number>
  >({});

  const importedWhitelistAccounts = useMemo(() => {
    const groupAccounts = groupBy(accountsList, (item) =>
      item.address.toLowerCase()
    );
    const uniqueAccounts = Object.values(groupAccounts).map((item) =>
      findAccountByPriority(item)
    );
    return [...uniqueAccounts].filter((a) =>
      whitelist?.some((w) => isSameAddress(w, a.address))
    );
  }, [accountsList, whitelist]);

  const unimportedWhitelistAccounts = useMemo(() => {
    return whitelist
      ?.filter(
        (w) =>
          !importedWhitelistAccounts.some((a) => isSameAddress(w, a.address))
      )
      .map((w) => padWatchAccount(w));
  }, [importedWhitelistAccounts, whitelist]);

  const nftItem = searchParams.get('nftItem') || null;

  const handleGotoSendNFT = useCallback(
    (address: string) => {
      const query = new URLSearchParams(location.search);
      query.set('to', address);
      query.set('nftItem', nftItem || '');
      // avoid again jump send nft when tx done nft amount error
      if (isDesktop) {
        query.set('action', 'send');
        query.set('sendPageType', 'sendNft');
        navigate(`${location.pathname}?${query.toString()}`, { replace: true });
      } else {
        navigate(`/send-nft?${query.toString()}`, { replace: true });
      }
    },
    [navigate, nftItem, location.pathname, location.search]
  );

  const handleGotoSend = useCallback(
    (address: string, type?: string) => {
      if (nftItem) {
        handleGotoSendNFT(address);
      } else {
        handleGotoSendToken(navigate, location, address, type);
      }
    },
    [nftItem, handleGotoSendNFT, navigate, location]
  );

  const handleClickBack = useCallback(() => {
    // if (inputingAddress) {
    //   setInputingAddress(false);
    //   return;
    // }
    if (!nftItem) {
      navigate(-1);
    } else {
      handleGotoSendNFT('');
    }
  }, [/* inputingAddress,  */ nftItem, navigate, handleGotoSendNFT]);

  const forceUpdateUnimportedBalances = useCallback(
    async (address: string) => {
      const lowerAddress = address.toLowerCase();
      try {
        const res = await wallet.getInMemoryAddressBalance(lowerAddress);
        const balance = res?.total_usd_value || 0;
        unimportedBalancesCache[lowerAddress] = balance;
        setUnimportedBalances((prev) => ({
          ...prev,
          [lowerAddress]: balance,
        }));
      } catch (e) {
        unimportedBalancesCache[lowerAddress] = 0;
        setUnimportedBalances((prev) => ({
          ...prev,
          [lowerAddress]: 0,
        }));
      }
    },
    [wallet]
  );

  const handleConfirmAccount = useCallback(
    (account?: { address: string; type?: string } | null) => {
      if (!account) return;
      const { address, type } = account;
      setItemToConfirm(null);

      if (!isValidAddress(address)) {
        return;
      }
      forceUpdateUnimportedBalances(address);

      handleGotoSend(address, type);
    },
    [forceUpdateUnimportedBalances, handleGotoSend]
  );

  const isEnabledPwdForNonWhitelistedTx = useRabbySelector(
    (state) => state.preference.isEnabledPwdForNonWhitelistedTx
  );
  const handleSelectAccount = useCallback(
    (account: { address: string; type?: string }) => {
      if (isEnabledPwdForNonWhitelistedTx) {
        const inWhitelist = isInWhitelist(account.address);
        if (!inWhitelist) {
          setItemToConfirm(account);
          return;
        }
      }

      handleConfirmAccount(account);
    },
    [isEnabledPwdForNonWhitelistedTx, handleConfirmAccount, isInWhitelist]
  );

  useEffect(() => {
    dispatch.accountToDisplay.getAllAccountsToDisplay();
  }, [dispatch]);

  useEffect(() => {
    let cancelled = false;
    if (
      !unimportedWhitelistAccounts ||
      unimportedWhitelistAccounts.length === 0
    ) {
      return;
    }
    const fetchBalances = async () => {
      queue.clear();
      await Promise.all(
        unimportedWhitelistAccounts.map((acc) =>
          queue.add(async () => {
            if (cancelled) {
              return;
            }
            if (unimportedBalancesCache[acc.address] !== undefined) {
              // 已有缓存，直接set
              setUnimportedBalances((prev) => ({
                ...prev,
                [acc.address]: unimportedBalancesCache[acc.address],
              }));
              return;
            }
            const cachedBalance = await wallet.getAddressCacheBalance(
              acc.address
            );
            if (typeof cachedBalance?.total_usd_value === 'number') {
              unimportedBalancesCache[acc.address] =
                cachedBalance.total_usd_value;
              setUnimportedBalances((prev) => ({
                ...prev,
                [acc.address]: cachedBalance.total_usd_value,
              }));
              return;
            }
            if (!cancelled) {
              forceUpdateUnimportedBalances(acc.address);
            }
          })
        )
      );
    };
    fetchBalances();
    return () => {
      cancelled = true;
      queue.clear();
    };
  }, [forceUpdateUnimportedBalances, unimportedWhitelistAccounts, wallet]);

  const [focusTab, setFocusTab] = useState<'whitelist' | 'imported'>(
    'whitelist'
  );
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const tab = query.get('tab');
    if (!tab) return;
    if (tab === 'imported') {
      setFocusTab('imported');
    } else {
      setFocusTab('whitelist');
    }
  }, [location.search]);

  const { isDarkTheme } = useThemeMode();

  const pageTitle = useMemo(() => {
    if (searchParams.get('type') === 'send-token') {
      return t('page.selectToAddress.typedTitle.send');
    }
    return t('page.selectToAddress.title');
  }, [searchParams, t]);

  const [
    isShowNonWhitelistedTxPwdModal,
    setIsShowNonWhitelistedTxPwdModal,
  ] = useState(false);

  const [itemToConfirm, setItemToConfirm] = useState<{
    address: string;
    type?: string;
  } | null>(null);

  return (
    <FullscreenContainer
      className={clsx(isDesktop ? 'h-[600px]' : 'h-[700px]')}
    >
      <div
        className={clsx(
          sendPageStyles.sendToken,
          'select-to-address-page relative overflow-y-scroll',
          isTab || isDesktop
            ? 'w-full h-full overflow-auto min-h-0 rounded-[16px] shadow-[0px_40px_80px_0px_rgba(43,57,143,0.40)'
            : ''
        )}
      >
        <PageHeader
          // Same header as Send Token: this page also sits in .send-token.
          contentClassName="thin-header mb-0 font-black text-rb-neutral-title-1"
          onBack={handleClickBack}
          forceShowBack={!(isTab || isDesktop) || inputingAddress}
          canBack={!(isTab || isDesktop) || inputingAddress}
          fixed
        >
          {pageTitle}
        </PageHeader>
        <div
          className={clsx(
            styles.animatedInputWrapper,
            inputingAddress ? 'expanded' : 'collapsed',
            'px-[20px]'
          )}
        >
          {inputingAddress ? (
            <EnterAddress
              onCancel={() => {
                setInputingAddress(false);
              }}
              onNext={(account, type) =>
                handleSelectAccount({ address: account, type })
              }
            />
          ) : (
            <div
              className={`
                border border-r-neutral-line rounded-[12px] bg-r-neutral-card1
                text-r-neutral-foot text-[15px] 
                h-[52px] leading-[52px] px-[15px] justify-center items-center
                hover:cursor-text hover:border-r-blue-default
              `}
              onClick={() => setInputingAddress(true)}
            >
              {t('page.selectToAddress.enterAddressOrENS')}
            </div>
          )}
        </div>

        {!inputingAddress && (
          <Tabs
            className="w-full select-to-address-tabs overflow-hidden"
            classNames={{
              header: 'select-to-address-tabs-header',
              item: 'select-to-address-tabs-item pt-4 pb-8 px-0',
              body: 'static',
              indicator: 'h-2 rounded-t-[4px]',
            }}
            centered
            activeKey={focusTab}
            onChange={(key: any) => setFocusTab(key)}
            animated={false}
            items={[
              {
                key: 'whitelist',
                label: (
                  <div
                    className={clsx(
                      'flex flex-row items-center justify-center',
                      focusTab === 'whitelist'
                        ? 'text-r-neutral-title1 font-semibold'
                        : 'text-r-neutral-foot'
                    )}
                  >
                    <RcWhitelistGuardCC
                      width={18}
                      height={18}
                      className={clsx(
                        'mr-[4px]',
                        focusTab === 'whitelist'
                          ? 'text-r-green-default'
                          : isDarkTheme
                          ? 'text-r-neutral-foot'
                          : 'text-r-neutral-foot'
                      )}
                    />
                    {t('page.selectToAddress.tabs.whitelist')}
                  </div>
                ),
                children: (
                  <TabWhitelist
                    unimportedBalances={unimportedBalances}
                    handleChange={handleConfirmAccount}
                    onManagePwdForNonWhitelistedTx={() => {
                      setIsShowNonWhitelistedTxPwdModal(true);
                    }}
                  />
                ),
              },
              {
                key: 'imported',
                label: (
                  <span
                    className={clsx(
                      focusTab === 'imported'
                        ? 'text-r-neutral-title1 font-semibold'
                        : 'text-r-neutral-foot'
                    )}
                  >
                    {t('page.selectToAddress.tabs.imported')}
                  </span>
                ),
                children: <TabImported handleChange={handleSelectAccount} />,
              },
            ]}
          />
        )}
      </div>
      <PwdForNonWhitelistedTxModal
        visible={isShowNonWhitelistedTxPwdModal}
        onFinish={() => {
          setIsShowNonWhitelistedTxPwdModal(false);
        }}
        onCancel={() => setIsShowNonWhitelistedTxPwdModal(false)}
      />
      <VerifyPwdForNonWhitelisted
        visible={!!itemToConfirm}
        onFinish={() => handleConfirmAccount(itemToConfirm)}
        onCancel={() => setItemToConfirm(null)}
      />
      <AddressRiskAlert
        type={selectedAddrInfo.addressType}
        address={selectedAddrInfo.address}
        title={t('page.selectToAddress.whitelist.notWhitelist')}
        visible={selectedAddrInfo.showAddressRiskAlert}
        getContainer={getContainer}
        height="calc(100% - 60px)"
        onConfirm={async (cexId) => {
          handleGotoSend(
            selectedAddrInfo.address,
            selectedAddrInfo.addressType
          );
          setSelectedAddrInfo(getDefaultState());
          if (cexId) {
            const alias = await wallet.getAlianName(selectedAddrInfo.address);
            wallet.updateAlianName(
              selectedAddrInfo.addressType,
              alias || '',
              cexId
            );
          }
        }}
        onCancel={() => {
          setSelectedAddrInfo(getDefaultState());
        }}
      />
    </FullscreenContainer>
  );
};

export default SelectToAddress;
