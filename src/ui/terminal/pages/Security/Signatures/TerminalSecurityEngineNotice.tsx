import React from 'react';
import { useTranslation } from 'react-i18next';
import { Level } from '@rabby-wallet/rabby-security-engine/dist/rules';
import { cn } from '@/ui/utils/cn';
import type { TerminalSecurityEngineState } from './useTerminalSecurityEngine';

const LEVEL_STYLES: Readonly<
  Record<
    Level,
    {
      readonly badge: string;
      readonly label: string;
    }
  >
> = {
  [Level.FORBIDDEN]: {
    badge: 'bg-term-red-bg-1 text-term-red-default',
    label: 'Forbidden',
  },
  [Level.DANGER]: {
    badge: 'bg-term-red-bg-1 text-term-red-default',
    label: 'Danger',
  },
  [Level.WARNING]: {
    badge: 'bg-term-orange-bg-1 text-term-orange-default',
    label: 'Warning',
  },
  [Level.SAFE]: {
    badge: 'bg-term-green-bg-1 text-term-green-default',
    label: 'Safe',
  },
  [Level.ERROR]: {
    badge: 'bg-term-red-bg-1 text-term-red-default',
    label: 'Error',
  },
};

export interface TerminalSecurityEngineNoticeProps {
  readonly state: TerminalSecurityEngineState;
  readonly disabled?: boolean;
}

export const TerminalSecurityEngineNotice: React.FC<TerminalSecurityEngineNoticeProps> = ({
  state,
  disabled = false,
}) => {
  const { t } = useTranslation();

  if (state.status === 'skipped') {
    return null;
  }

  if (state.status === 'loading') {
    return (
      <section
        role="status"
        data-testid="terminal-security-engine-loading"
        className="flex items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10 font-term"
      >
        <span className="text-term-caption-2 font-medium text-term-title-1">
          Security Engine
        </span>
        <span className="text-term-caption-1 font-normal text-term-text-foot">
          Checking risks...
        </span>
      </section>
    );
  }

  if (state.status === 'error') {
    return (
      <section
        role="alert"
        data-testid="terminal-security-engine-error"
        className="flex flex-col gap-8 rounded-term-element border border-solid border-term-red-bg-2 bg-term-red-bg-1 px-12 py-10 font-term"
      >
        <div className="flex items-center justify-between gap-8">
          <span className="text-term-caption-2 font-medium text-term-red-default">
            Security Engine unavailable
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={state.retry}
            className="cursor-pointer rounded-term-element border border-solid border-term-red-4 bg-transparent px-8 py-2 text-term-caption-1 font-medium text-term-red-default hover:bg-term-red-bg-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Retry
          </button>
        </div>
        <p className="m-0 text-term-caption-1 font-normal text-term-text-body">
          Security rules could not be evaluated. Signing is blocked until the
          check succeeds.
        </p>
      </section>
    );
  }

  if (state.findings.length === 0) {
    return null;
  }

  const headerLevel =
    state.securityLevel ??
    (state.findings.some((f) => f.level === Level.SAFE)
      ? Level.SAFE
      : state.findings[0]?.level);
  const headerTone = headerLevel ? LEVEL_STYLES[headerLevel] : undefined;
  const canIgnoreAll =
    !state.hasForbidden && state.unacknowledgedIgnorableKeys.length > 0;

  return (
    <section
      aria-label="Security Engine"
      data-testid="terminal-security-engine-notice"
      className={cn(
        'flex flex-col gap-8 rounded-term-element border border-solid px-12 py-10 font-term',
        state.hasForbidden
          ? 'border-term-red-bg-2 bg-term-red-bg-1'
          : state.blocked
          ? 'border-term-orange-bg-2 bg-term-card-bg-large'
          : 'border-term-line-card-lg bg-term-card-bg-large'
      )}
    >
      <div className="flex items-center justify-between gap-8">
        <div className="flex items-center gap-6">
          <span className="text-term-caption-2 font-medium text-term-title-1">
            Security Engine
          </span>
          {headerTone && (
            <span
              className={cn(
                'shrink-0 rounded-full px-8 py-2 text-term-caption-1 font-medium',
                headerTone.badge
              )}
            >
              {headerTone.label}
            </span>
          )}
        </div>
        {canIgnoreAll && (
          <button
            type="button"
            disabled={disabled}
            data-testid="terminal-security-ignore-all"
            onClick={state.acknowledgeAll}
            className="cursor-pointer text-term-caption-1 font-medium text-term-brand-default hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t('page.signFooterBar.ignoreAll', { defaultValue: 'Ignore all' })}
          </button>
        )}
      </div>

      <ul className="m-0 flex list-none flex-col gap-6 p-0">
        {state.findings.map((finding) => {
          const tone = LEVEL_STYLES[finding.level];
          return (
            <li
              key={finding.key}
              data-testid={`terminal-security-rule-${finding.id}`}
              className="flex items-start justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small px-10 py-8"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                <div className="flex items-center gap-6">
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-6 py-1 text-term-tag-label font-medium',
                      tone.badge
                    )}
                  >
                    {tone.label}
                  </span>
                  {finding.acknowledged && (
                    <span className="text-term-tag-label font-normal text-term-text-foot">
                      {t('page.securityEngine.riskProcessed', {
                        defaultValue: 'Ignored',
                      })}
                    </span>
                  )}
                </div>
                <p className="m-0 text-term-caption-1 font-normal text-term-text-body">
                  {finding.description}
                </p>
              </div>

              {finding.level === Level.FORBIDDEN ? (
                <span className="shrink-0 text-term-caption-1 font-medium text-term-red-default">
                  Blocked
                </span>
              ) : finding.ignorable ? (
                <button
                  type="button"
                  disabled={disabled}
                  data-testid={`terminal-security-rule-action-${finding.id}`}
                  onClick={() =>
                    finding.acknowledged
                      ? state.undoAcknowledge(finding.key)
                      : state.acknowledge(finding.key)
                  }
                  className={cn(
                    'shrink-0 cursor-pointer text-term-caption-1 font-medium hover:underline disabled:cursor-not-allowed disabled:opacity-50',
                    finding.acknowledged
                      ? 'text-term-text-foot'
                      : 'text-term-brand-default'
                  )}
                >
                  {finding.acknowledged
                    ? t('page.securityEngine.undo', { defaultValue: 'Undo' })
                    : t('page.securityEngine.ignoreAlert', {
                        defaultValue: 'Ignore',
                      })}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {state.hasForbidden && (
        <p className="m-0 text-term-caption-1 font-normal text-term-red-default">
          Blocked by Security Engine. This request cannot be confirmed.
        </p>
      )}
    </section>
  );
};
