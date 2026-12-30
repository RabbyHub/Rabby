import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCheckCC, RcIconCloseCC } from 'ui/assets/terminal';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { useContactBookStore } from '@/ui/state/contactBook';
import { openInTab } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { getTxScanLink } from '@/utils';
import { findChainByServerID } from '@/utils/chain';
import { AskHint } from '../../../../feedback/AskHint';
import {
  formatAddressWithAlias,
  formatTxDateTime,
  getApproveSummary,
  getTxActionTitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from './historyFormatters';
import { TxActionGlyph } from './TxActionGlyph';

const CopyIcon = () => (
  <svg viewBox="0 0 14 14" fill="none" className="h-12 w-12" aria-hidden="true">
    <rect
      x="4.5"
      y="4.5"
      width="7"
      height="7"
      rx="1.2"
      stroke="currentColor"
      strokeWidth="1.2"
    />
    <path
      d="M9.5 4.5V3.3C9.5 2.7 9 2.2 8.4 2.2H3.3C2.7 2.2 2.2 2.7 2.2 3.3V8.4C2.2 9 2.7 9.5 3.3 9.5H4.5"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
);

const ExternalLinkIcon = () => (
  <svg viewBox="0 0 14 14" fill="none" className="h-12 w-12" aria-hidden="true">
    <path
      d="M8.5 2.2H11.8V5.5M11.8 2.2L6.6 7.4M10.5 8.1V10.5C10.5 11.2 9.9 11.8 9.2 11.8H3.5C2.8 11.8 2.2 11.2 2.2 10.5V4.8C2.2 4.1 2.8 3.5 3.5 3.5H5.9"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TokenBadge = ({
  logoUrl,
  symbol,
}: {
  logoUrl?: string;
  symbol: string;
}) =>
  logoUrl ? (
    <img
      src={logoUrl}
      alt={symbol}
      className="h-20 w-20 shrink-0 rounded-full bg-term-card-bg-small object-cover"
    />
  ) : (
    <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-tag-label font-bold text-term-text-body">
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );

export const TxDetailDialog = ({
  tx,
  hiddenBalance = false,
  triggeredInfo,
  onClose,
}: {
  tx: TxHistoryItemRow;
  hiddenBalance?: boolean;
  triggeredInfo?: {
    chains: string[];
    projectIds: string[];
    balance: boolean;
  };
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const contactBook = useContactBookStore();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const resolveAlias = useCallback(
    (address?: string | null) =>
      address ? contactBook[address.toLowerCase()]?.name || '' : '',
    [contactBook]
  );

  const handleCopy = useCallback(async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (!mountedRef.current) return;
      setCopiedKey(key);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        if (mountedRef.current) {
          setCopiedKey(null);
        }
      }, 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }, []);

  const chain = findChainByServerID(tx.chain);
  const chainName = chain?.name || tx.chain;
  const kind = resolveTxActionKind(tx, chain?.enum);
  const title = getTxActionTitle(tx, kind);
  const approveSummary = getApproveSummary(tx);
  const isFailed = tx.tx?.status === 0;
  const isScam = Boolean(tx.is_scam);
  const explorerUrl = chain?.scanLink
    ? getTxScanLink(chain.scanLink, tx.id)
    : '';

  const initiatorAddr = tx.tx?.from_addr || '';
  const initiatorInfo = formatAddressWithAlias(initiatorAddr, resolveAlias);

  const counterpartyAddr =
    kind === 'receive'
      ? tx.other_addr || tx.tx?.from_addr || ''
      : kind === 'approve' || kind === 'revoke'
      ? approveSummary?.spender || tx.other_addr || ''
      : tx.other_addr || tx.tx?.to_addr || '';
  const counterpartyInfo = formatAddressWithAlias(
    counterpartyAddr,
    resolveAlias
  );

  const isGasKind =
    kind === 'gas_deposit' || kind === 'gas_receive' || kind === 'gas_withdraw';
  const showProtocolRow =
    !isGasKind &&
    kind !== 'receive' &&
    kind !== 'send' &&
    Boolean(tx.project_item?.name || tx.project_id);
  const showAddressRoleRow =
    !isGasKind &&
    (kind === 'receive' ||
      kind === 'send' ||
      kind === 'approve' ||
      kind === 'revoke' ||
      (!showProtocolRow && Boolean(counterpartyAddr)));

  const roleLabel =
    kind === 'receive'
      ? t('page.terminal.assets.txSender')
      : kind === 'approve' || kind === 'revoke'
      ? t('page.terminal.assets.txSpender')
      : t('page.terminal.assets.txRecipient');

  // 对齐原型：Swap 用 "Protocol / service"，DeFi 提现/存款/领取等操作用 "Protocol / route"
  const protocolLabel =
    kind === 'swap'
      ? t('page.terminal.assets.txProtocol')
      : t('page.terminal.assets.txProtocolRoute');

  const ethGasFee = Number(tx.tx?.eth_gas_fee ?? 0);
  const usdGasFee = Number(tx.tx?.usd_gas_fee ?? 0);
  const hasGasFee = Number.isFinite(ethGasFee) && ethGasFee > 0;

  const hasFlows = Boolean(tx.receives?.length || tx.sends?.length);

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('page.terminal.assets.txDetailTitle')}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[460px] max-w-[calc(100vw-32px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-pop p-0 font-term text-term-title-1 shadow-term-pop backdrop:bg-term-mask"
    >
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        {/* Header: action icon + chain badge + title + Security review placeholder + close */}
        <div className="flex shrink-0 items-center justify-between gap-12 p-20 pb-0">
          <div className="flex min-w-0 items-center gap-10">
            <TxActionGlyph
              kind={kind}
              chainLogo={chain?.logo}
              chainName={chainName}
            />
            <div className="flex min-w-0 items-center gap-6">
              <h3 className="m-0 truncate text-term-subtitle-17 font-bold text-term-title-1">
                {title}
              </h3>
              {isFailed ? (
                <span className="shrink-0 rounded-[4px] bg-term-red-bg-1 px-6 py-[2px] text-term-tag-label font-bold text-term-red-default">
                  {t('page.terminal.assets.failed')}
                </span>
              ) : null}
              {isScam ? (
                <span className="shrink-0 rounded-[4px] bg-term-orange-bg-1 px-6 py-[2px] text-term-tag-label font-bold text-term-orange-default">
                  {t('page.terminal.assets.scamTx')}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-8">
            <button
              type="button"
              disabled
              title={t('page.terminal.assets.comingSoon')}
              className="inline-flex h-28 cursor-not-allowed items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small px-10 text-term-caption-1 font-medium text-term-text-foot opacity-70"
            >
              {t('page.terminal.assets.securityReview')}
            </button>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label={t('page.terminal.assets.close')}
              className="grid h-32 w-32 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
            >
              <RcIconCloseCC className="h-18 w-18" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto overscroll-contain p-20 pt-16">
          {/* Token flows or Approval summary */}
          {hiddenBalance && (hasFlows || approveSummary) ? (
            <div className="flex items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
              <span className="text-term-body-14 tracking-[0.08em] text-term-text-foot">
                ••••
              </span>
            </div>
          ) : hasFlows ? (
            <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
              {(tx.receives || []).map((item, idx) => {
                const sym = readHistoryTokenSymbol(item.token, item.token_id);
                const usd =
                  Number(item.amount) *
                  Number(item.price || item.token?.price || 0);
                return (
                  <div
                    key={`r-${item.token_id}-${idx}`}
                    className="flex items-center justify-between gap-10 text-term-body-14 tabular-nums"
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge logoUrl={item.token?.logo_url} symbol={sym} />
                      <span
                        className={cn(
                          'flex min-w-0 items-center gap-4 font-bold',
                          isFailed
                            ? 'text-term-text-foot'
                            : 'text-term-green-default'
                        )}
                      >
                        <span className="shrink-0">
                          + {formatTokenAmount(Math.abs(item.amount))}
                        </span>
                        <span
                          title={sym}
                          className="min-w-0 max-w-[160px] truncate"
                        >
                          {sym}
                        </span>
                      </span>
                    </div>
                    {Number.isFinite(usd) && usd > 0 ? (
                      <span className="shrink-0 text-term-caption-1 text-term-text-foot">
                        ≈ {formatUsdValue(usd)}
                      </span>
                    ) : null}
                  </div>
                );
              })}
              {(tx.sends || []).map((item, idx) => {
                const sym = readHistoryTokenSymbol(item.token, item.token_id);
                const usd =
                  Number(item.amount) *
                  Number(item.price || item.token?.price || 0);
                return (
                  <div
                    key={`s-${item.token_id}-${idx}`}
                    className="flex items-center justify-between gap-10 text-term-body-14 tabular-nums"
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge logoUrl={item.token?.logo_url} symbol={sym} />
                      <span
                        className={cn(
                          'flex min-w-0 items-center gap-4 font-medium',
                          isFailed
                            ? 'text-term-text-foot'
                            : 'text-term-text-body'
                        )}
                      >
                        <span className="shrink-0">
                          - {formatTokenAmount(Math.abs(item.amount))}
                        </span>
                        <span
                          title={sym}
                          className="min-w-0 max-w-[160px] truncate"
                        >
                          {sym}
                        </span>
                      </span>
                    </div>
                    {Number.isFinite(usd) && usd > 0 ? (
                      <span className="shrink-0 text-term-caption-1 text-term-text-foot">
                        ≈ {formatUsdValue(usd)}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : approveSummary ? (
            <div className="flex items-center justify-between gap-10 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12 text-term-body-14 tabular-nums">
              <div className="flex min-w-0 items-center gap-8">
                <TokenBadge
                  logoUrl={approveSummary.logoUrl}
                  symbol={approveSummary.symbol}
                />
                <span
                  className={cn(
                    'flex min-w-0 items-center gap-4 font-bold',
                    isFailed ? 'text-term-text-foot' : 'text-term-text-body'
                  )}
                >
                  <span className="shrink-0">
                    {approveSummary.isRevoke
                      ? 'Revoke'
                      : approveSummary.isUnlimited
                      ? `Approve ${t('page.terminal.assets.unlimited')}`
                      : `Approve ${formatTokenAmount(approveSummary.amount)}`}
                  </span>
                  <span
                    title={approveSummary.symbol}
                    className="min-w-0 max-w-[180px] truncate"
                  >
                    {approveSummary.symbol}
                  </span>
                </span>
              </div>
            </div>
          ) : null}

          {/* Metadata facts */}
          <dl className="m-0 flex flex-col gap-10 text-term-caption-2">
            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txStatus')}
              </dt>
              <dd
                className={cn(
                  'm-0 font-medium',
                  isFailed ? 'text-term-red-default' : 'text-term-green-default'
                )}
              >
                {isFailed
                  ? t('page.terminal.assets.txStatusFailed')
                  : t('page.terminal.assets.txStatusSuccess')}
                {isFailed && <AskHint question="txFailed" />}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txTime')}
              </dt>
              <dd className="m-0 text-term-text-body tabular-nums">
                {formatTxDateTime(tx.time_at)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txNetwork')}
              </dt>
              <dd className="m-0 flex items-center gap-6 text-term-text-body">
                {chain?.logo ? (
                  <img
                    src={chain.logo}
                    alt={chainName}
                    className="h-16 w-16 shrink-0 rounded-full object-contain"
                  />
                ) : null}
                <span>{chainName}</span>
              </dd>
            </div>

            {isGasKind ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txProtocol')}
                </dt>
                <dd className="m-0 text-term-text-body">Gas Account</dd>
              </div>
            ) : null}

            {showProtocolRow ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {protocolLabel}
                </dt>
                <dd className="m-0 flex min-w-0 items-center gap-6 text-term-text-body">
                  {tx.project_item?.logo_url ? (
                    <img
                      src={tx.project_item.logo_url}
                      alt={tx.project_item.name}
                      className="h-16 w-16 shrink-0 rounded-full object-cover"
                    />
                  ) : null}
                  <span className="truncate">
                    {tx.project_item?.name || tx.project_id}
                  </span>
                </dd>
              </div>
            ) : null}

            {showAddressRoleRow && counterpartyAddr ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">{roleLabel}</dt>
                <dd className="m-0 flex min-w-0 items-center gap-6 text-term-text-body">
                  {counterpartyInfo.alias ? (
                    <span className="truncate font-medium text-term-title-1">
                      {counterpartyInfo.alias}
                    </span>
                  ) : null}
                  <span
                    title={counterpartyAddr}
                    className="shrink-0 font-mono text-term-text-foot"
                  >
                    {counterpartyInfo.shortAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy('counterparty', counterpartyAddr)
                    }
                    aria-label={t('page.terminal.assets.copyAddress')}
                    title={
                      copiedKey === 'counterparty'
                        ? t('page.terminal.assets.copied')
                        : t('page.terminal.assets.copyAddress')
                    }
                    className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                  >
                    {copiedKey === 'counterparty' ? (
                      <RcIconCheckCC className="h-12 w-12 text-term-green-default" />
                    ) : (
                      <CopyIcon />
                    )}
                  </button>
                </dd>
              </div>
            ) : null}

            {initiatorAddr ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txInitiatingAddress')}
                </dt>
                <dd className="m-0 flex min-w-0 items-center gap-6 text-term-text-body">
                  {initiatorInfo.alias ? (
                    <span className="truncate font-medium text-term-title-1">
                      {initiatorInfo.alias}
                    </span>
                  ) : null}
                  <span
                    title={initiatorAddr}
                    className="shrink-0 font-mono text-term-text-foot"
                  >
                    {initiatorInfo.shortAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('initiator', initiatorAddr)}
                    aria-label={t('page.terminal.assets.copyAddress')}
                    title={
                      copiedKey === 'initiator'
                        ? t('page.terminal.assets.copied')
                        : t('page.terminal.assets.copyAddress')
                    }
                    className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                  >
                    {copiedKey === 'initiator' ? (
                      <RcIconCheckCC className="h-12 w-12 text-term-green-default" />
                    ) : (
                      <CopyIcon />
                    )}
                  </button>
                </dd>
              </div>
            ) : null}

            {hasGasFee ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txGasFee')}
                </dt>
                <dd className="m-0 text-term-text-foot tabular-nums">
                  {hiddenBalance ? (
                    <span className="tracking-[0.08em]">••••</span>
                  ) : (
                    <>
                      {formatTokenAmount(ethGasFee)}{' '}
                      {chain?.nativeTokenSymbol || ''}
                      {Number.isFinite(usdGasFee) && usdGasFee > 0 ? (
                        <span className="ml-4">
                          ({formatUsdValue(usdGasFee)})
                        </span>
                      ) : null}
                    </>
                  )}
                </dd>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txHash')}
              </dt>
              <dd className="m-0 flex min-w-0 items-center gap-6">
                {explorerUrl ? (
                  <button
                    type="button"
                    onClick={() => openInTab(explorerUrl, false)}
                    title={t('page.terminal.assets.viewOnExplorer')}
                    className="inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-mono text-term-caption-2 text-term-text-foot transition-colors hover:text-term-text-body hover:underline"
                  >
                    <span>{ellipsis(tx.id)}</span>
                    <ExternalLinkIcon />
                  </button>
                ) : (
                  <span title={tx.id} className="font-mono text-term-text-foot">
                    {ellipsis(tx.id)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopy('hash', tx.id)}
                  aria-label={t('page.terminal.assets.copyHash')}
                  title={
                    copiedKey === 'hash'
                      ? t('page.terminal.assets.copied')
                      : t('page.terminal.assets.copyHash')
                  }
                  className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                >
                  {copiedKey === 'hash' ? (
                    <RcIconCheckCC className="h-12 w-12 text-term-text-body" />
                  ) : (
                    <CopyIcon />
                  )}
                </button>
              </dd>
            </div>
          </dl>

          {triggeredInfo ? (
            <div className="rounded-term-element border border-solid border-term-green-disable bg-term-green-bg-1 p-10">
              <div className="mb-6 text-term-caption-1 font-bold text-term-green-default">
                {t('page.terminal.assets.txTriggered')}
              </div>
              <div className="flex flex-wrap gap-6 text-term-tag-label">
                {triggeredInfo.balance ? (
                  <span className="rounded-full bg-term-card-bg-small px-8 py-[2px] text-term-title-1">
                    Balance
                  </span>
                ) : null}
                {triggeredInfo.chains.map((ch) => (
                  <span
                    key={ch}
                    className="rounded-full bg-term-card-bg-small px-8 py-[2px] text-term-title-1"
                  >
                    Token({ch})
                  </span>
                ))}
                {triggeredInfo.projectIds.map((pid) => (
                  <span
                    key={pid}
                    className="rounded-full bg-term-card-bg-small px-8 py-[2px] text-term-title-1"
                  >
                    Protocol({pid})
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
};
