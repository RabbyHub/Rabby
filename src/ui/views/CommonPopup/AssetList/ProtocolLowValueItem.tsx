import clsx from 'clsx';
import React from 'react';
import { ReactComponent as LowValueSVG } from '@/ui/assets/dashboard/low-value.svg';
import { ReactComponent as LowValueArrowSVG } from '@/ui/assets/dashboard/low-value-arrow.svg';
import { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import BigNumber from 'bignumber.js';
import { splitNumberByStep, useCommonPopupView } from '@/ui/utils';
import { Popup } from '@/ui/component';
import { TokenTable } from './components/TokenTable';
import { TokenListEmpty } from './TokenListEmpty';
import { useTranslation } from 'react-i18next';
import { DisplayedProject } from '@/ui/utils/portfolio/project';
import { ProtocolItem } from './ProtocolList';

export interface Props {
  className?: string;
  list?: DisplayedProject[];
  appIds?: string[];
}

export const ProtocolLowValueItem: React.FC<Props> = ({
  className,
  list,
  appIds,
}) => {
  const { t } = useTranslation();
  const totalValue = React.useMemo(() => {
    return list
      ?.reduce((acc, item) => acc.plus(item.netWorth || 0), new BigNumber(0))
      .toNumber();
  }, [list]);
  const [visible, setVisible] = React.useState(false);
  const { visible: commonPopupVisible } = useCommonPopupView();

  React.useEffect(() => {
    if (!commonPopupVisible) {
      setVisible(false);
    }
  }, [commonPopupVisible]);

  return (
    <div
      className={clsx(
        'flex justify-between border border-transparent items-center bg-r-neutral-card1 rounded-[8px] px-16',
        'hover:border-r-blue-default hover:bg-r-blue-light-1',
        'cursor-pointer',
        className
      )}
      onClick={() => setVisible(true)}
    >
      <div className={clsx('text-r-neutral-foot text-13', 'flex items-center')}>
        <LowValueSVG className="mr-12" />
        <div className="text-r-neutral-foot">
          {t('page.dashboard.assets.table.lowValueDefis', {
            count: list?.length,
          })}
        </div>
      </div>
      <div className="text-13 text-r-neutral-foot font-medium">
        ${splitNumberByStep(totalValue?.toFixed(2) ?? '0')}
      </div>

      <Popup
        title={
          <div className="font-medium text-20">
            {t('page.dashboard.assets.table.lowValueDefis', {
              count: list?.length,
            })}
          </div>
        }
        isNew
        size={500}
        open={visible}
        closable
        push={false}
        onClose={(e) => {
          e?.stopPropagation();
          setVisible(false);
        }}
        styles={{
          body: {
            padding: '20px 20px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          },
        }}
        isSupportDarkMode
      >
        {
          list?.length ? (
            <>
              {list.map((item) => {
                return (
                  <ProtocolItem
                    protocol={item}
                    key={item.id}
                    isAppChain={appIds?.includes(item.id)}
                    enableDelayVisible={false}
                  />
                );
              })}
            </>
          ) : null
          // <TokenListEmpty />
        }
      </Popup>
    </div>
  );
};
