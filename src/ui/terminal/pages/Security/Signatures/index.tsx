import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHref, useLocation, useNavigate } from 'react-router';
import type {
  TerminalDecideOptions,
  TerminalSigningRequestView as RequestView,
} from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { useContactAlias } from '@/ui/state/contactBook';
import { ReviewChat } from '@/ui/terminal/review/ReviewChat';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import { AskHint } from '../../../feedback/AskHint';
import { resolveChainInfo } from './actions/ActionPrimitives';
import { DETAILS_KEY } from './actions/labels';
import { ParsedActionPanel } from './actions/ParsedActionPanel';
import {
  useParsedSigningAction,
  useResolvedActionTitles,
} from './actions/useParsedSigningAction';
import {
  describeHardwareDevice,
  HardwareSigningModal,
  requestLedgerHidGestureIfNeeded,
} from './HardwareSigningPanel';
import {
  TerminalGasSelector,
  useTerminalGasState,
} from './TerminalGasSelector';

const key = 'page.terminal.security.signaturesPage';
const card =
  'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large';
const PAGE_SIZE = 20;
const ERROR_QUESTIONS = {
  handoffFailed: 'handoffExpired',
  loadFailed: 'signaturesNotLoaded',
  decisionFailed: 'decisionUnknown',
} as const;

type FilterTab = 'all' | 'awaiting' | 'signed' | 'cancelled';

function classifyStatus(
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

/**
 * A transaction that was turned down before it was signed never went on
 * chain, so there is nothing to review. One whose result is not known, or
 * that was blocked, can still be opened: its page says why.
 */
function isClosedUnsigned({ signingKind, status }: RequestView): boolean {
  return (
    signingKind === 'eth_sendTransaction' &&
    (status === 'cancelled' || status === 'rejected' || status === 'expired')
  );
}

function formatModuleName(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatHost(origin: string, scope?: RequestView['scope']): string {
  if (origin.startsWith('rabby://terminal/')) {
    const mod = formatModuleName(origin.slice('rabby://terminal/'.length));
    return mod ? `Rabby Secure Terminal · ${mod}` : 'Rabby Secure Terminal';
  }
  if (
    scope === 'internal' &&
    (origin === 'https://rabby.io' ||
      origin.startsWith('chrome-extension://') ||
      origin.startsWith('moz-extension://'))
  ) {
    return 'Rabby Popup';
  }
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
}

const AccountDisplayName = ({
  address,
  signerKind,
}: {
  address: string;
  signerKind: RequestView['signerKind'];
}) => {
  const { t } = useTranslation();
  const alias = useContactAlias(address);
  return <>{alias || t(`${key}.${signerKind}`)}</>;
};

function formatShortAddress(addr: string): string {
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

function formatRelativeTime(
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

const KindIcon = ({ kind }: { kind: RequestView['signingKind'] }) => {
  const glyph =
    kind === 'personal_sign' ? (
      <span className="font-mono text-term-body-14 font-bold">T</span>
    ) : kind === 'eth_signTypedData_v4' ? (
      <span className="font-mono text-term-caption-2 font-bold">{'{}'}</span>
    ) : (
      <svg
        viewBox="0 0 16 16"
        className="h-16 w-16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8 2.2 13 5v6l-5 2.8L3 11V5l5-2.8Z" />
        <path d="M8 7.8 13 5M8 7.8 3 5M8 7.8v6" />
      </svg>
    );

  return (
    <span
      className="flex h-32 w-32 shrink-0 items-center justify-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small text-term-text-body"
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
};

const StatusDot = ({ status }: { status: RequestView['status'] }) => {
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

const Review = ({
  request,
  busy,
  anotherSigning,
  pendingDecision,
  onDecision,
  onCancelSigning,
}: {
  request: RequestView;
  busy: boolean;
  anotherSigning: boolean;
  pendingDecision?: 'confirm' | 'reject';
  onDecision: (
    decision: 'confirm' | 'reject',
    options?: TerminalDecideOptions
  ) => void;
  onCancelSigning: () => void;
}) => {
  const { t } = useTranslation();
  // Read once, for the details on the left and the review on the right.
  const parsed = useParsedSigningAction(request);
  const resolvedTitles = useResolvedActionTitles([request]);
  const displayTitle =
    request.actionLabel ??
    resolvedTitles[request.requestId] ??
    request.summary.title;
  const canDecide =
    request.status === 'awaitingApproval' &&
    request.activeApproval?.approvalComponent === 'TerminalReview';
  const isLiveHardware =
    request.signerKind === 'hardware' && request.executionMode === 'live';
  const hardwareDescriptor =
    request.signerKind === 'hardware' && request.hardwareDevice
      ? describeHardwareDevice(request.hardwareDevice)
      : undefined;
  const showGasSelector =
    canDecide && request.signingKind === 'eth_sendTransaction';
  const [hardwareModalOpen, setHardwareModalOpen] = useState(false);

  useEffect(() => {
    setHardwareModalOpen(false);
  }, [request.requestId]);

  useEffect(() => {
    if (
      request.status === 'signed' ||
      request.status === 'cancelled' ||
      request.status === 'expired' ||
      request.status === 'sealed'
    ) {
      setHardwareModalOpen(false);
    }
  }, [request.status]);

  const showHardwareModal =
    isLiveHardware &&
    (request.status === 'signing' ||
      (hardwareModalOpen &&
        ((request.status === 'awaitingApproval' &&
          Boolean(request.hardwareErrorCode || request.hardwareError)) ||
          request.status === 'rejected' ||
          request.status === 'uncertain')));
  const gasState = useTerminalGasState(request, showGasSelector);

  // A text is signed for no chain in particular.
  const chainName =
    request.signingKind === 'personal_sign'
      ? undefined
      : resolveChainInfo(request.chainId)?.name ??
        `${t(`${key}.chain`)} ${request.chainId}`;

  const submitDecision = (decision: 'confirm' | 'reject') => {
    if (decision === 'confirm' && gasState.valid) gasState.rememberLevel();
    if (decision === 'confirm' && isLiveHardware) {
      setHardwareModalOpen(true);
    }
    if (decision === 'reject') {
      setHardwareModalOpen(false);
    }
    const run = async () => {
      if (decision === 'confirm') {
        await requestLedgerHidGestureIfNeeded(request);
      }
      onDecision(
        decision,
        decision === 'confirm' && gasState.gasOverride
          ? {
              gasOverride: gasState.gasOverride,
              ...(gasState.paymentState.payment
                ? { payment: gasState.paymentState.payment }
                : {}),
            }
          : undefined
      );
    };
    void run();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-20 text-term-body-14 text-term-text-body">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-12">
        <div className="flex min-w-0 items-center gap-12">
          <KindIcon kind={request.signingKind} />
          <div className="min-w-0">
            <h2 className="text-term-title-20 font-bold text-term-title-1">
              {displayTitle}
            </h2>
            <p className="text-term-caption-1 font-normal text-term-text-foot">
              {formatHost(request.origin, request.scope)} ·{' '}
              {chainName && `${chainName} · `}
              <AccountDisplayName
                address={request.accountRef}
                signerKind={request.signerKind}
              />{' '}
              {formatShortAddress(request.accountRef)} ·{' '}
              {formatRelativeTime(request.createdAt, t)}
            </p>
          </div>
        </div>
      </header>

      {/* Two columns as high as the window leaves room for. Each scrolls
          inside itself, so the buttons stay in view. */}
      <div className="grid min-h-0 flex-1 grid-cols-12 grid-rows-[minmax(0,1fr)] gap-20 sm:flex-none sm:grid-cols-1 sm:grid-rows-none">
        <article
          className={cn(
            card,
            'col-span-4 flex min-h-0 flex-col overflow-hidden wrap-anywhere sm:col-span-1'
          )}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-12 overflow-y-auto p-16">
            <div className="flex shrink-0 items-center justify-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
              <span className="truncate text-term-body-16 font-bold text-term-title-1">
                {request.scope === 'internal'
                  ? formatHost(request.origin, request.scope)
                  : request.origin}
              </span>
            </div>

            <ParsedActionPanel request={request} parsed={parsed} />
          </div>

          {/* With the gas options open it can outgrow a low window. */}
          <footer className="flex max-h-[75%] shrink-0 flex-col gap-12 overflow-y-auto border-t border-solid border-term-line bg-term-card-bg-large p-16 sm:max-h-none">
            {showGasSelector && (
              <TerminalGasSelector
                key={request.requestId}
                state={gasState}
                disabled={busy}
              />
            )}

            <div className="flex items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-8 text-term-caption-2">
              <span className="inline-flex min-w-0 items-center gap-6 font-bold text-term-title-1">
                {hardwareDescriptor && (
                  <img
                    src={hardwareDescriptor.icon}
                    alt=""
                    className="h-18 w-18 shrink-0 rounded-full"
                  />
                )}
                <span className="truncate">
                  <AccountDisplayName
                    address={request.accountRef}
                    signerKind={request.signerKind}
                  />
                </span>
              </span>
              <span
                className="shrink-0 font-mono text-term-caption-1 text-term-text-foot"
                title={request.accountRef}
              >
                {formatShortAddress(request.accountRef)}
              </span>
            </div>

            {canDecide ? (
              <>
                {request.confirmBlockedReason && (
                  <p
                    role="alert"
                    data-testid="terminal-confirm-blocked"
                    className="rounded-term-element border border-solid border-term-red-bg-2 bg-term-red-bg-1 px-12 py-8 text-term-caption-1 text-term-red-default"
                  >
                    {request.confirmBlockedReason === 'extraFeeProtection'
                      ? t('page.signFooterBar.extraFeeProtectionBlocked')
                      : t('page.signFooterBar.processRiskAlert')}
                  </p>
                )}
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
                {isLiveHardware ? (
                  <div
                    key={request.activeApproval?.approvalId}
                    className="flex gap-12"
                  >
                    <button
                      type="button"
                      disabled={
                        busy ||
                        anotherSigning ||
                        !gasState.valid ||
                        Boolean(request.confirmBlockedReason)
                      }
                      onClick={() => submitDecision('confirm')}
                      className="inline-flex flex-1 cursor-pointer items-center justify-center gap-8 rounded-term-element bg-term-brand-default px-12 py-10 font-bold text-term-title-1 hover:bg-term-brand-4 disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40"
                    >
                      {busy && pendingDecision === 'confirm' && (
                        <ButtonSpinner />
                      )}
                      <span>{t('page.signFooterBar.beginSigning')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => submitDecision('reject')}
                      className="inline-flex min-w-[102px] shrink-0 cursor-pointer items-center justify-center gap-8 rounded-term-element border border-solid border-term-brand-4 bg-transparent px-12 py-10 font-bold text-term-brand-default hover:bg-term-brand-1 disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable"
                    >
                      {busy && pendingDecision === 'reject' && (
                        <ButtonSpinner />
                      )}
                      <span>{t('global.cancelButton')}</span>
                    </button>
                  </div>
                ) : (
                  <div
                    key={request.activeApproval?.approvalId}
                    className="grid grid-cols-2 gap-12"
                  >
                    {(['confirm', 'reject'] as const).map((decision) => (
                      <button
                        key={decision}
                        type="button"
                        disabled={
                          busy ||
                          (decision === 'confirm' &&
                            (anotherSigning ||
                              !gasState.valid ||
                              Boolean(request.confirmBlockedReason)))
                        }
                        onClick={() => submitDecision(decision)}
                        className={cn(
                          'inline-flex cursor-pointer items-center justify-center gap-8 rounded-term-element py-10 font-bold disabled:cursor-not-allowed',
                          decision === 'confirm'
                            ? 'bg-term-brand-default text-term-title-1 hover:bg-term-brand-4 disabled:bg-term-brand-disable disabled:text-term-title-1/40'
                            : 'border border-solid border-term-brand-4 bg-transparent text-term-brand-default hover:bg-term-brand-1 disabled:border-term-brand-disable disabled:text-term-brand-disable'
                        )}
                      >
                        {busy && pendingDecision === decision && (
                          <ButtonSpinner />
                        )}
                        <span>{t(`${key}.${decision}`)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div
                role="status"
                className="flex flex-col items-center justify-center py-10 text-center"
              >
                <StatusDot status={request.status} />
                {request.settledAt === undefined &&
                  request.status !== 'signing' && (
                    <p className="mt-4 text-term-caption-1 text-term-text-foot">
                      {t(`${key}.waiting`)}
                    </p>
                  )}
                {request.outcomeReason && (
                  <p className="mt-4 text-term-caption-1 text-term-text-foot">
                    {request.outcomeReason === 'deviceRejected' &&
                    request.hardwareDevice?.keyringType === 'Ledger Hardware'
                      ? t('page.signFooterBar.ledger.txRejectedByLedger')
                      : t(`${key}.reason.${request.outcomeReason}`)}
                  </p>
                )}
              </div>
            )}
          </footer>
        </article>

        {showHardwareModal && (
          <HardwareSigningModal
            request={request}
            busy={busy}
            onCancelSigning={() => {
              setHardwareModalOpen(false);
              onCancelSigning();
            }}
            onReject={() => submitDecision('reject')}
            onRetry={() => submitDecision('confirm')}
            onDismiss={() => setHardwareModalOpen(false)}
          />
        )}

        <aside
          className={cn(
            card,
            'col-span-8 flex min-h-0 flex-col p-16 sm:col-span-1 sm:h-[600px]'
          )}
        >
          <header className="flex items-center gap-8 border-b border-solid border-term-line pb-12">
            <svg
              viewBox="0 0 24 24"
              className="h-18 w-18 shrink-0 text-term-brand-default"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 4.5 5.8v5.7c0 4.3 3.1 7.7 7.5 9.5 4.4-1.8 7.5-5.2 7.5-9.5V5.8Z" />
            </svg>
            <h3 className="text-term-body-16 font-bold text-term-title-1">
              {t(`${key}.ai`)}
            </h3>
          </header>
          <ReviewChat request={request} parsed={parsed} />
        </aside>
      </div>
    </div>
  );
};

const RequestBrowser = ({ search }: { search: string }) => {
  const wallet = useWallet();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const params = new URLSearchParams(search);
  const handoffId = params.get('handoffId');
  const [selectedId, setSelectedId] = useState<string | null>(
    params.get('requestId')
  );
  const [filter, setFilter] = useState<FilterTab>('all');
  const [page, setPage] = useState(1);
  const [requests, setRequests] = useState<RequestView[]>();
  const [error, setError] = useState<
    'handoffFailed' | 'loadFailed' | 'decisionFailed'
  >();
  const [busy, setBusy] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<
    'confirm' | 'reject'
  >();
  const [refresh, setRefresh] = useState(0);
  // A request opens in a tab of its own, which carries only its ID: never a
  // handoff token, and nothing a decision could be read from.
  const listHref = useHref({ search: '' });
  const [openedId, setOpenedId] = useState<string>();
  const openRequest = (requestId: string) => {
    setOpenedId(requestId);
    window.open(
      `${listHref}?requestId=${encodeURIComponent(requestId)}`,
      '_blank',
      'noopener'
    );
  };
  const cancelledRequestIdRef = useRef<string>();

  useEffect(() => {
    // Never let a broadcast trigger or replay a single-use handoff claim.
    if (handoffId !== null) return;
    const refreshList = () => setRefresh((n) => n + 1);
    eventBus.addEventListener('terminalSigningUpdated', refreshList);
    return () =>
      eventBus.removeEventListener('terminalSigningUpdated', refreshList);
  }, [handoffId]);

  useEffect(() => {
    let current = true;
    let timer: number;
    const read = async () => {
      try {
        if (handoffId !== null) {
          const claimed = await wallet.claimTerminalSigningHandoff(handoffId);
          if (!current) return;
          if (!claimed) {
            setError('handoffFailed');
            return;
          }
          // Replace the single-use token so reloads only read the request.
          navigate(
            {
              search: `?requestId=${encodeURIComponent(claimed.requestId)}`,
            },
            { replace: true }
          );
          return;
        }
        const list = await wallet.getTerminalSigningRequests();
        if (!current) return;
        setRequests(list);
        timer = window.setTimeout(read, 5000);
      } catch {
        if (current) {
          setRequests(undefined);
          setError('loadFailed');
        }
      }
    };
    void read();
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [wallet, navigate, handoffId, refresh]);

  const cancelSigning = async () => {
    if (
      !selectedId ||
      typeof wallet.cancelTerminalSigningRequest !== 'function'
    )
      return;
    cancelledRequestIdRef.current = selectedId;
    try {
      await wallet.cancelTerminalSigningRequest(selectedId);
    } catch {
      // Refresh below reflects actual background state.
    } finally {
      setRefresh((n) => n + 1);
    }
  };

  const decide = async (
    decision: 'confirm' | 'reject',
    options?: TerminalDecideOptions
  ) => {
    const selected = requests?.find((r) => r.requestId === selectedId);
    const ref = selected?.activeApproval;
    if (
      busy ||
      selected?.status !== 'awaitingApproval' ||
      ref?.approvalComponent !== 'TerminalReview'
    ) {
      return;
    }
    setBusy(true);
    setPendingDecision(decision);
    setError(undefined);
    cancelledRequestIdRef.current = undefined;
    try {
      const accepted = options
        ? await wallet.decideTerminalSigningRequest(ref, decision, options)
        : await wallet.decideTerminalSigningRequest(ref, decision);
      if (!accepted && cancelledRequestIdRef.current !== selected.requestId) {
        const latest =
          typeof wallet.getTerminalSigningRequest === 'function'
            ? await wallet
                .getTerminalSigningRequest(selected.requestId)
                .catch(() => undefined)
            : undefined;
        // Hardware signing failures are shown inside HardwareSigningModal
        // (matching production ApprovalPopupContainer); avoid duplicating a
        // generic decisionFailed banner.
        const isHandledByHardwareModal =
          latest?.signerKind === 'hardware' &&
          latest.executionMode === 'live' &&
          (Boolean(latest.hardwareErrorCode || latest.hardwareError) ||
            latest.outcomeReason === 'deviceRejected' ||
            latest.status === 'uncertain');
        if (!isHandledByHardwareModal) {
          setError('decisionFailed');
        }
      }
    } catch {
      if (cancelledRequestIdRef.current !== selected.requestId) {
        setError('decisionFailed');
      }
    } finally {
      setBusy(false);
      setPendingDecision(undefined);
      setRefresh((n) => n + 1);
    }
  };

  const selected =
    selectedId !== null
      ? requests?.find((r) => r.requestId === selectedId)
      : undefined;

  const ordered = requests
    ? [...requests].sort((a, b) => b.createdAt - a.createdAt)
    : [];

  const counts = {
    all: ordered.length,
    awaiting: ordered.filter((r) => classifyStatus(r.status) === 'awaiting')
      .length,
    signed: ordered.filter((r) => classifyStatus(r.status) === 'signed').length,
    cancelled: ordered.filter((r) => classifyStatus(r.status) === 'cancelled')
      .length,
  };

  const filtered =
    filter === 'all'
      ? ordered
      : ordered.filter((r) => classifyStatus(r.status) === filter);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const resolvedTitles = useResolvedActionTitles(
    selectedId === null ? pageItems : []
  );

  if (!requests) {
    if (error) {
      return (
        <div
          className={cn(card, 'px-16 py-40 text-center text-term-text-body')}
          role="status"
        >
          {t(`${key}.${error}`)}
          <AskHint question={ERROR_QUESTIONS[error]} />
          <button
            type="button"
            className="ml-12 cursor-pointer text-term-blue-default"
            onClick={() => {
              setError(undefined);
              if (handoffId !== null)
                navigate({ search: '' }, { replace: true });
              else setRefresh((n) => n + 1);
            }}
          >
            {t(`${key}.reload`)}
          </button>
        </div>
      );
    }
    return (
      <section className={cn(card, 'flex flex-col p-16')} role="status">
        <span className="sr-only">{t(`${key}.loading`)}</span>
        <div className="mb-12 flex items-center justify-between gap-12">
          <div className="h-[34px] w-[300px] max-w-full rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse" />
          <div className="h-[28px] w-[140px] rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse" />
        </div>
        <div className="flex flex-col gap-8">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              aria-hidden="true"
              className="h-[52px] w-full rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
            />
          ))}
        </div>
      </section>
    );
  }

  if (selectedId !== null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-12">
        {error && (
          <p role="alert" className="text-term-body-14 text-term-red-default">
            {t(`${key}.${error}`)}
            <AskHint question={ERROR_QUESTIONS[error]} />
          </p>
        )}
        {selected ? (
          <Review
            key={selected.requestId}
            request={selected}
            busy={busy}
            anotherSigning={Boolean(
              requests.some(
                (r) =>
                  r.status === 'signing' && r.requestId !== selected.requestId
              )
            )}
            pendingDecision={pendingDecision}
            onDecision={decide}
            onCancelSigning={() => void cancelSigning()}
          />
        ) : (
          <div
            className={cn(
              card,
              'flex flex-col items-center gap-12 px-16 py-60 text-center text-term-text-body'
            )}
          >
            <p>{t(`${key}.missing`)}</p>
            <button
              type="button"
              className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 py-6 text-term-body-14 font-medium text-term-title-1"
              onClick={() => {
                setSelectedId(null);
                setError(undefined);
                if (search) navigate({ search: '' }, { replace: true });
              }}
            >
              ‹ {t(`${key}.backToList`)}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      className={cn(
        card,
        'flex flex-col text-term-body-14 text-term-text-body'
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-12 px-16 py-12">
        <div
          role="tablist"
          className="inline-flex flex-wrap gap-0 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small p-4"
        >
          {(['all', 'awaiting', 'signed', 'cancelled'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={filter === tab}
              aria-pressed={filter === tab}
              onClick={() => {
                setFilter(tab);
                setPage(1);
              }}
              className="inline-flex cursor-pointer items-center gap-6 rounded-term-element px-10 py-4 text-term-body-14 font-medium text-term-text-foot aria-pressed:rounded-[5px] aria-pressed:bg-term-tab-active aria-pressed:font-bold aria-pressed:text-term-bg-1"
            >
              <span>{t(`${key}.filter.${tab}`)}</span>
              <span className="text-term-caption-1 font-normal opacity-80">
                {counts[tab]}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-8 text-term-caption-1 font-medium text-term-text-foot">
          <button
            type="button"
            aria-label={t(`${key}.prevPage`)}
            disabled={currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="flex h-24 w-24 cursor-pointer items-center justify-center rounded-term-element hover:bg-term-card-bg-small hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ‹
          </button>
          <span className="min-w-[40px] text-center text-term-text-body">
            {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            aria-label={t(`${key}.nextPage`)}
            disabled={currentPage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="flex h-24 w-24 cursor-pointer items-center justify-center rounded-term-element hover:bg-term-card-bg-small hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ›
          </button>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-12 border-t border-solid border-term-line px-16 py-8 text-term-caption-1 font-medium text-term-text-sec sm:grid-cols-1">
        <span>{t(`${key}.columns.request`)}</span>
        <span className="sm:hidden">{t(`${key}.columns.address`)}</span>
        <span className="sm:hidden">{t(`${key}.columns.status`)}</span>
        <span className="sm:hidden">{t(`${key}.columns.time`)}</span>
      </div>

      {pageItems.length > 0 ? (
        <div className="flex flex-col">
          {pageItems.map((request) => (
            <button
              key={request.requestId}
              type="button"
              aria-pressed={request.requestId === openedId}
              disabled={isClosedUnsigned(request)}
              title={
                isClosedUnsigned(request)
                  ? t(`${DETAILS_KEY}.cancelledTx`)
                  : undefined
              }
              onClick={() => openRequest(request.requestId)}
              className="grid w-full cursor-pointer grid-cols-[minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-12 border-t border-solid border-term-line px-16 py-12 text-left transition-colors enabled:hover:bg-term-card-bg-small disabled:cursor-default aria-pressed:bg-term-card-bg-small sm:grid-cols-1"
            >
              <div className="flex min-w-0 items-center gap-12">
                <KindIcon kind={request.signingKind} />
                <div className="min-w-0">
                  <div className="truncate text-term-body-14 font-bold text-term-title-1">
                    {request.actionLabel ??
                      resolvedTitles[request.requestId] ??
                      request.summary.title}
                  </div>
                  <div className="truncate text-term-caption-1 font-normal text-term-text-foot">
                    {formatHost(request.origin, request.scope)}
                  </div>
                </div>
              </div>

              <div className="min-w-0" title={request.accountRef}>
                <div className="truncate text-term-body-14 font-bold text-term-title-1">
                  <AccountDisplayName
                    address={request.accountRef}
                    signerKind={request.signerKind}
                  />
                </div>
                <div className="truncate font-mono text-term-caption-1 font-normal text-term-text-foot">
                  {formatShortAddress(request.accountRef)}
                </div>
              </div>

              <div className="min-w-0">
                <StatusDot status={request.status} />
              </div>

              <div className="flex items-center justify-between gap-8 text-term-body-14 font-normal text-term-text-foot">
                <span title={new Date(request.createdAt).toISOString()}>
                  {formatRelativeTime(request.createdAt, t)}
                </span>
                {!isClosedUnsigned(request) && (
                  <span aria-hidden="true" className="text-term-text-sec">
                    ›
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="border-t border-solid border-term-line px-16 py-60 text-center text-term-text-foot">
          {t(`${key}.${requests.length ? 'empty' : 'noRequests'}`)}
        </div>
      )}
    </section>
  );
};

export default function SignaturesPage() {
  const { search } = useLocation();
  return <RequestBrowser key={search} search={search} />;
}
