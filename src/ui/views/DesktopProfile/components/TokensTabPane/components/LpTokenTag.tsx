import React from 'react';

import cx from 'clsx';
import { Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import { getParentPopupContainer } from '@/ui/utils/popupContainer';

import { ReactComponent as RCLpTokenIconCC } from '@/ui/assets/lpToken-cc.svg';

const Overlay = ({ protocolName }: { protocolName: string }) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-8 py-6">
      <div className="flex gap-4">
        <RCLpTokenIconCC className="w-16 h-16 text-r-neutral-title2 cursor-pointer" />
        <div className="text-12 text-white font-semibold">
          {t('component.LpTokenTag.descriptionFor', {
            protocolName:
              protocolName?.charAt(0).toUpperCase() + protocolName?.slice(1),
          })}
        </div>
      </div>
    </div>
  );
};

export const LpTokenTag = ({
  iconClassName,
  className,
  size = 16,
  protocolName,
  inModal,
}: {
  iconClassName?: string;
  className?: string;
  size?: number;
  protocolName: string;
  /** In a scrolling list: mount the tooltip next to the icon. */
  inModal?: boolean;
}) => {
  return (
    <Tooltip
      getPopupContainer={inModal ? getParentPopupContainer : undefined}
      title={<Overlay protocolName={protocolName} />}
      mouseEnterDelay={0}
    >
      <RCLpTokenIconCC
        width={size}
        height={size}
        className={cx(
          'text-rb-neutral-secondary cursor-pointer',
          iconClassName,
          className
        )}
        style={{ width: size, height: size }}
      />
    </Tooltip>
  );
};
