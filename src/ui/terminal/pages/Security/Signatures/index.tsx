import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import type { TerminalSigningRequestView as RequestView } from '@/background/service/terminalSigning';
import eventBus from '@/eventBus';
import { cn } from '@/ui/utils/cn';
import { useWallet } from '@/ui/utils/WalletContext';
import { TestHarness } from './TestHarness';
import { TxSummary } from './TxSummary';
import { TypedDataSummary } from './TypedDataSummary';

const key = 'page.terminal.security.signaturesPage';
const card =
  'min-w-0 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large';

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
  onDecision,
}: {
  request: RequestView;
  busy: boolean;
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
    <article className={cn(card, 'flex flex-col gap-20 p-16 wrap-anywhere')}>
      <header className="flex flex-wrap items-center justify-between gap-12">
        <h2 className="text-term-title-20 font-bold text-term-title-1">
          {request.summary.title}
        </h2>
        <Badges request={request} />
      </header>
      {request.signingKind === 'eth_signTypedData_v4' ? (
        <TypedDataSummary description={request.summary.description} />
      ) : request.signingKind === 'eth_sendTransaction' ? (
        <TxSummary description={request.summary.description} />
      ) : (
        request.summary.description && <p>{request.summary.description}</p>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-20 gap-y-12">
        {rows.map(
          ([label, value]) =>
            value != null && (
              <React.Fragment key={label}>
                <dt>{t(`${key}.${label}`)}</dt>
                <dd className="text-right font-medium text-term-title-1">
                  {value}
                </dd>
              </React.Fragment>
            )
        )}
        <dt>{t(`${key}.allowlistMatch`)}</dt>
        <dd className="text-right">
          <span
            className={cn(
              'inline-block rounded-term-element px-8 py-4 text-term-caption-1 font-medium',
              {
                matched: 'bg-term-green-bg-1 text-term-green-default',
                unmatched: 'bg-term-orange-bg-1 text-term-orange-default',
                blocked: 'bg-term-red-bg-1 text-term-red-default',
                not_applicable: 'bg-term-card-bg-small text-term-text-body',
              }[request.allowlistMatch]
            )}
          >
            {t(`${key}.allowlist.${request.allowlistMatch}`)}
          </span>
        </dd>
      </dl>
      <section className="border-t border-solid border-term-line pt-20">
        <h3 className="mb-8 text-term-body-16 font-bold text-term-title-1">
          {t(`${key}.policy.${request.policyDecision}`)}
        </h3>
        {request.policyReasons.map((reason) => (
          <p key={reason}>{t(`${key}.reason.${reason}`)}</p>
        ))}
      </section>
      <section className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
        <h3 className="mb-6 font-bold text-term-title-1">{t(`${key}.ai`)}</h3>
        <p>
          {request.aiReview.status === 'ready' && request.aiReview.summary
            ? request.aiReview.summary
            : t(`${key}.aiPlaceholder`)}
        </p>
      </section>
      {canDecide ? (
        <>
          <p>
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
            {(['reject', 'confirm'] as const).map((decision) => (
              <button
                key={decision}
                type="button"
                disabled={busy}
                onClick={() => onDecision(decision)}
                className={cn(
                  'rounded-term-element py-12 font-bold text-term-title-1',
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
          className="rounded-term-element bg-term-blue-bg-1 p-16"
        >
          {request.settledAt !== undefined
            ? t(`${key}.readOnly`)
            : t(`${key}.waiting`)}
          {request.outcomeReason && (
            <p>{t(`${key}.reason.${request.outcomeReason}`)}</p>
          )}
        </div>
      )}
    </article>
  );
};

function firstRequest(list: RequestView[], history: boolean) {
  return history
    ? [...list].reverse().find((r) => r.settledAt !== undefined)
    : list.find((r) => r.settledAt === undefined);
}

const RequestBrowser = ({ search }: { search: string }) => {
  const wallet = useWallet();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const params = new URLSearchParams(search);
  const handoffId = params.get('handoffId');
  const [selectedId, setSelectedId] = useState(params.get('requestId'));
  const [showHistory, setShowHistory] = useState(false);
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
        setSelectedId((id) => {
          if (id !== null) return id;
          return firstRequest(list, showHistory)?.requestId ?? null;
        });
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
  }, [wallet, navigate, handoffId, busy, refresh, showHistory]);

  const selected = requests?.find((r) => r.requestId === selectedId);
  const isHistory = selected ? selected.settledAt !== undefined : showHistory;
  const visible = requests?.filter(
    (r) => (r.settledAt !== undefined) === isHistory
  );
  if (isHistory) visible?.reverse();

  const decide = async (decision: 'confirm' | 'reject') => {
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
            className="ml-12 text-term-blue-default"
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

  return (
    <div className="grid grid-cols-12 items-start gap-20 text-term-body-14 text-term-text-body sm:grid-cols-1">
      {process.env.BUILD_ENV === 'DEV' && (
        <TestHarness
          busy={busy}
          hasPending={requests.some((r) => r.settledAt === undefined)}
          onBusyChange={setBusy}
          onRefresh={(requestId) => {
            setError(undefined);
            if (requestId !== undefined) {
              setSelectedId(requestId);
              setShowHistory(false);
              if (search) {
                navigate(
                  {
                    search: requestId
                      ? `?requestId=${encodeURIComponent(requestId)}`
                      : '',
                  },
                  { replace: true }
                );
              }
            }
            setRefresh((n) => n + 1);
          }}
        />
      )}
      <aside className={cn(card, 'col-span-4 p-16 sm:col-span-1')}>
        <div className="mb-12 flex gap-0 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small p-4">
          {(['pending', 'history'] as const).map((tab) => (
            <button
              type="button"
              key={tab}
              aria-pressed={isHistory === (tab === 'history')}
              disabled={busy}
              className="flex-1 rounded-term-element px-10 py-4 text-term-body-14 font-medium text-term-text-foot aria-pressed:rounded-[5px] aria-pressed:bg-term-tab-active aria-pressed:font-bold aria-pressed:text-term-bg-1"
              onClick={() => {
                const past = tab === 'history';
                setShowHistory(past);
                const first = firstRequest(requests, past);
                setSelectedId(first?.requestId ?? null);
                setError(undefined);
              }}
            >
              {t(`${key}.${tab}`)}
            </button>
          ))}
        </div>
        <div className="flex max-h-[65vh] flex-col gap-8 overflow-y-auto sm:max-h-[32vh]">
          {visible?.map((request) => (
            <button
              type="button"
              key={request.requestId}
              aria-pressed={request.requestId === selectedId}
              disabled={busy}
              className="group flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-sm p-14 text-left wrap-anywhere hover:bg-term-card-bg-small aria-pressed:border-term-brand-default aria-pressed:bg-term-brand-1"
              onClick={() => {
                setSelectedId(request.requestId);
                setError(undefined);
              }}
            >
              <span className="font-medium text-term-title-1 group-aria-pressed:font-bold">
                {request.origin}
              </span>
              <span>
                {request.operation} · {t(`${key}.chain`)} {request.chainId}
              </span>
              <Badges request={request} />
            </button>
          ))}
          {!visible?.length && (
            <p className="py-24 text-center">
              {t(`${key}.${isHistory ? 'noHistory' : 'noPending'}`)}
            </p>
          )}
        </div>
      </aside>
      <div className="col-span-8 min-w-0 sm:col-span-1">
        {error && (
          <p role="alert" className="mb-12 text-term-red-default">
            {t(`${key}.${error}`)}
          </p>
        )}
        {selected ? (
          <Review request={selected} busy={busy} onDecision={decide} />
        ) : (
          <div className={cn(card, 'px-16 py-80 text-center')}>
            {t(
              `${key}.${
                selectedId !== null
                  ? 'missing'
                  : requests.length
                  ? 'empty'
                  : 'noRequests'
              }`
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default function SignaturesPage() {
  const { search } = useLocation();
  return <RequestBrowser key={search} search={search} />;
}
