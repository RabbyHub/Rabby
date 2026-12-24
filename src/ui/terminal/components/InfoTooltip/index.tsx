import React from 'react';
import { Tooltip } from 'antd';
import { ReactComponent as RcIconInfo } from '@/ui/assets/info-cc.svg';
import type { SupportQuestion } from '../../support/questions';
import { openSupport } from '../../support/supportStore';

/** Explains on hover. A click asks further about it in the conversation. */
export function InfoTooltip({
  hint,
  question,
}: {
  hint: string;
  question: SupportQuestion;
}) {
  return (
    <Tooltip title={hint} trigger={['hover', 'focus']}>
      <button
        type="button"
        aria-label={hint}
        className="inline-flex cursor-pointer rounded-full border-0 bg-transparent p-0 text-term-text-foot hover:text-term-text-body focus-visible:outline-2 focus-visible:outline-term-brand-default"
        onClick={() => openSupport(question)}
      >
        <RcIconInfo className="h-14 w-14" />
      </button>
    </Tooltip>
  );
}
