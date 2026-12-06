import { message, Switch, Tabs, Tooltip } from 'antd';
import React from 'react';
import { useTranslation } from 'react-i18next';

import NetSwitchTabs, {
  useSwitchNetTab,
} from '@/ui/component/PillsSwitch/NetSwitchTabs';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { isSupportDBAccount } from '@/utils/account';
import { PageHeader } from 'ui/component';
import { HistoryList } from './components/HistoryList';
import './style.css';
import { TestnetTransactionHistory } from '../TransactionHistory/TestnetTranasctionHistory';

const Null = () => null;
const renderTabBar = () => <Null />;

export const HistoryPage = () => {
  const { t } = useTranslation();
  const { isShowTestnet, selectedTab, onTabChange } = useSwitchNetTab();
  const currentAccount = useCurrentAccount();
  const isSupportAccount = isSupportDBAccount(currentAccount);
  const [isHideScam, setIsHideScam] = React.useState(isSupportAccount);

  React.useEffect(() => {
    setIsHideScam(isSupportAccount);
  }, [isSupportAccount]);

  return (
    <div className="txs-history">
      <PageHeader
        className="transparent-wrap"
        contentClassName="mb-0"
        fixed
        rightSlot={
          selectedTab === 'mainnet' && isSupportAccount ? (
            <div className="flex absolute right-0">
              <Tooltip
                title={t('page.transactions.hideScamTips')}
                classNames={{ root: 'rectangle' }}
                placement="bottomLeft"
              >
                <Switch
                  checked={isHideScam}
                  onChange={(v) => {
                    setIsHideScam(v);
                    message.success(
                      v
                        ? t('page.transactions.hideScamTips')
                        : t('page.transactions.showScamTips')
                    );
                  }}
                />
              </Tooltip>
            </div>
          ) : null
        }
      >
        {t('page.transactions.title')}
      </PageHeader>
      {isShowTestnet && (
        <div className="shrink-0">
          <NetSwitchTabs value={selectedTab} onTabChange={onTabChange} />
        </div>
      )}
      <Tabs
        className="h-full"
        classNames={{ body: 'h-full' }}
        renderTabBar={renderTabBar}
        activeKey={selectedTab}
        items={[
          {
            key: 'mainnet',
            label: null,
            destroyOnHidden: false,
            className: 'h-full',
            children: (
              <HistoryList isFilterScam={isSupportAccount && isHideScam} />
            ),
          },
          {
            key: 'testnet',
            label: null,
            className: 'h-full',
            children: <TestnetTransactionHistory />,
          },
        ]}
      />
    </div>
  );
};
