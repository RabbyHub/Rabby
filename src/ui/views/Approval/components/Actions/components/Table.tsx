import React, { ReactNode } from 'react';
import IconQuestionMark from 'ui/assets/sign/tx/question-mark.svg';
import { Tooltip } from 'antd';
import clsx from 'clsx';
import styles from './Table.module.css';
import { APPROVAL_TOOLTIP_ALIGN } from '@/ui/views/Approval/components/tooltipAlign';
import { getParentPopupContainer } from '@/ui/utils/popupContainer';

const Table = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => {
  return <div className={className}>{children}</div>;
};

const Col = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => {
  return (
    <div className={clsx(styles.col, 'col group', className)}>{children}</div>
  );
};

const Row = ({
  children,
  isTitle = false,
  tip,
  className,
  wrap,
  itemsCenter,
}: {
  children: ReactNode;
  isTitle?: boolean;
  tip?: string;
  className?: string;
  wrap?: boolean;
  itemsCenter?: boolean;
}) => {
  return (
    <div
      className={clsx(
        styles.row,
        'row relative',
        {
          title: isTitle,
          'items-center': itemsCenter || tip,
          wrap: wrap,
        },
        className
      )}
    >
      {children}
      {tip && (
        <Tooltip
          getPopupContainer={getParentPopupContainer}
          align={APPROVAL_TOOLTIP_ALIGN}
          title={tip}
          classNames={{ root: 'w-[max-content]' }}
        >
          <img src={IconQuestionMark} className="icon icon-tip ml-6 inline" />
        </Tooltip>
      )}
    </div>
  );
};

export { Table, Col, Row };
