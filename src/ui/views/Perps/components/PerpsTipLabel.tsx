import React from 'react';
import { Tooltip, TooltipProps } from 'antd';
import { DashedUnderlineText } from '../../DesktopPerps/components/DashedUnderlineText';

/**
 * Dashed-underline label with a hover tip. The simple perps detail page uses
 * this instead of ⓘ icons so every explained field reads the same way.
 */
export const PerpsTipLabel = ({
  tip,
  children,
  placement = 'top',
}: {
  tip: React.ReactNode;
  children: React.ReactNode;
  placement?: TooltipProps['placement'];
}) => (
  <Tooltip classNames={{ root: 'rectangle' }} placement={placement} title={tip}>
    <DashedUnderlineText needCursor={false}>{children}</DashedUnderlineText>
  </Tooltip>
);
