import { Tabs } from 'antd';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { RcIconJumpBoldCC } from '@/ui/assets/dashboard';
import {
  useCurrentAccount,
  useSceneAccountInfo,
} from '@/ui/hooks/backgroundState/useAccount';
import { PageHeader } from 'ui/component';
import {
  ApprovalAssetPopup,
  ApprovalContractPopup,
  ApprovalsBottomBar,
  EIP7702RevokeList,
  ListByAssets,
  ListByContracts,
} from './components';
import {
  EIP7702ApprovalsProvider,
  useEIP7702Approvals,
} from './hooks/useEIP7702Approvals';
import {
  ApprovalsPageContext,
  FILTER_TYPES,
  useApprovalsPage,
  useApprovalsPageOnTop,
} from './hooks/useManageApprovalsPage';
import { openInTab } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import styles from './index.module.css';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';

const ManageApprovalsContent: React.FC = () => {
  const { t } = useTranslation();
  const { filterType, setFilterType } = useApprovalsPage();
  const { totalCount: eip7702TotalCount } = useEIP7702Approvals();
  const containerRef = React.useRef<HTMLDivElement>(null);
  const eip7702Label = `EIP-7702${
    eip7702TotalCount ? ` (${eip7702TotalCount})` : ''
  }`;
  const [scrollParent, setScrollParent] = React.useState<HTMLElement | null>(
    null
  );

  React.useLayoutEffect(() => {
    setScrollParent(
      containerRef.current?.querySelector<HTMLElement>(
        '.ant-tabs-body-holder'
      ) ?? null
    );
  }, []);

  return (
    <div
      ref={containerRef}
      className={cn(styles.container, 'bg-r-neutral-bg-2')}
    >
      <PageHeader
        className="mx-[20px] mb-[3px]"
        isShowAccount
        rightSlot={
          <div className="absolute right-0 top-[50%] flex items-center gap-[16px] translate-y-[-50%]">
            <div
              className="relative cursor-pointer text-r-neutral-title1 hover:text-r-blue-default hit-slop-8"
              onClick={() => {
                openInTab('desktop.html#/desktop/manage-approvals');
              }}
            >
              <RcIconJumpBoldCC />
            </div>
          </div>
        }
      >
        {t('page.manageApprovals.title')}
      </PageHeader>

      <Tabs
        activeKey={filterType}
        onChange={(activeKey) => {
          if (scrollParent) {
            scrollParent.scrollTop = 0;
          }
          setFilterType(
            activeKey as (typeof FILTER_TYPES)[keyof typeof FILTER_TYPES]
          );
        }}
        centered
        // The tab list is full width, so antd never sees it resize when a
        // label grows; remounting the bar re-measures the underline.
        renderTabBar={(props, DefaultTabBar) => (
          <DefaultTabBar key={eip7702Label} {...props} />
        )}
        className="flex-1 min-h-0 overflow-auto flex flex-col h-full"
        classNames={{
          root: styles.tabs,
          header: cn(styles.tabsHeader, 'mb-0'),
          content: 'pt-16 px-20',
          item: 'text-r-neutral-body text-13 font-medium leading-[16px] m-0',
        }}
        items={[
          {
            key: FILTER_TYPES.contract,
            label: t('page.manageApprovals.tabs.contracts'),
            children: (
              <ListByContracts
                scrollParent={
                  filterType === FILTER_TYPES.contract ? scrollParent : null
                }
              />
            ),
          },
          {
            key: FILTER_TYPES.assets,
            label: t('page.manageApprovals.tabs.assets'),
            children: (
              <ListByAssets
                scrollParent={
                  filterType === FILTER_TYPES.assets ? scrollParent : null
                }
              />
            ),
          },
          {
            key: FILTER_TYPES.EIP7702,
            label: eip7702Label,
            children: <EIP7702RevokeList />,
          },
        ]}
      />

      <ApprovalsBottomBar />

      <ApprovalContractPopup />
      <ApprovalAssetPopup />
    </div>
  );
};

const ManageApprovalsPage: React.FC = () => {
  const { currentAccount } = useSceneAccountInfo();
  const approvalsPageCtx = useApprovalsPageOnTop({
    account: currentAccount,
    batchRevokePath: '/revoke-approvals/batch-revoke',
  });
  const { loadApprovals, filterType } = approvalsPageCtx;

  React.useEffect(() => {
    loadApprovals().catch(ignoreCancelledError);
  }, [loadApprovals]);

  return (
    <ApprovalsPageContext.Provider value={approvalsPageCtx}>
      <EIP7702ApprovalsProvider
        account={currentAccount}
        isActive={filterType === FILTER_TYPES.EIP7702}
        prefetch
      >
        <ManageApprovalsContent />
      </EIP7702ApprovalsProvider>
    </ApprovalsPageContext.Provider>
  );
};

export const ManageApprovals = () => {
  const currentAccount = useCurrentAccount();

  return (
    <ManageApprovalsPage
      key={`${currentAccount?.type}-${currentAccount?.address}`}
    />
  );
};
