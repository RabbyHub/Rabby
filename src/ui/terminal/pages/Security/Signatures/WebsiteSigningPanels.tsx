import React, { useEffect } from 'react';
import { useRequest } from 'ahooks';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { DEFAULT_TERMINAL_ALLOWLIST } from '@/background/service/terminalSigning/allowlist';
import eventBus from '@/eventBus';
import { useWallet } from '@/ui/utils/WalletContext';
import {
  formatRelativeTime,
  formatShortAddress,
  StatusDot,
} from './RequestDisplay';

const key = 'page.terminal.security.signaturesPage';
const guard = key + '.policy.website';
type WebsiteProps = { origin: string };

export function WebsiteGuardPolicy({ origin }: WebsiteProps) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const { data } = useRequest(async () => {
    try {
      return (await wallet.getTerminalSigningAllowlist())?.websiteRules;
    } catch {
      return undefined;
    }
  });
  const rules = data ?? DEFAULT_TERMINAL_ALLOWLIST.websiteRules;
  const site = Object.prototype.hasOwnProperty.call(rules, origin)
    ? rules[origin]
    : undefined;
  const facts = [
    {
      label: t(`${guard}.title`),
      value: t(`${guard}.${site ? 'configured' : 'default'}`),
    },
    ...(site
      ? [
          {
            label: t(`${guard}.kinds`),
            value: site.allowedKinds
              .map((kind) => t(`${guard}.kind.${kind}`))
              .join(', '),
          },
        ]
      : []),
    { label: t(`${guard}.mode`), value: t(`${guard}.manual`) },
  ];
  return (
    <section className="mt-16 max-w-[680px] rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12 font-term">
      <dl className="m-0 flex flex-col gap-10">
        {facts.map(({ label, value }) => (
          <div
            key={label}
            className="grid grid-cols-[minmax(90px,33%)_minmax(0,1fr)] gap-10 text-term-body-14"
          >
            <dt className="text-term-text-foot">{label}</dt>
            <dd className="m-0 break-words text-term-title-1">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-12 mb-0 border-t border-solid border-term-line pt-10 text-term-caption-2 text-term-text-body">
        {t(`${guard}.note`)}
      </p>
    </section>
  );
}

function matchesOrigin(value: string, origin: string) {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.origin === origin
    );
  } catch {
    return false;
  }
}

export function WebsiteSignatureRequests({ origin }: WebsiteProps) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const navigate = useNavigate();
  const { data, error, refresh } = useRequest(async () =>
    wallet.getTerminalSigningRequests()
  );
  useEffect(() => {
    eventBus.addEventListener('terminalSigningUpdated', refresh);
    return () => {
      eventBus.removeEventListener('terminalSigningUpdated', refresh);
    };
  }, [refresh]);
  const requests = data
    ?.filter((request) => matchesOrigin(request.origin, origin))
    .sort((a, b) => b.createdAt - a.createdAt);
  if (error || !requests?.length)
    return (
      <p className="mt-24 mb-0 font-term text-term-body-14 text-term-text-foot">
        {error
          ? t(`${key}.loadFailed`)
          : requests
          ? t('page.terminal.dapps.signaturesPlaceholder')
          : t(`${key}.loading`)}
      </p>
    );

  return (
    <div className="mt-16 flex flex-col gap-4 font-term">
      {requests.map((request) => (
        <button
          key={request.requestId}
          type="button"
          onClick={() =>
            navigate(
              '/security/signatures?requestId=' +
                encodeURIComponent(request.requestId)
            )
          }
          className="flex h-[52px] w-full cursor-pointer items-center gap-12 rounded-term-element px-12 text-left hover:bg-term-card-bg-large focus-visible:outline-term-brand-default"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-term-body-14 font-medium text-term-title-1">
              {request.actionLabel ?? request.summary.title}
            </span>
            <span
              className="block truncate text-term-caption-1 text-term-text-foot"
              title={request.accountRef}
            >
              {formatShortAddress(request.accountRef)}
            </span>
          </span>
          <StatusDot status={request.status} />
          <time
            className="shrink-0 text-term-caption-1 text-term-text-foot"
            dateTime={new Date(request.createdAt).toISOString()}
          >
            {formatRelativeTime(request.createdAt, t)}
          </time>
        </button>
      ))}
    </div>
  );
}
