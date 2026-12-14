import { Tabs } from 'antd';
import { isBoolean } from 'lodash';
import React from 'react';
import { AddressesInHD } from './AddressesInHD';
import { AddressesInRabby } from './AddressesInRabby';
import { SettingData, MAX_ACCOUNT_COUNT } from './AdvancedSettings';
import { HDManagerStateContext } from './utils';
import { useTranslation } from 'react-i18next';

// The slots `.HDManager .tabs` in index.css styles.
const TABS_CLASS_NAMES = {
  header: 'hd-manager-tabs-header',
  item: 'hd-manager-tabs-item',
  indicator: 'hd-manager-tabs-indicator',
};

interface Props {
  setting: SettingData;
  loading: boolean;
  HDName: string;
  firstFetchAccounts?: boolean;
  preventLoading?: boolean;
}

export const MainContainer: React.FC<Props> = ({
  setting,
  loading,
  HDName,
  firstFetchAccounts,
  preventLoading,
}) => {
  const {
    getCurrentAccounts,
    currentAccounts,
    setTab,
    tab,
    createTask,
  } = React.useContext(HDManagerStateContext);

  React.useEffect(() => {
    const handleFocus = () => {
      if (isBoolean(firstFetchAccounts) && !firstFetchAccounts) {
        return;
      }
      createTask(getCurrentAccounts);
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      window.removeEventListener('focus', handleFocus);
    };
  }, [firstFetchAccounts]);

  const filterCurrentAccounts = React.useMemo(() => {
    return currentAccounts?.filter((item) => {
      return (
        item.index >= setting.startNo &&
        item.index < setting.startNo + MAX_ACCOUNT_COUNT
      );
    });
  }, [setting.startNo, currentAccounts]);

  const { t } = useTranslation();

  return (
    <Tabs
      activeKey={tab}
      onChange={(active) => setTab(active as any)}
      className="tabs"
      classNames={TABS_CLASS_NAMES}
      items={[
        {
          key: 'hd',
          label: t('page.newAddress.hd.addressesIn', [HDName]),
          children: (
            <AddressesInHD
              setting={setting}
              loading={loading}
              preventLoading={preventLoading}
            />
          ),
        },
        {
          key: 'rabby',
          label: t('page.newAddress.hd.addressesInRabby', [
            loading ? '' : ` (${filterCurrentAccounts.length})`,
          ]),
          disabled: loading,
          children: (
            <AddressesInRabby
              type={setting.type}
              startNo={setting.startNo}
              loading={loading}
              data={filterCurrentAccounts}
            />
          ),
        },
      ]}
    />
  );
};
