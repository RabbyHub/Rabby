import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { useContactAlias } from '@/ui/state/contactBook';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useWallet } from '@/ui/utils/WalletContext';
import { cn } from '@/ui/utils/cn';
import { TerminalDialog } from '../../../components/TerminalDialog';
import { AskHint } from '../../../feedback/AskHint';
import { ParsedActionPanel } from './actions/ParsedActionPanel';
import { useParsedSigningAction } from './actions/useParsedSigningAction';

const key = 'page.terminal.security.signaturesPage';

const formatShortAddress = (address: string) =>
  address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;

const formatInternalOrigin = (origin: string) => {
  if (origin.startsWith('rabby://terminal/')) {
    const mod = origin
      .slice('rabby://terminal/'.length)
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
    return mod ? `Rabby Secure Terminal · ${mod}` : 'Rabby Secure Terminal';
  }
  return origin;
};

function findActiveInternalRequest(
  list: TerminalSigningRequestView[]
): TerminalSigningRequestView | undefined {
  return list.find(
    (item) =>
      item.scope === 'internal' &&
      item.status === 'awaitingApproval' &&
      item.activeApproval?.approvalComponent === 'TerminalReview'
  );
}

/**
 * In-place review modal for internal terminal signing requests (e.g. Gas Account,
 * future Trade / Perps / Approvals). Keeps the calling page mounted so multi-step
 * flows and post-sign callbacks continue cleanly after user confirmation.
 */
const ButtonSpinner = () => (
  <svg
    viewBox="0 0 16 16"
    className="h-14 w-14 shrink-0 motion-safe:animate-spin"
    fill="none"
    aria-hidden="true"
  >
    <circle
      cx="8"
      cy="8"
      r="6"
      stroke="currentColor"
      strokeOpacity="0.25"
      strokeWidth="2"
    />
    <path
      d="M14 8a6 6 0 0 0-6-6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

const RequestDetails = ({
  request,
}: {
  request: TerminalSigningRequestView;
}) => (
  <ParsedActionPanel
    request={request}
    parsed={useParsedSigningAction(request)}
  />
);

export function InternalSigningDialog() {
  const wallet = useWallet();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const unlocked = useWalletStatusStore((s) => s.isBooted && s.isUnlocked);
  const [request, setRequest] = useState<TerminalSigningRequestView>();
  const accountAlias = useContactAlias(request?.accountRef);
  const [busy, setBusy] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<
    'confirm' | 'reject'
  >();
  const [error, setError] = useState<boolean | 'signingBusy'>(false);

  const onSignaturesPage = pathname === '/security/signatures';

  const sync = useCallback(async () => {
    if (!unlocked || onSignaturesPage) {
      setRequest(undefined);
      return;
    }
    try {
      const list = await wallet.getTerminalSigningRequests();
      const next = findActiveInternalRequest(list);
      setRequest((prev) => {
        if (
          prev?.activeApproval?.approvalId !== next?.activeApproval?.approvalId
        ) {
          setError(false);
        }
        return next;
      });
    } catch {
      setRequest(undefined);
    }
  }, [unlocked, onSignaturesPage, wallet]);

  useEffect(() => {
    void sync();
    if (!unlocked || onSignaturesPage) return;
    const onUpdated = () => {
      void sync();
    };
    eventBus.addEventListener('terminalSigningUpdated', onUpdated);
    return () =>
      eventBus.removeEventListener('terminalSigningUpdated', onUpdated);
  }, [sync, unlocked, onSignaturesPage]);

  const decide = async (decision: 'confirm' | 'reject') => {
    const ref = request?.activeApproval;
    if (
      busy ||
      !request ||
      request.status !== 'awaitingApproval' ||
      ref?.approvalComponent !== 'TerminalReview'
    ) {
      return;
    }
    setBusy(true);
    setPendingDecision(decision);
    setError(false);
    try {
      const {
        accepted,
        busy: occupied,
      } = await wallet.decideTerminalSigningWithStatus(ref, decision);
      if (!accepted) {
        setError(occupied ? 'signingBusy' : true);
      } else {
        setRequest(undefined);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setPendingDecision(undefined);
      void sync();
    }
  };

  if (!request || !request.activeApproval || onSignaturesPage || !unlocked) {
    return null;
  }

  return (
    <TerminalDialog
      title={request.actionLabel ?? request.summary.title}
      className="w-[440px]"
      onClose={() => {
        if (!busy) void decide('reject');
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-12 overflow-y-auto p-16">
          <div className="flex items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-8">
            <span className="truncate text-term-caption-2 font-medium text-term-title-1">
              {formatInternalOrigin(request.origin)}
            </span>
            <span className="shrink-0 text-term-caption-1 text-term-text-foot">
              {t(`${key}.chain`)} {request.chainId}
            </span>
          </div>

          <RequestDetails key={request.requestId} request={request} />

          {error && (
            <p
              role="alert"
              className="text-term-caption-2 text-term-red-default"
            >
              {t(
                `${key}.${error === 'signingBusy' ? error : 'decisionFailed'}`
              )}
              {/* No button here: closing this dialog rejects the request. */}
              <AskHint question="decisionUnknown" />
            </p>
          )}
        </div>

        <footer className="flex shrink-0 flex-col gap-12 border-t border-solid border-term-line bg-term-card-bg-large p-16">
          <div className="flex items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-8 text-term-caption-2">
            <span className="truncate font-bold text-term-title-1">
              {accountAlias || t(`${key}.${request.signerKind}`)}
            </span>
            <span
              className="shrink-0 font-mono text-term-caption-1 text-term-text-foot"
              title={request.accountRef}
            >
              {formatShortAddress(request.accountRef)}
            </span>
          </div>

          {request.executionMode !== 'live' && (
            <p className="text-term-caption-1 text-term-text-foot">
              {t(
                `${key}.${
                  request.signerKind === 'hardware'
                    ? 'hardwareUnavailable'
                    : 'simulation'
                }`
              )}
            </p>
          )}

          <div
            key={request.activeApproval.approvalId}
            className="grid grid-cols-2 gap-12"
          >
            {(['confirm', 'reject'] as const).map((decision) => (
              <button
                key={decision}
                type="button"
                disabled={busy}
                onClick={() => void decide(decision)}
                className={cn(
                  'inline-flex cursor-pointer items-center justify-center gap-8 rounded-term-element py-10 font-bold disabled:cursor-not-allowed',
                  decision === 'confirm'
                    ? 'bg-term-brand-default text-term-title-1 hover:bg-term-brand-4 disabled:bg-term-brand-disable disabled:text-term-title-1/40'
                    : 'border border-solid border-term-brand-4 bg-transparent text-term-brand-default hover:bg-term-brand-1 disabled:border-term-brand-disable disabled:text-term-brand-disable'
                )}
              >
                {busy && pendingDecision === decision && <ButtonSpinner />}
                <span>{t(`${key}.${decision}`)}</span>
              </button>
            ))}
          </div>
        </footer>
      </div>
    </TerminalDialog>
  );
}
