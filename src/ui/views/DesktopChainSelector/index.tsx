import { CHAINS_ENUM } from '@/types/chain';
import clsx from 'clsx';
import React from 'react';
import { ReactComponent as RcIconClose } from '@/ui/assets/dapp-search/cc-close.svg';
// import { ReactComponent as RcIconArrowDownCC } from '@/ui/assets/arrow-down-cc.svg';
import { useTranslation } from 'react-i18next';
import { ChainSelectorLargeModal } from '@/ui/component/ChainSelector/LargeModal';
import { findChainByEnum } from '@/utils/chain';
import { RcIconArrowDownCC } from '@/ui/assets/desktop/common';
import ChainIcon from '@/ui/component/ChainIcon';

interface Props {
  value?: CHAINS_ENUM;
  onChange?: (chain?: CHAINS_ENUM) => void;
  large?: boolean;
}

export const DesktopChainSelector: React.FC<Props> = ({
  value,
  onChange,
  large,
}) => {
  const { t } = useTranslation();
  const [isShowChainSelector, setIsShowChainSelector] = React.useState(false);
  const chainInfo = React.useMemo(() => {
    return findChainByEnum(value);
  }, [value]);

  return (
    <>
      <div
        onClick={() => {
          setIsShowChainSelector(true);
        }}
      >
        {chainInfo ? (
          <div
            className={clsx(
              'bg-r-neutral-card1',
              'flex items-center gap-[8px] cursor-pointer',
              'px-[10px] h-[32px]',
              'rounded-[8px]',
              'border border-solid border-rabby-neutral-line',
              'hover:border-rabby-blue-default hover:bg-r-blue-light1'
            )}
          >
            <div
              className={clsx(
                'flex items-center gap-[6px] ',
                // 'hover:bg-r-blue-light1',
                'rounded-[8px]'
              )}
            >
              <img
                src={chainInfo?.logo}
                className="w-[16px] h-[16px] rounded-full"
              />
              <span className="text-r-neutral-body text-[14px] leading-[17px] font-medium">
                {chainInfo?.name}
              </span>
            </div>
            <span
              className={clsx('cursor-pointer text-r-neutral-foot')}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange?.(undefined);
              }}
            >
              <RcIconClose />
            </span>
          </div>
        ) : (
          <div
            className={clsx(
              'flex items-center gap-[4px] cursor-pointer rounded-[8px] px-[6px] h-[32px] bg-rb-neutral-bg-3',
              'text-[14px] leading-[18px] text-r-neutral-foot',
              'border border-solid border-transparent',
              'hover:border-rabby-blue-default hover:bg-r-blue-light1'
            )}
          >
            <div className={clsx('flex items-center')}>
              {[CHAINS_ENUM.ETH, CHAINS_ENUM.OP, CHAINS_ENUM.BASE].map(
                (chain, idx) => {
                  return (
                    <div
                      className={clsx(
                        'relative',
                        'p-2 rounded-[8px] bg-rb-neutral-bg-1'
                      )}
                      key={chain}
                      style={{
                        left: 0 - idx * 4,
                      }}
                    >
                      <ChainIcon
                        chain={chain}
                        key={chain}
                        innerClassName="w-[18px] h-[18px]"
                      />
                    </div>
                  );
                }
              )}
            </div>
            {t('component.DesktopChainSelector.allChains')}
            <RcIconArrowDownCC />
          </div>
        )}
      </div>

      <ChainSelectorLargeModal
        visible={isShowChainSelector}
        title="Select chain"
        value={value}
        hideTestnetTab
        onChange={(v) => {
          onChange?.(v);
          setIsShowChainSelector(false);
        }}
        onCancel={() => {
          setIsShowChainSelector(false);
        }}
        styles={{
          mask: {
            background: 'rgba(0,0,0,0.3)',
            backdropFilter: 'blur(8px)',
          },
        }}
        centered
      />
    </>
  );
};
