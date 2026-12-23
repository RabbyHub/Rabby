import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import { cn } from '@/ui/utils/cn';

const key = 'page.terminal.security.signaturesPage.policy';
const tones = {
  matched: 'bg-term-green-bg-1 text-term-green-default',
  verified: 'bg-term-brand-1 text-term-brand-default',
  manual: 'bg-term-orange-bg-1 text-term-orange-default',
  blocked: 'bg-term-red-bg-1 text-term-red-default',
};

export function SigningPolicyNotice({
  request,
}: {
  request: TerminalSigningRequestView;
}) {
  const { t } = useTranslation();
  const {
    scope,
    callerSurface,
    allowlistMatch,
    policyDecision,
    policyReasons,
    status,
    confirmBlockedReason,
  } = request;
  const blocked =
    status === 'blocked' ||
    policyDecision === 'deny' ||
    policyDecision === 'unavailable' ||
    allowlistMatch === 'blocked' ||
    !!confirmBlockedReason;
  if (
    status === 'signed' &&
    allowlistMatch === 'not_applicable' &&
    !blocked &&
    !policyReasons.length
  )
    return null;

  const internal = scope === 'internal';
  const source = internal
    ? 'internal'
    : callerSurface === 'terminalWebsite'
    ? 'guard'
    : 'external';
  const state = blocked
    ? 'blocked'
    : allowlistMatch !== 'matched' ||
      policyReasons.includes('delegationRisk') ||
      policyReasons.includes('agentGrant')
    ? 'manual'
    : internal && request.riskLevel === 'none'
    ? 'verified'
    : 'matched';
  const reason = confirmBlockedReason ?? policyReasons[0];
  const fallback = t(`${key}.${policyDecision}`);
  const message =
    reason && /^[a-zA-Z]+$/.test(reason)
      ? t(`${key}.reason.${reason}`, { defaultValue: fallback })
      : fallback;
  return (
    <section
      aria-label={t(key + '.label')}
      className="flex flex-col gap-6 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10 font-term"
    >
      <div className="flex items-center justify-between gap-8 text-term-caption-2 font-medium text-term-title-1">
        <span>{t(`${key}.source.${source}`)}</span>
        <span
          className={cn(
            'shrink-0 rounded-full px-8 py-2 text-term-caption-1 font-medium',
            tones[state]
          )}
        >
          {t(`${key}.status.${state}`)}
        </span>
      </div>
      <p className="m-0 text-term-caption-1 font-normal text-term-text-body">
        {message ?? fallback}
      </p>
    </section>
  );
}
