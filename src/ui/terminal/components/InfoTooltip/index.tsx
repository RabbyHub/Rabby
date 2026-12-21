import React from 'react';
import { Tooltip } from 'antd';
import { ReactComponent as RcIconInfo } from '@/ui/assets/info-cc.svg';

export function InfoTooltip({ hint }: { hint: string }) {
  return (
    <Tooltip title={hint} trigger={['hover', 'focus']}>
      <span
        role="img"
        aria-label={hint}
        tabIndex={0}
        className="inline-flex cursor-help rounded-full text-term-text-foot hover:text-term-text-body focus-visible:outline-2 focus-visible:outline-term-brand-default"
      >
        <RcIconInfo className="h-14 w-14" />
      </span>
    </Tooltip>
  );
}
