import ThemeIcon from '@/ui/component/ThemeMode/ThemeIcon';
import clsx from 'clsx';
import React from 'react';
import { useNavigate } from 'react-router';
import { ReactComponent as RcIconArrowRight } from 'ui/assets/dashboard/settings/icon-right-arrow.svg';
import { EcoChains } from 'ui/views/Ecology/constants';

export const EcologyContent = () => {
  const navigate = useNavigate();

  return (
    <div className="flex flex-col gap-[12px] pb-[8px]">
      {EcoChains.map((item) => {
        return (
          <div
            key={item.id}
            className={clsx(
              'flex items-center gap-[12px] p-[15px]',
              'rounded-[6px] bg-r-neutral-card-2 cursor-pointer',
              'border-[1px] border-transparent',
              'hover:border-rabby-blue-default hover:bg-r-blue-light1'
            )}
            onClick={() => {
              navigate(`/ecology/${item.id}`);
            }}
          >
            <img
              src={item.logo}
              alt={item.name + ' logo'}
              className="w-[24px] h-[24px] shrink-0"
            />
            <div className="text-r-neutral-title-1 text-[15px] font-medium flex-1">
              {item?.name}
            </div>
            <ThemeIcon src={RcIconArrowRight} className="ml-auto" />
          </div>
        );
      })}
    </div>
  );
};
