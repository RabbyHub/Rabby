/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import { Button, Drawer, DrawerProps, Input } from 'antd';
import React, {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import {
  selectIsLoadingMatteredChainBalances,
  useAccountStore,
} from '@/ui/state/account';
import { Chain } from 'background/service/openapi';
import clsx from 'clsx';
import { CHAINS_ENUM } from 'consts';
import IconSearch from 'ui/assets/search.svg';

import { useWallet } from '@/ui/utils';
import {
  findChain,
  findChainByEnum,
  varyAndSortChainItems,
} from '@/utils/chain';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import Empty from '../Empty';
import NetSwitchTabs, {
  NetSwitchTabsKey,
  useSwitchNetTab,
} from '../PillsSwitch/NetSwitchTabs';
import {
  SelectChainList,
  SelectChainListProps,
} from './components/SelectChainList';
import { LoadingBalances } from './LoadingBalances';
import { ReactComponent as RcIconCloseCC } from 'ui/assets/component/close-cc.svg';
import { Account } from '@/background/service/preference';
import { TDisableCheckChainFn } from './components/SelectChainItem';
import { useShallow } from 'zustand/react/shallow';

interface ChainSelectorModalProps {
  visible: boolean;
  value?: CHAINS_ENUM;
  onCancel(): void;
  onChange(val: CHAINS_ENUM): void;
  connection?: boolean;
  title?: ReactNode;
  className?: string;
  supportChains?: SelectChainListProps['supportChains'];
  disabledTips?: SelectChainListProps['disabledTips'];
  disableChainCheck?: TDisableCheckChainFn;
  hideTestnetTab?: boolean;
  hideMainnetTab?: boolean;
  showRPCStatus?: boolean;
  height?: number | string;
  zIndex?: number;
  excludeChains?: CHAINS_ENUM[];
  showClosableIcon?: boolean;
  getContainer?: DrawerProps['getContainer'];
  account?: Account | null;
}

// Stable value for the testnet tab, so the selector below keeps returning the same object.
const EMPTY_CHAIN_BALANCES = {};

const useChainSelectorList = ({
  supportChains,
  netTabKey,
}: {
  supportChains?: Chain['enum'][];
  netTabKey?: NetSwitchTabsKey;
}) => {
  const [search, setSearch] = useState('');
  // `filter` returns a new array on every call; `useShallow` compares it by item.
  const pinned = useRabbySelector(
    useShallow(
      (state) =>
        (state.preference.pinnedChain?.filter((item) =>
          findChain({ enum: item })
        ) || []) as CHAINS_ENUM[]
    )
  );
  const { chainBalances } = useRabbySelector(
    useShallow((state) => {
      return {
        chainBalances:
          netTabKey === 'testnet'
            ? EMPTY_CHAIN_BALANCES
            : state.account.matteredChainBalances,
        isShowTestnet: state.preference.isShowTestnet,
      };
    })
  );

  const dispatch = useRabbyDispatch();

  const handleStarChange = (chain: CHAINS_ENUM, value) => {
    if (value) {
      dispatch.preference.addPinnedChain(chain);
    } else {
      dispatch.preference.removePinnedChain(chain);
    }
  };
  const handleSort = (chains: Chain[]) => {
    dispatch.preference.updatePinnedChainList(chains.map((item) => item.enum));
  };
  const { mainnetList, testnetList } = useRabbySelector(
    useShallow((state) => {
      return {
        mainnetList: state.chains.mainnetList,
        testnetList: state.chains.testnetList,
      };
    })
  );
  const { allSearched, matteredList, unmatteredList } = useMemo(() => {
    const searchKw = search?.trim().toLowerCase();
    const result = varyAndSortChainItems({
      supportChains,
      searchKeyword: searchKw,
      matteredChainBalances: chainBalances,
      pinned,
      netTabKey,
      mainnetList,
      testnetList,
    });

    return {
      allSearched: result.allSearched,
      matteredList: searchKw ? [] : result.matteredList,
      unmatteredList: searchKw ? [] : result.unmatteredList,
    };
  }, [
    mainnetList,
    testnetList,
    search,
    pinned,
    supportChains,
    chainBalances,
    netTabKey,
  ]);

  useEffect(() => {
    dispatch.preference.getPreference('pinnedChain');
  }, [dispatch]);

  return {
    matteredList,
    unmatteredList: search?.trim() ? allSearched : unmatteredList,
    allSearched,
    handleStarChange,
    handleSort,
    search,
    setSearch,
    pinned,
  };
};

const ChainSelectorModal = ({
  title,
  visible,
  onCancel,
  onChange,
  value,
  connection = false,
  className,
  supportChains,
  disabledTips,
  hideTestnetTab = false,
  hideMainnetTab = false,
  showRPCStatus = false,
  height = 540,
  zIndex,
  excludeChains,
  showClosableIcon = true,
  getContainer,
  account,
  disableChainCheck,
}: ChainSelectorModalProps) => {
  const handleCancel = useCallback(() => {
    onCancel();
  }, [onCancel]);

  const handleChange = useCallback(
    (val: CHAINS_ENUM) => {
      onChange(val);
    },
    [onChange]
  );

  const { isShowTestnet, selectedTab, onTabChange } = useSwitchNetTab({
    hideTestnetTab,
  });

  const { t } = useTranslation();

  const history = useHistory();

  const {
    matteredList: _matteredList,
    unmatteredList: _unmatteredList,
    handleStarChange,
    handleSort,
    search,
    setSearch,
    pinned,
  } = useChainSelectorList({
    supportChains,
    netTabKey: !hideMainnetTab ? selectedTab : 'testnet',
  });

  const [matteredList, unmatteredList] = useMemo(() => {
    if (excludeChains?.length) {
      return [_matteredList, _unmatteredList].map((chains) =>
        chains.filter((e) => !excludeChains.includes(e.enum))
      );
    }
    return [_matteredList, _unmatteredList];
  }, [excludeChains, _matteredList, _unmatteredList]);

  useEffect(() => {
    if (!value || !visible) return;

    const chainItem = findChainByEnum(value);
    onTabChange(chainItem?.isTestnet ? 'testnet' : 'mainnet');
  }, [value, visible, onTabChange]);

  const rDispatch = useRabbyDispatch();
  const isLoading = useAccountStore(selectIsLoadingMatteredChainBalances);

  useEffect(() => {
    if (!visible) {
      setSearch('');
    } else {
      rDispatch.account.getMatteredChainBalance({
        currentAccountAddress: account?.address,
      });
    }
  }, [visible, rDispatch, setSearch, account?.address]);

  return (
    <>
      <Drawer
        title={title}
        size={height}
        closable={showClosableIcon && !!title}
        placement={'bottom'}
        open={visible}
        onClose={handleCancel}
        rootClassName={clsx(
          'custom-popup is-support-darkmode is-new',
          'chain-selector__modal',
          // isLoading && 'disable-body-scroll',
          connection && 'connection',
          !title && 'no-title',
          className
        )}
        classNames={{
          wrapper: 'max-h-[calc(100vh-40px)]',
          section: 'chain-selector__modal-section',
          body: 'chain-selector__modal-body',
        }}
        zIndex={zIndex}
        destroyOnHidden
        closeIcon={
          <RcIconCloseCC className="w-[20px] h-[20px] text-r-neutral-foot" />
        }
        getContainer={getContainer}
      >
        <header>
          {isShowTestnet && !hideMainnetTab && (
            <NetSwitchTabs
              value={selectedTab}
              onTabChange={onTabChange}
              className="h-[28px] box-content mt-[20px] mb-[20px]"
            />
          )}
          {matteredList.length === 0 &&
          unmatteredList.length === 0 &&
          !search ? null : (
            <Input
              classNames={{ root: 'chain-selector__modal-search' }}
              prefix={<img src={IconSearch} />}
              // Search chain
              placeholder={t('component.ChainSelectorModal.searchPlaceholder')}
              onChange={(e) => setSearch(e.target.value)}
              value={search}
              allowClear
            />
          )}
        </header>
        {isLoading ? (
          <div className="chain-selector__modal-content">
            <LoadingBalances loading={isLoading} />
          </div>
        ) : (
          <div className="chain-selector__modal-content">
            <SelectChainList
              supportChains={supportChains}
              data={matteredList}
              sortable={false /* !supportChains */}
              pinned={pinned as CHAINS_ENUM[]}
              onStarChange={handleStarChange}
              onSort={handleSort}
              onChange={handleChange}
              value={value}
              disabledTips={disabledTips}
              showRPCStatus={showRPCStatus}
              disableChainCheck={disableChainCheck}
            ></SelectChainList>
            <SelectChainList
              supportChains={supportChains}
              data={unmatteredList}
              value={value}
              pinned={pinned as CHAINS_ENUM[]}
              onStarChange={handleStarChange}
              onChange={handleChange}
              disabledTips={disabledTips}
              showRPCStatus={showRPCStatus}
              disableChainCheck={disableChainCheck}
            ></SelectChainList>

            {matteredList.length === 0 && unmatteredList.length === 0 ? (
              <div className="select-chain-list pt-[70px] bg-transparent">
                <Empty>
                  {/* No chains */}
                  {t('component.ChainSelectorModal.noChains')}
                </Empty>
                {selectedTab === 'testnet' ? (
                  <div className="text-center mt-[50px]">
                    <Button
                      type="primary"
                      onClick={() => {
                        history.push('/custom-testnet');
                      }}
                      className="w-[200px] h-[44px]"
                    >
                      {t('component.ChainSelectorModal.addTestnet')}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </Drawer>
    </>
  );
};

export default ChainSelectorModal;
