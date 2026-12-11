import React, { useMemo, useState, useRef, useEffect } from 'react';

import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { ProfileHeader } from './components/ProfileHeader';
import { Tabs } from 'antd';
import { useNavigate, useLocation, useSearchParams } from 'react-router';
import { SendTokenModal } from './components/SendTokenModal';
import { DesktopSelectAccountList } from '@/ui/component/DesktopSelectAccountList';
import { SwapTokenModal } from './components/SwapTokenModal';
import { TransactionsTabPane } from './components/TransactionsTabPane';
import { DesktopChainSelector } from '../DesktopChainSelector';
import { useDesktopProfileStore } from '@/ui/state/desktopProfile';
import { findChainByEnum } from '@/utils/chain';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useDesktopBalanceView } from './hooks/useDesktopBalanceView';
import { useMemoizedFn, useMount } from 'ahooks';
import { SendNftModal } from './components/SendNftModal';
import { ReceiveTokenModal } from './components/ReceiveTokenModal';
import { SignatureRecordModal } from './components/SignatureRecordModal';
import { EVENTS, KEYRING_TYPE } from '@/constant';
import { useListenTxReload } from './hooks/useListenTxReload';
import { GnosisQueueModal } from './components/GnosisQueueModal';
import { ApprovalsTabPane } from './components/ApprovalsTabPane';
import { AddressDetailModal } from './components/AddressDetailModal';
import { AddressBackupModal } from './components/AddressBackupModal';
import { BackTopButton } from './components/BackTopButton';
import { RcIconQueueCC } from '@/ui/assets/desktop/profile';
import TopShortcut, {
  PORTFOLIO_LIST_ID,
  TOP_SHORTCUT_SLOT_ID,
} from './components/TokensTabPane/components/TopShortCut';
import { AbstractProject } from '@/ui/utils/portfolio/types';
import { NFTTabPane } from './components/NFTTabPane';
import { useEventBusListener } from '@/ui/hooks/useEventBusListener';
import { DesktopPending } from './components/DesktopPending';
import { TokenTab } from './components/TokensTabPane/TokenTab';
import { DIFITab } from './components/TokensTabPane/DifiTab';
import { useTokenAndDefiData } from './components/TokensTabPane/hook';
import { DesktopPageWrap } from '@/ui/component/DesktopPageWrap';
import { reportWebPageView } from '@/ui/utils/ga-event';
import { expiredNft } from '@/db/utils/expired';
import { useHomeBalanceViewOuterPrefetch } from '../Dashboard/components/BalanceView/useHomeBalanceView';

const DESKTOP_NAV_HEIGHT = 0;

const StickyBorderTop = () => (
  <div className="sticky h-0 z-50" style={{ top: DESKTOP_NAV_HEIGHT }}>
    <div
      className={clsx(
        'overflow-hidden absolute w-full h-[40px] pointer-events-none',
        'flex justify-between'
      )}
    >
      <div className="relative left-[-10px] w-20 h-20 bg-rb-neutral-bg-1" />
      <div className="relative right-[-10px] w-20 h-20 bg-rb-neutral-bg-1" />
      <div
        className={clsx(
          'absolute top-0 left-0 border border-b-0 border-solid border-rb-neutral-line bg-transparent ',
          'w-full',
          'h-[100px]  rounded-b-none ',
          'rounded-[20px]'
        )}
      />
    </div>
  </div>
);

type DesktopProfileProps = {
  isActive?: boolean;
  style?: React.CSSProperties;
};

const DesktopProfileContent: React.FC<DesktopProfileProps> = ({
  isActive = true,
  style,
}) => {
  const { t } = useTranslation();
  const currentAccount = useCurrentAccount();

  const isGnosis = useMemo(
    () => currentAccount?.type === KEYRING_TYPE.GnosisKeyring,
    [currentAccount?.type]
  );

  const navigate = useNavigate();
  const location = useLocation();
  const setActiveTab = useDesktopProfileStore((state) => state.setActiveTab);
  const activeTab = useMemo(() => {
    const match = location.pathname.match(/^\/desktop\/profile(?:\/([^/?]+))?/);
    return match?.[1] || 'tokens';
  }, [location.pathname]);

  const handleTabChange = (key: string) => {
    setActiveTab(key);
    navigate(`/desktop/profile/${key}`, { replace: true });
    const $scrollElement = scrollContainerRef.current;
    if (!$scrollElement) {
      return;
    }
    const profileHeight = 136;

    if ($scrollElement.scrollTop > profileHeight) {
      requestAnimationFrame(() => {
        $scrollElement.scrollTo(0, profileHeight);
      });
    }
  };
  const [searchParams] = useSearchParams();
  const action = searchParams.get('action');
  const sendPageType = searchParams.get('sendPageType');
  const chain = useDesktopProfileStore((state) => state.chain);
  const setChain = useDesktopProfileStore((state) => state.setChain);
  const chainInfo = useMemo(() => findChainByEnum(chain), [chain]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const {
    balance,
    evmBalance,
    curveChartData,
    isBalanceLoading,
    isCurveLoading,
    isRefreshing,
    appChainIds,
    refreshBalance,
    refreshCurve,
    refreshBalanceAndCurveIfExpired,
  } = useDesktopBalanceView({
    address: currentAccount?.address,
  });

  const isUpdating = isBalanceLoading || isCurveLoading;
  const [updatedAt, setUpdatedAt] = useState(Date.now());
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!isUpdating) {
      // todo
      setUpdatedAt(Date.now());
    }
  }, [isUpdating]);

  const [cacheProjectOverviewList, setCacheProjectOverviewList] = useState<
    AbstractProject[]
  >([]);
  const [searchValue, setSearchValue] = React.useState('');

  const {
    isTokensLoading,
    isAllTokenLoading,
    isPortfoliosLoading,
    hasTokens,
    removeProtocol,
    isAppPortfoliosLoading,
    currentPortfolioNetWorth,
    displayPortfolios,
    sortTokens,
    lpTokenMode,
    setLpTokenMode,
    appIds,
    isNoResults,
    refreshPositions,
    refreshTokens,
  } = useTokenAndDefiData({
    selectChainId: chainInfo?.serverId,
    allTokenMode: !!searchValue,
  });

  const handleUpdate = useMemoizedFn(async () => {
    if (activeTab === 'nft' && currentAccount?.address) {
      expiredNft(currentAccount.address);
    }

    setRefreshKey((prev) => prev + 1);
    refreshPositions();
    refreshBalance();
    refreshCurve();
  });

  const handleFocusedUpdate = useMemoizedFn(async () => {
    if (activeTab === 'nft' && currentAccount?.address) {
      expiredNft(currentAccount.address);
    }

    setRefreshKey((prev) => prev + 1);
    refreshPositions();
    refreshBalanceAndCurveIfExpired();
  });

  useListenTxReload(async () => {
    refreshBalance();
    refreshCurve();
    refreshTokens();
  });

  useEffect(
    useMemoizedFn(() => {
      if (
        action === 'gnosis-queue' &&
        currentAccount?.type !== KEYRING_TYPE.GnosisKeyring
      ) {
        navigate(location.pathname, { replace: true });
      }
      if (action === 'send' && sendPageType === 'sendNft') {
        navigate(location.pathname, { replace: true });
      }
    }),
    [currentAccount?.type, currentAccount?.address]
  );

  useEventBusListener(EVENTS.DESKTOP.FOCUSED, () => {
    // window.location.reload();
    handleFocusedUpdate();
  });

  useMount(() => {
    if (!action) {
      reportWebPageView(location.pathname);
    }
  });

  return (
    <>
      <DesktopPageWrap
        className="w-full h-full bg-rb-neutral-bg-1 js-scroll-element px-[20px] mt-[18px] no-scrollbar"
        ref={scrollContainerRef}
        style={style}
      >
        <div className="main-content flex-1 pb-[20px]">
          <div className="layout-container">
            <div
              className="sticky z-10 pt-[0px] overflow-scroll flex-initial px-1 w-auto"
              style={{
                scrollbarWidth: 'none',
                top: DESKTOP_NAV_HEIGHT + 57,
              }}
              id={TOP_SHORTCUT_SLOT_ID}
            >
              {cacheProjectOverviewList?.length > 0 && activeTab === 'difi' && (
                <TopShortcut projects={cacheProjectOverviewList || []} />
              )}
            </div>
            <StickyBorderTop />
            <div className="flex items-start gap-[20px]">
              <main className="flex-1" id={PORTFOLIO_LIST_ID}>
                <div
                  key={refreshKey}
                  className={clsx(
                    'border border-t-0 border-solid border-rb-neutral-line',
                    'rounded-[20px] rounded-t-none'
                  )}
                >
                  <ProfileHeader
                    balance={balance}
                    evmBalance={evmBalance}
                    curveChartData={curveChartData}
                    isLoading={isBalanceLoading || isCurveLoading}
                    isRefreshing={isRefreshing}
                    onRefresh={handleUpdate}
                    appChainIds={appChainIds}
                  />
                  <Tabs
                    tabBarStyle={{
                      position: 'sticky',
                      top: DESKTOP_NAV_HEIGHT,
                    }}
                    className="overflow-visible"
                    defaultActiveKey={activeTab}
                    activeKey={activeTab}
                    onChange={handleTabChange}
                    tabBarExtraContent={{
                      right: (
                        <>
                          <div className="flex items-center gap-[16px] pr-[20px]">
                            {isGnosis ? (
                              <div
                                className={clsx(
                                  'min-w-[88px] h-[32px] px-[10px] rounded-[8px]',
                                  'flex items-center justify-center gap-[4px] cursor-pointer',
                                  'text-rb-brand-default text-[14px] leading-[16px] font-medium',
                                  'border-[0.5px] border-solid border-rb-brand-default',
                                  'hover:bg-r-blue-light-1'
                                )}
                                onClick={() => {
                                  navigate(
                                    `${location.pathname}?action=gnosis-queue`,
                                    { replace: true }
                                  );
                                }}
                              >
                                <RcIconQueueCC />
                                {t('page.desktopProfile.button.queue')}
                              </div>
                            ) : null}
                            <DesktopPending />
                            <DesktopChainSelector
                              value={chain}
                              onChange={setChain}
                            />
                          </div>
                        </>
                      ),
                    }}
                    items={[
                      {
                        key: 'tokens',
                        label: t('page.desktopProfile.tabs.tokens'),
                        children: (
                          <TokenTab
                            searchValue={searchValue}
                            setSearchValue={setSearchValue}
                            isTokensLoading={
                              !!isTokensLoading ||
                              (!!lpTokenMode && !!isAllTokenLoading)
                            }
                            isNoResults={isNoResults}
                            sortTokens={sortTokens}
                            hasTokens={!!hasTokens}
                            lpTokenMode={lpTokenMode}
                            setLpTokenMode={setLpTokenMode}
                            selectChainId={chainInfo?.serverId}
                          />
                        ),
                      },
                      {
                        key: 'difi',
                        label: t('page.desktopProfile.tabs.defi'),
                        children: (
                          <>
                            <DIFITab
                              onProjectOverviewListChange={
                                setCacheProjectOverviewList
                              }
                              appIds={appIds}
                              displayPortfolios={displayPortfolios}
                              currentPortfolioNetWorth={
                                currentPortfolioNetWorth
                              }
                              isLoading={
                                !!isTokensLoading ||
                                !!isPortfoliosLoading ||
                                !!isAppPortfoliosLoading
                              }
                              isNoResults={isNoResults}
                              removeProtocol={removeProtocol}
                            />
                          </>
                        ),
                      },
                      {
                        key: 'nft',
                        label: 'NFTs',
                        children: (
                          <NFTTabPane selectChainId={chainInfo?.serverId} />
                        ),
                      },
                      {
                        key: 'transactions',
                        label: t('page.desktopProfile.tabs.transactions'),
                        children: (
                          <TransactionsTabPane
                            selectChainId={chainInfo?.serverId}
                            scrollContainerRef={scrollContainerRef}
                          />
                        ),
                      },
                      {
                        key: 'approvals',
                        label: t('page.desktopProfile.tabs.approvals'),
                        children: (
                          <ApprovalsTabPane
                            isDesktop={true}
                            desktopChain={chain}
                            key={`${currentAccount?.address}-${currentAccount?.type}`}
                          />
                        ),
                      },
                    ]}
                  />
                </div>
                <div className="flex justify-end px-[20px]">
                  <BackTopButton scrollContainerRef={scrollContainerRef} />
                </div>
              </main>
            </div>
          </div>
        </div>
        <aside
          className={clsx('shrink-0 sticky z-20 top-0 h-full flex flex-col')}
          // style={{ top: DESKTOP_NAV_HEIGHT }}
        >
          {/* <div
            className="flex items-center justify-end shrink-0"
            style={{ height: `${DESKTOP_NAV_HEIGHT}px` }}
          >
            <SwitchThemeBtn />
          </div> */}
          <div className="flex-1">
            <DesktopSelectAccountList />
          </div>
        </aside>
      </DesktopPageWrap>
      <SendTokenModal
        open={action === 'send'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
      />
      <SwapTokenModal
        open={action === 'swap' || action === 'bridge'}
        action={action as 'swap' | 'bridge'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
      />
      {/* <NftTabModal
        visible={action === 'nft'}
        onCancel={() => {
          history.replace(history.location.pathname);
        }}
        destroyOnClose
      /> */}
      <SendNftModal
        open={action === 'send-nft'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
        destroyOnHidden
      />
      <ReceiveTokenModal
        open={action === 'receive'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
        destroyOnHidden
      />
      <SignatureRecordModal
        open={action === 'activities'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
        destroyOnHidden
      />
      <GnosisQueueModal
        open={action === 'gnosis-queue'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
        destroyOnHidden
      />

      <AddressDetailModal
        open={action === 'address-detail'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
        destroyOnHidden
      />
      <AddressBackupModal
        open={action === 'address-backup'}
        onCancel={() => {
          navigate(location.pathname, { replace: true });
        }}
        destroyOnHidden
      />
    </>
  );
};

const DesktopProfilePrefetched: React.FC<
  DesktopProfileProps & { currentAddress: string }
> = ({ currentAddress, ...props }) => {
  const { dashboardBalanceCacheInited } = useHomeBalanceViewOuterPrefetch(
    currentAddress
  );

  if (!dashboardBalanceCacheInited) {
    return null;
  }

  return <DesktopProfileContent {...props} />;
};

export const DesktopProfile: React.FC<DesktopProfileProps> = (props) => {
  const currentAccount = useCurrentAccount();

  if (!currentAccount?.address) {
    return null;
  }

  return (
    <DesktopProfilePrefetched
      key={currentAccount.address}
      currentAddress={currentAccount.address}
      {...props}
    />
  );
};
