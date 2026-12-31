import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BalanceChange } from '@rabby-wallet/rabby-api/dist/types';
import i18n from '@/i18n';
import { findChainByID, findChainByServerID } from '@/utils/chain';
import { formatAmount, formatUsdValue } from '@/ui/utils/number';
import { cn } from '@/ui/utils/cn';
import { AskHint } from '../../../../feedback/AskHint';
import { ACTION_LABELS, DETAILS_KEY } from './labels';

export function shortAddress(address?: string | null): string {
  if (!address) return '-';
  if (address.length <= 14) return address;
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

export function formatTokenAmount(
  amount?: string | number | null,
  decimals?: number
): string {
  if (amount === undefined || amount === null || amount === '') return '0';
  const num = Number(amount);
  if (!Number.isFinite(num)) return String(amount);
  if (decimals !== undefined && decimals > 0) {
    return formatAmount(num / Math.pow(10, decimals));
  }
  return formatAmount(num);
}

export function formatExpireTime(expireAt?: number | null): string | undefined {
  if (!expireAt || !Number.isFinite(expireAt)) return undefined;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = expireAt - nowSec;
  if (diff <= 0) return i18n.t(`${DETAILS_KEY}.expired`);
  const mins = Math.max(1, Math.round(diff / 60));
  if (mins < 60) return i18n.t(`${DETAILS_KEY}.minutes`, { count: mins });
  const hours = Math.round(mins / 60);
  if (hours < 48) return i18n.t(`${DETAILS_KEY}.hours`, { count: hours });
  const days = Math.round(hours / 24);
  return i18n.t(`${DETAILS_KEY}.days`, { count: days });
}

export function resolveChainInfo(chainId?: number | string | null) {
  if (typeof chainId === 'number') return findChainByID(chainId);
  if (typeof chainId === 'string') {
    const asNum = Number(chainId);
    if (Number.isFinite(asNum) && asNum > 0) {
      return findChainByID(asNum) || findChainByServerID(chainId);
    }
    return findChainByServerID(chainId);
  }
  return undefined;
}

export const ActionCard: React.FC<{
  title: string;
  rawContent?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ title, rawContent, children, className }) => {
  const { t } = useTranslation();
  const [showRaw, setShowRaw] = useState(false);

  return (
    <section
      className={cn(
        'flex flex-col gap-12 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12',
        className
      )}
    >
      <header className="flex items-center justify-between gap-8 border-b border-solid border-term-line pb-10">
        <h3 className="truncate text-term-body-16 font-bold text-term-title-1">
          {title}
        </h3>
        {rawContent && (
          <button
            type="button"
            aria-expanded={showRaw}
            onClick={() => setShowRaw((v) => !v)}
            className="shrink-0 cursor-pointer text-term-caption-1 font-medium text-term-text-foot hover:text-term-title-1"
          >
            {showRaw
              ? t(`${DETAILS_KEY}.hideRaw`)
              : `${t('page.signTx.viewRaw')} ›`}
          </button>
        )}
      </header>

      <div className="flex flex-col gap-10">{children}</div>

      {showRaw && rawContent && (
        <pre className="max-h-[220px] overflow-auto rounded-term-element bg-term-card-bg-input p-10 font-mono text-term-caption-1 text-term-text-body whitespace-pre-wrap break-all">
          {rawContent}
        </pre>
      )}
    </section>
  );
};

/** A label with a translation in `ACTION_LABELS` is shown translated. */
export const ActionRow: React.FC<{
  label: string;
  value: React.ReactNode;
  className?: string;
}> = ({ label, value, className }) => {
  const { t } = useTranslation();
  const labelKey = ACTION_LABELS[label];
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-12 text-term-body-14',
        className
      )}
    >
      <span className="max-w-[50%] shrink-0 break-words text-term-text-foot">
        {labelKey ? t(labelKey) : label}
      </span>
      <div className="min-w-0 text-right font-medium text-term-title-1">
        {value}
      </div>
    </div>
  );
};

/** Said where the wallet cannot tell what a request does. */
export const UnrecognizedNote = () => {
  const { t } = useTranslation();
  return (
    <p className="m-0 text-term-caption-2 font-normal text-term-orange-default">
      {t(`${DETAILS_KEY}.unrecognized`)}
      <AskHint question="actionUnknown" />
    </p>
  );
};

export const ActionSubCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div
    className={cn(
      'flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10 text-term-caption-2',
      className
    )}
  >
    {children}
  </div>
);

export const ChainRow: React.FC<{ chainId?: number | string | null }> = ({
  chainId,
}) => {
  const chain = resolveChainInfo(chainId);
  if (!chain && chainId == null) return null;
  return (
    <ActionRow
      label="Chain"
      value={
        <span className="inline-flex items-center gap-6">
          {chain?.logo && (
            <img
              src={chain.logo}
              alt={chain.name}
              className="h-16 w-16 shrink-0 rounded-full"
            />
          )}
          <span>{chain?.name ?? `Chain ${chainId}`}</span>
        </span>
      }
    />
  );
};

export const TokenChip: React.FC<{
  logo?: string;
  symbol?: string;
  amountText?: string;
  isUnlimited?: boolean;
  tone?: 'default' | 'positive' | 'negative';
}> = ({ logo, symbol, amountText, isUnlimited, tone = 'default' }) => {
  const { t } = useTranslation();
  const amount = isUnlimited
    ? t('page.terminal.security.signaturesPage.typedData.unlimited')
    : amountText;
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 text-term-body-14 font-bold',
        tone === 'positive'
          ? 'text-term-green-default'
          : tone === 'negative'
          ? 'text-term-red-default'
          : 'text-term-title-1'
      )}
    >
      {logo && (
        <img
          src={logo}
          alt={symbol || ''}
          className="h-16 w-16 shrink-0 rounded-full"
        />
      )}
      <span className="truncate">
        {[amount, symbol].filter(Boolean).join(' ')}
      </span>
    </span>
  );
};

export const AddressChip: React.FC<{
  address?: string | null;
  label?: string;
}> = ({ address, label }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  if (!address) return <span className="text-term-text-foot">-</span>;
  return (
    <button
      type="button"
      title={address}
      onClick={() => {
        void navigator.clipboard?.writeText(address);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
      }}
      className="inline-flex max-w-full cursor-pointer items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 py-4 font-mono text-term-caption-1 font-medium text-term-title-1 hover:border-term-brand-default"
    >
      <span className="truncate">
        {copied ? t('global.copied') : label || shortAddress(address)}
      </span>
    </button>
  );
};

export const ProtocolSubCard: React.FC<{
  protocol?: { name?: string; logo_url?: string } | null;
  interacted?: boolean;
  bornAt?: number | null;
  rank?: number | null;
  isDanger?: boolean;
  extraRows?: Array<{ label: string; value: React.ReactNode }>;
}> = ({ protocol, interacted, bornAt, rank, isDanger, extraRows }) => {
  const { t } = useTranslation();
  const hasContent =
    Boolean(protocol?.name) ||
    interacted !== undefined ||
    bornAt != null ||
    rank != null ||
    (extraRows && extraRows.length > 0);
  if (!hasContent) return null;

  return (
    <ActionSubCard>
      {protocol?.name && (
        <ActionRow
          label="Protocol"
          value={
            <span className="inline-flex items-center gap-6">
              {protocol.logo_url && (
                <img
                  src={protocol.logo_url}
                  alt={protocol.name}
                  className="h-16 w-16 shrink-0 rounded-full"
                />
              )}
              <span>{protocol.name}</span>
            </span>
          }
        />
      )}
      {interacted !== undefined && (
        <ActionRow
          label="Interacted before"
          value={
            <span
              className={cn(
                'font-medium',
                interacted
                  ? 'text-term-title-1'
                  : isDanger
                  ? 'text-term-red-default'
                  : 'text-term-orange-default'
              )}
            >
              {t(`page.signTx.${interacted ? 'yes' : 'no'}`)}
            </span>
          }
        />
      )}
      {rank != null && <ActionRow label="Popularity rank" value={`#${rank}`} />}
      {bornAt != null && bornAt > 0 && (
        <ActionRow
          label="Deployed"
          value={new Date(bornAt * 1000).toISOString().slice(0, 10)}
        />
      )}
      {extraRows?.map((r) => (
        <ActionRow key={r.label} label={r.label} value={r.value} />
      ))}
    </ActionSubCard>
  );
};

export const BalanceChangePanel: React.FC<{
  balanceChange?: BalanceChange | null;
}> = ({ balanceChange }) => {
  const { t } = useTranslation();
  if (!balanceChange) return null;
  const sends = [
    ...(balanceChange.send_token_list || []).map((t) => ({
      id: `send-t-${t.id}`,
      logo: t.logo_url,
      label: `- ${formatAmount(t.amount)} ${t.symbol}`,
      usd:
        t.price != null ? `≈ ${formatUsdValue(t.amount * t.price)}` : undefined,
      negative: true,
    })),
    ...(balanceChange.send_nft_list || []).map((n) => ({
      id: `send-n-${n.id}`,
      logo: n.content,
      label: `- ${n.amount} ${n.name || 'NFT'}`,
      usd: undefined,
      negative: true,
    })),
  ];
  const receives = [
    ...(balanceChange.receive_token_list || []).map((t) => ({
      id: `recv-t-${t.id}`,
      logo: t.logo_url,
      label: `+ ${formatAmount(t.amount)} ${t.symbol}`,
      usd:
        t.price != null ? `≈ ${formatUsdValue(t.amount * t.price)}` : undefined,
      negative: false,
    })),
    ...(balanceChange.receive_nft_list || []).map((n) => ({
      id: `recv-n-${n.id}`,
      logo: n.content,
      label: `+ ${n.amount} ${n.name || 'NFT'}`,
      usd: undefined,
      negative: false,
    })),
  ];

  const rows = [...sends, ...receives];
  if (!balanceChange.success && balanceChange.error?.msg) {
    return (
      <section className="flex flex-col gap-6 rounded-term-element border border-solid border-term-line-card-lg bg-term-red-bg-1 px-12 py-10 text-term-caption-2 text-term-red-default">
        <span className="font-bold">
          {t('page.signTx.balanceChange.failedTitle')}
          <AskHint question="simulationFailed" />
        </span>
        <span>{balanceChange.error.msg}</span>
      </section>
    );
  }
  if (rows.length === 0) return null;

  const pricedTokens = [
    ...(balanceChange.receive_token_list || []),
    ...(balanceChange.send_token_list || []),
  ].filter((t) => t.price != null);
  const netUsd =
    (balanceChange.receive_token_list || []).reduce(
      (sum, t) => sum + (t.price != null ? t.amount * t.price : 0),
      0
    ) -
    (balanceChange.send_token_list || []).reduce(
      (sum, t) => sum + (t.price != null ? t.amount * t.price : 0),
      0
    );
  const netUsdText =
    pricedTokens.length > 0
      ? `${netUsd < 0 ? '- ' : '+ '}${formatUsdValue(Math.abs(netUsd))}`
      : undefined;

  return (
    <section className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
      <div className="flex items-center justify-between gap-8">
        <h3 className="text-term-caption-1 font-medium text-term-text-foot">
          {t('page.signTx.balanceChange.successTitle')}
        </h3>
        {netUsdText && (
          <span className="text-term-caption-1 font-medium text-term-title-1">
            {netUsdText}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-8">
        {rows.map((row) => (
          <div
            key={row.id}
            className="flex items-center justify-between gap-8 text-term-body-14"
          >
            <span className="flex min-w-0 items-center gap-8">
              {row.logo && (
                <img
                  src={row.logo}
                  alt=""
                  className="h-18 w-18 shrink-0 rounded-full"
                />
              )}
              <span
                className={cn(
                  'truncate font-bold',
                  row.negative
                    ? 'text-term-red-default'
                    : 'text-term-green-default'
                )}
              >
                {row.label}
              </span>
            </span>
            {row.usd && (
              <span className="shrink-0 text-term-caption-2 text-term-text-foot">
                {row.usd}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
