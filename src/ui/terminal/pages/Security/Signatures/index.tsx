import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import { TxSummary } from './TxSummary';
import { TypedDataSummary } from './TypedDataSummary';

const key = 'page.terminal.security.signaturesPage';
const card =
  'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large';
const PAGE_SIZE = 10;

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

function formatHost(origin: string): string {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
}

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

const Badges = ({ request }: { request: RequestView }) => {
  const { t } = useTranslation();
  const { riskLevel, status } = request;
  return (
    <div className="flex flex-wrap gap-6 text-term-caption-1 font-medium">
      <span className="rounded-term-element bg-term-card-bg-small px-8 py-4 text-term-text-body">
        {t(`${key}.status.${status}`)}
      </span>
      <span
        className={cn(
          'rounded-term-element px-8 py-4',
          riskLevel === 'high' || riskLevel === 'critical'
            ? 'bg-term-red-bg-1 text-term-red-default'
            : riskLevel === 'medium'
            ? 'bg-term-orange-bg-1 text-term-orange-default'
            : 'bg-term-green-bg-1 text-term-green-default'
        )}
      >
        {t(`${key}.risk.${riskLevel}`)}
      </span>
    </div>
  );
};

const Review = ({
  request,
  busy,
  onBack,
  onDecision,
}: {
  request: RequestView;
  busy: boolean;
  onBack: () => void;
  onDecision: (decision: 'confirm' | 'reject') => void;
}) => {
  const { t } = useTranslation();
  const canDecide =
    request.status === 'awaitingApproval' &&
    request.activeApproval?.approvalComponent === 'TerminalReview';
  const rows = [
    ['origin', request.origin],
    ['operation', request.operation],
    ['signingKind', request.signingKind],
    [
      'action',
      request.action !== request.signingKind ? request.action : undefined,
    ],
    ['account', request.accountRef],
    ['chain', request.chainId],
    ['signer', t(`${key}.${request.signerKind}`)],
    ['revision', request.revision],
    ['policyVersion', request.policyVersion],
  ] as const;

  return (
    <div className="flex flex-col gap-20 text-term-body-14 text-term-text-body">
      <header className="flex flex-wrap items-center justify-between gap-12">
        <div className="flex min-w-0 items-center gap-12">
          <KindIcon kind={request.signingKind} />
          <div className="min-w-0">
            <h2 className="text-term-title-20 font-bold text-term-title-1">
              {request.summary.title}
            </h2>
            <p className="text-term-caption-1 font-normal text-term-text-foot">
              {formatHost(request.origin)} · {t(`${key}.chain`)}{' '}
              {request.chainId} · {t(`${key}.${request.signerKind}`)}{' '}
              {formatShortAddress(request.accountRef)} ·{' '}
              {formatRelativeTime(request.createdAt, t)}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onBack}
          className="cursor-pointer rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 py-6 text-term-body-14 font-medium text-term-text-body hover:text-term-title-1 disabled:opacity-50"
        >
          ‹ {t(`${key}.backToList`)}
        </button>
      </header>

      <div className="grid grid-cols-12 items-start gap-20 sm:grid-cols-1">
        <article
          className={cn(
            card,
            'col-span-4 flex flex-col overflow-hidden wrap-anywhere sm:col-span-1'
          )}
        >
          <div className="flex flex-col gap-16 p-16">
            <div className="flex flex-wrap items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10">
              <span className="truncate font-bold text-term-title-1">
                {request.origin}
              </span>
              <Badges request={request} />
            </div>

            {request.signingKind === 'eth_signTypedData_v4' ? (
              <TypedDataSummary description={request.summary.description} />
            ) : request.signingKind === 'eth_sendTransaction' ? (
              <TxSummary description={request.summary.description} />
            ) : (
              request.summary.description && (
                <div className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
                  <p>{request.summary.description}</p>
                </div>
              )
            )}

            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-16 gap-y-8 text-term-caption-2">
              {rows.map(
                ([label, value]) =>
                  value != null && (
                    <React.Fragment key={label}>
                      <dt className="whitespace-nowrap text-term-text-foot">
                        {t(`${key}.${label}`)}
                      </dt>
                      <dd className="min-w-0 text-right font-medium text-term-title-1 break-all">
                        {value}
                      </dd>
                    </React.Fragment>
                  )
              )}
              <dt className="whitespace-nowrap text-term-text-foot">
                {t(`${key}.allowlistMatch`)}
              </dt>
              <dd className="text-right">
                <span
                  className={cn(
                    'inline-block rounded-term-element px-8 py-2 text-term-caption-1 font-medium',
                    {
                      matched: 'bg-term-green-bg-1 text-term-green-default',
                      unmatched:
                        'bg-term-orange-bg-1 text-term-orange-default',
                      blocked: 'bg-term-red-bg-1 text-term-red-default',
                      not_applicable:
                        'bg-term-card-bg-small text-term-text-body',
                    }[request.allowlistMatch]
                  )}
                >
                  {t(`${key}.allowlist.${request.allowlistMatch}`)}
                </span>
              </dd>
            </dl>

            <section className="border-t border-solid border-term-line pt-12">
              <h3 className="mb-6 text-term-body-14 font-bold text-term-title-1">
                {t(`${key}.policy.${request.policyDecision}`)}
              </h3>
              {request.policyReasons.map((reason) => (
                <p key={reason} className="text-term-caption-1">
                  {t(`${key}.reason.${reason}`)}
                </p>
              ))}
            </section>
          </div>

          <footer className="flex flex-col gap-12 border-t border-solid border-term-line bg-term-card-bg-large p-16">
            <div className="flex items-center justify-between gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-8 text-term-caption-2">
              <span className="font-bold text-term-title-1">
                {t(`${key}.${request.signerKind}`)}
              </span>
              <span
                className="font-mono text-term-caption-1 text-term-text-foot"
                title={request.accountRef}
              >
                {formatShortAddress(request.accountRef)}
              </span>
            </div>

            {canDecide ? (
              <>
                <p className="text-term-caption-1 text-term-text-foot">
                  {t(
                    `${key}.${
                      request.executionMode === 'live'
                        ? 'liveSigning'
                        : request.signingKind === 'eth_sendTransaction'
                        ? 'txBroadcastUnavailable'
                        : 'simulation'
                    }`
                  )}
                </p>
                <div
                  key={request.activeApproval?.approvalId}
                  className="grid grid-cols-2 gap-12"
                >
                  {(['confirm', 'reject'] as const).map((decision) => (
                    <button
                      key={decision}
                      type="button"
                      disabled={busy}
                      onClick={() => onDecision(decision)}
                      className={cn(
                        'cursor-pointer rounded-term-element py-10 font-bold text-term-title-1 disabled:cursor-not-allowed',
                        decision === 'confirm'
                          ? 'bg-term-brand-default hover:bg-term-brand-4 disabled:bg-term-brand-disable disabled:text-term-title-1'
                          : 'bg-term-card-bg-small hover:bg-term-card-bg-medium disabled:opacity-50'
                      )}
                    >
                      {t(`${key}.${decision}`)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div
                role="status"
                className="rounded-term-element bg-term-blue-bg-1 p-12 text-term-caption-2"
              >
                {request.settledAt !== undefined
                  ? t(`${key}.readOnly`)
                  : t(`${key}.waiting`)}
                {request.outcomeReason && (
                  <p className="mt-4">
                    {t(`${key}.reason.${request.outcomeReason}`)}
                  </p>
                )}
              </div>
            )}
          </footer>
        </article>

        <aside
          className={cn(
            card,
            'col-span-8 flex min-h-[520px] flex-col p-16 sm:col-span-1 sm:min-h-[240px]'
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
          <div className="flex flex-1 items-center justify-center p-24 text-center text-term-caption-1 text-term-text-foot">
            {request.aiReview.status === 'ready' && request.aiReview.summary
              ? request.aiReview.summary
              : t(`${key}.aiPlaceholder`)}
          </div>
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
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    // Never let a broadcast trigger or replay a single-use handoff claim.
    if (busy || handoffId !== null) return;
    const refreshList = () => setRefresh((n) => n + 1);
    eventBus.addEventListener('terminalSigningUpdated', refreshList);
    return () =>
      eventBus.removeEventListener('terminalSigningUpdated', refreshList);
  }, [busy, handoffId]);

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
    if (!busy) void read();
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [wallet, navigate, handoffId, busy, refresh]);

  const decide = async (decision: 'confirm' | 'reject') => {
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
    setError(undefined);
    try {
      const accepted = await wallet.decideTerminalSigningRequest(ref, decision);
      if (!accepted) setError('decisionFailed');
    } catch {
      setError('decisionFailed');
    } finally {
      setBusy(false);
      setRefresh((n) => n + 1);
    }
  };

  if (!requests) {
    return (
      <div
        className={cn(card, 'px-16 py-40 text-center text-term-text-body')}
        role="status"
      >
        {t(`${key}.${error ?? 'loading'}`)}
        {error && (
          <button
            type="button"
            className="ml-12 cursor-pointer text-term-blue-default"
            onClick={() => {
              setError(undefined);
              if (handoffId !== null) navigate({ search: '' }, { replace: true });
              else setRefresh((n) => n + 1);
            }}
          >
            {t(`${key}.reload`)}
          </button>
        )}
      </div>
    );
  }

  const selected =
    selectedId !== null
      ? requests.find((r) => r.requestId === selectedId)
      : undefined;

  if (selectedId !== null) {
    return (
      <div className="flex flex-col gap-12">
        {error && (
          <p role="alert" className="text-term-body-14 text-term-red-default">
            {t(`${key}.${error}`)}
          </p>
        )}
        {selected ? (
          <Review
            request={selected}
            busy={busy}
            onBack={() => {
              setSelectedId(null);
              setError(undefined);
              if (search) navigate({ search: '' }, { replace: true });
            }}
            onDecision={decide}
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

  // Newest first, with awaiting requests surfaced at the top when viewing "All".
  const ordered = [...requests].sort((a, b) => {
    if (filter === 'all') {
      const aAwaiting = classifyStatus(a.status) === 'awaiting' ? 0 : 1;
      const bAwaiting = classifyStatus(b.status) === 'awaiting' ? 0 : 1;
      if (aAwaiting !== bAwaiting) return aAwaiting - bAwaiting;
    }
    return b.createdAt - a.createdAt;
  });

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

  return (
    <section
      className={cn(card, 'flex flex-col text-term-body-14 text-term-text-body')}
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
              onClick={() => {
                setSelectedId(request.requestId);
                setError(undefined);
              }}
              className="grid w-full cursor-pointer grid-cols-[minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-12 border-t border-solid border-term-line px-16 py-12 text-left transition-colors hover:bg-term-card-bg-small sm:grid-cols-1"
            >
              <div className="flex min-w-0 items-center gap-12">
                <KindIcon kind={request.signingKind} />
                <div className="min-w-0">
                  <div className="truncate text-term-body-14 font-bold text-term-title-1">
                    {request.summary.title}
                  </div>
                  <div className="truncate text-term-caption-1 font-normal text-term-text-foot">
                    {formatHost(request.origin)}
                  </div>
                </div>
              </div>

              <div className="min-w-0" title={request.accountRef}>
                <div className="truncate text-term-body-14 font-bold text-term-title-1">
                  {t(`${key}.${request.signerKind}`)}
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
                <span aria-hidden="true" className="text-term-text-sec">
                  ›
                </span>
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
