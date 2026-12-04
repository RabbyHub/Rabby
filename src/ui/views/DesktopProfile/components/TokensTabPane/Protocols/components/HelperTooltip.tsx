import Tooltip, { TooltipProps } from 'antd/es/tooltip';
import cx from 'clsx';
import React, { ReactNode } from 'react';

export type HelperTooltipProps = {
  children: ReactNode;
  inParent?: boolean;
  disable?: boolean;
} & TooltipProps;

export const HelperTooltip = ({
  children,
  inParent,
  rootClassName,
  disable,
  title,
  ...rest
}: HelperTooltipProps) => {
  return disable ? (
    <>{children}</>
  ) : (
    <Tooltip
      title={title}
      getTooltipContainer={inParent ? (dom) => dom : undefined}
      rootClassName={cx('rectangle addressType__tooltip', rootClassName)}
      mouseEnterDelay={0}
      {...rest}
    >
      {children}
    </Tooltip>
  );
};

export default HelperTooltip;
