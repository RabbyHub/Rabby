import { Tooltip } from 'antd';
import { useChainsStore } from '@/ui/state/chains';
import { Chain } from '@/types/chain';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from 'ui/component';
import './style.css';
import { getParentPopupContainer } from '@/ui/utils/popupContainer';

const List = ({ list }: { list: readonly Chain[] }) => {
  return (
    <div className="overflow-auto max-h-full">
      <div className="chain-list">
        {list.map((item) => {
          return (
            <div className="chain-list-item" key={item.id}>
              <img src={item.logo} alt="" />
              <Tooltip
                getPopupContainer={getParentPopupContainer}
                title={item.name}
                classNames={{ root: 'w-[max-content]' }}
              >
                <span className="overflow-hidden text-ellipsis">
                  {item.name}
                </span>
              </Tooltip>
            </div>
          );
        })}
        {list.length % 2 !== 0 && <div className="chain-list-item"></div>}
      </div>
    </div>
  );
};

const ChainList = () => {
  const { t } = useTranslation();

  const list = useChainsStore((s) => s.mainnetList);

  return (
    <div className="page-chain-list">
      <PageHeader
        className="transparent-wrap"
        contentClassName="mb-0"
        canBack={false}
        closeable
        fixed
      >
        {t('page.chainList.title', { count: list.length })}
      </PageHeader>

      <List list={list} />
    </div>
  );
};

export default ChainList;
