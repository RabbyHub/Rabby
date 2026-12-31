import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import { cn } from '@/ui/utils/cn';
const key = 'page.terminal.security.signaturesPage';
export type FilterTab = 'all' | 'awaiting' | 'signed' | 'cancelled';

export function classifyStatus(
  status: RequestView['status']
): Exclude<FilterTab, 'all'> {
  if (
    status === 'awaitingApproval' ||
    status === 'queued' ||
    status === 'transferring' ||
    status === 'signing'
  ) {
    return 'awaiting';
  }
  if (status === 'signed') return 'signed';
  return 'cancelled';
}

export function formatShortAddress(addr: string): string {
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

export function formatRelativeTime(
  timestamp: number,
  t: (k: string, opts?: Record<string, unknown>) => string
): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return t(`${key}.time.justNow`);
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t(`${key}.time.minutesAgo`, { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t(`${key}.time.hoursAgo`, { count: hours });
  const days = Math.floor(hours / 24);
  return t(`${key}.time.daysAgo`, { count: days });
}

export const StatusDot = ({ status }: { status: RequestView['status'] }) => {
  const { t } = useTranslation();
  const group = classifyStatus(status);
  const dotClass =
    group === 'awaiting'
      ? 'bg-term-orange-default'
      : group === 'signed'
      ? 'bg-term-green-default'
      : status === 'blocked' || status === 'uncertain'
      ? 'bg-term-red-default'
      : 'bg-term-text-foot';
  const textClass =
    group === 'awaiting'
      ? 'text-term-orange-default'
      : group === 'signed'
      ? 'text-term-green-default'
      : status === 'blocked' || status === 'uncertain'
      ? 'text-term-red-default'
      : 'text-term-text-body';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-6 text-term-body-14 font-medium',
        textClass
      )}
    >
      <span className={cn('h-6 w-6 shrink-0 rounded-full', dotClass)} />
      <span>{t(`${key}.status.${status}`)}</span>
    </span>
  );
};
