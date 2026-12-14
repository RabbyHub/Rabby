import React from 'react';
import { useTranslation } from 'react-i18next';

import { Popup } from 'ui/component';
import { getEIP7702RevokeSupportedChains } from '@/constant/eip7702';
import { findChainByEnum } from '@/utils/chain';
import clsx from 'clsx';

type EIP7702SupportedChainsPopupProps = {
  visible: boolean;
  onCancel: () => void;
};

export const EIP7702SupportedChainsPopup: React.FC<EIP7702SupportedChainsPopupProps> = ({
  visible,
  onCancel,
}) => {
  const { t } = useTranslation();
  const supportedChains = getEIP7702RevokeSupportedChains();

  return (
    <Popup
      open={visible}
      onCancel={onCancel}
      closable
      size={474}
      isSupportDarkMode
      styles={{
        body: {
          padding: 0,
        },
      }}
    >
      <div
        className={clsx(
          'bg-r-neutral-bg-2 rounded-t-[16px] h-full px-[20px]',
          'flex flex-col'
        )}
      >
        <header className="py-[14px]">
          <div className="text-[20px] leading-[24px] font-medium text-center text-r-neutral-title1">
            Supported Chains
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto pb-[20px]">
          <div className="bg-r-neutral-card-1 rounded-[8px]">
            {supportedChains.map((chainEnum) => {
              const chain = findChainByEnum(chainEnum);
              return (
                <div
                  key={chainEnum}
                  className="flex items-center gap-[8px] rounded-[8px] px-[16px] py-[10px]"
                >
                  {chain?.logo ? (
                    <img
                      src={chain.logo}
                      className="h-[20px] w-[20px] rounded-full"
                    />
                  ) : null}
                  <span className="text-[13px] leading-[16px] font-medium text-r-neutral-title-1">
                    {chain?.name || chainEnum}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Popup>
  );
};
