import React from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import type { SupportRecord } from '.';

const key = 'page.terminal.support.record';

const STATUS_TONE: Record<SupportRecord['status'], string> = {
  pending: 'bg-term-orange-bg-1 text-term-orange-default',
  failed: 'bg-term-red-bg-1 text-term-red-default',
  success: 'bg-term-green-bg-1 text-term-green-default',
  active: 'bg-term-card-bg-small text-term-text-body',
  signed: 'bg-term-card-bg-small text-term-text-body',
};
const RISK_TONE = {
  danger: 'bg-term-red-bg-1 text-term-red-default',
  warning: 'bg-term-orange-bg-1 text-term-orange-default',
};
const tagClassName =
  'shrink-0 rounded-[4px] px-6 py-2 text-term-tag-label font-bold';

/** How it stands, or how risky it is where that is known. */
export const RecordTag = ({
  record: { status, risk },
}: {
  record: SupportRecord;
}) => {
  const { t } = useTranslation();
  return (
    <span
      className={cn(tagClassName, risk ? RISK_TONE[risk] : STATUS_TONE[status])}
    >
      {t(risk ? `${key}.risk.${risk}` : `${key}.status.${status}`)}
    </span>
  );
};

/** A record on its own surface: by the input and in a message. */
export const RecordCard = ({
  record,
  children,
}: {
  record: SupportRecord;
  children?: React.ReactNode;
}) => (
  <div className="flex items-start gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-10 py-8">
    <RecordSummary record={record} />
    {children}
  </div>
);

/** A record in a few words: in the list, by the input and in a message. */
export const RecordSummary = ({ record }: { record: SupportRecord }) => {
  const { title, amounts, chain, protocol, at } = record;
  const details = [
    chain,
    protocol,
    at !== undefined && dayjs(at).format('MM-DD HH:mm'),
  ].filter(Boolean);

  return (
    <span className="flex min-w-0 flex-1 flex-col gap-4 text-left whitespace-normal">
      <span className="flex min-w-0 items-center gap-6">
        <span className="truncate text-term-body-14 font-medium text-term-title-1">
          {title}
        </span>
        <RecordTag record={record} />
      </span>
      {amounts.length > 0 && (
        <span className="text-term-caption-1 font-normal [overflow-wrap:anywhere] text-term-text-body tabular-nums">
          {amounts.join('  ')}
        </span>
      )}
      {details.length > 0 && (
        <span className="text-term-caption-1 font-normal [overflow-wrap:anywhere] text-term-text-foot tabular-nums">
          {details.join(' · ')}
        </span>
      )}
    </span>
  );
};
