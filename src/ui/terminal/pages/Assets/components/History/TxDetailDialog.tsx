import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useHref } from 'react-router';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { useContactBookStore } from '@/ui/state/contactBook';
import { openInTab } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { getTxScanLink } from '@/utils';
import { findChainByServerID } from '@/utils/chain';
import { AskHint } from '../../../../feedback/AskHint';
import { TX_REVIEW_PATH } from '../../../../routes';
import { getBridgeDisplayPresentation } from './bridgeHistoryAdapter';
import type { TerminalHistoryRow } from './bridgeHistoryAdapter';
import {
  formatAddressWithAlias,
  formatTxDateTime,
  getApproveSummary,
  getTxActionTitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from './historyFormatters';
import { TxActionGlyph } from './TxActionGlyph';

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
    <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-tag-label font-medium text-term-text-body">
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );

export const TxDetailDialog = ({
  row,
  accountAddress = '',
  hiddenBalance = false,
  triggeredInfo,
  onClose,
}: {
  row: TerminalHistoryRow;
  accountAddress?: string;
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

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const resolveAlias = useCallback(
    (address?: string | null) =>
      address ? contactBook[address.toLowerCase()]?.name || '' : '',
    [contactBook]
  );

  const bridgeInfo =
    row.kind === 'bridge'
      ? getBridgeDisplayPresentation(row, accountAddress)
      : null;

  const reviewTarget =
    row.kind === 'tx'
      ? { chain: row.item.chain, txId: row.item.id, isBridge: false }
      : bridgeInfo?.reviewTarget
      ? { ...bridgeInfo.reviewTarget, isBridge: true }
      : null;

  const reviewHref = useHref({
    pathname: TX_REVIEW_PATH,
    search: reviewTarget
      ? `?chain=${encodeURIComponent(
          reviewTarget.chain
        )}&tx=${encodeURIComponent(reviewTarget.txId)}${
          reviewTarget.isBridge ? '&bridge=1' : ''
        }`
      : '',
  });

  if (row.kind === 'bridge') {
    const info = bridgeInfo!;
    const fromChain = findChainByServerID(info.fromChainId);
    const toChain = findChainByServerID(info.toChainId);
    const fromChainName = fromChain?.name || info.fromChainId;
    const toChainName = toChain?.name || info.toChainId;
    const initiatorInfo = formatAddressWithAlias(
      info.initiatorAddr,
      resolveAlias
    );
    const fromExplorerUrl =
      fromChain?.scanLink && info.fromTxId
        ? getTxScanLink(fromChain.scanLink, info.fromTxId)
        : '';
    const toExplorerUrl =
      toChain?.scanLink && info.toTxId
        ? getTxScanLink(toChain.scanLink, info.toTxId)
        : '';
    const hasBothHashes = Boolean(info.fromTxId && info.toTxId);
    const hasBridgeFlows = info.hasReceived || info.hasSent;
    const gasSymbol = info.gasFee?.symbol || fromChain?.nativeTokenSymbol || '';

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
          {/* Header: bridge icon + source chain badge + title + Security review + close */}
          <div className="flex shrink-0 items-center justify-between gap-12 p-20 pb-0">
            <div className="flex min-w-0 items-center gap-10">
              <TxActionGlyph
                kind="bridge"
                chainLogo={fromChain?.logo}
                chainName={fromChainName}
              />
              <div className="flex min-w-0 items-center gap-6">
                <h3 className="m-0 truncate text-term-body-16 font-medium text-term-title-1">
                  Bridge
                </h3>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-12">
              {reviewTarget ? (
                <button
                  type="button"
                  onClick={() => {
                    window.open(reviewHref, '_blank', 'noopener');
                    dialogRef.current?.close();
                  }}
                  className="inline-flex h-28 cursor-pointer items-center rounded-[6px] border-0 bg-transparent px-6 font-term text-term-caption-2 font-medium text-term-brand-default outline-none transition-colors hover:bg-term-card-bg-small hover:text-term-title-1 focus-visible:bg-term-card-bg-small focus-visible:text-term-title-1"
                >
                  {t('page.terminal.assets.securityReview')}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                aria-label={t('page.terminal.assets.close')}
                className="grid h-28 w-28 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
              >
                <RcIconCloseCC className="h-16 w-16" />
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto overscroll-contain p-20 pt-16">
            {/* Bridge token flows */}
            {hiddenBalance && hasBridgeFlows ? (
              <div className="flex items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
                <span
                  className={cn(
                    'text-term-body-14 tracking-[0.08em] text-term-text-foot',
                    info.isFailed && 'opacity-50'
                  )}
                >
                  ••••
                </span>
              </div>
            ) : hasBridgeFlows ? (
              <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
                {info.hasReceived ? (
                  <div
                    className={cn(
                      'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                      info.isFailed && 'opacity-50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge
                        logoUrl={info.receiveToken?.logo_url}
                        symbol={info.receiveSymbol}
                      />
                      <span
                        className={cn(
                          'flex min-w-0 items-center gap-4 font-medium',
                          info.isFailed
                            ? 'text-term-title-1'
                            : 'text-term-green-default'
                        )}
                      >
                        <span className="shrink-0">
                          + {info.receiveApprox ? '≈' : ''}
                          {formatTokenAmount(Math.abs(info.receiveAmount))}
                        </span>
                        <span
                          title={info.receiveSymbol}
                          className="min-w-0 max-w-[160px] truncate"
                        >
                          {info.receiveSymbol}
                        </span>
                      </span>
                    </div>
                  </div>
                ) : null}
                {info.hasSent ? (
                  <div
                    className={cn(
                      'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                      info.isFailed && 'opacity-50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge
                        logoUrl={info.payToken?.logo_url}
                        symbol={info.paySymbol}
                      />
                      <span className="flex min-w-0 items-center gap-4 font-medium text-term-title-1">
                        <span className="shrink-0">
                          - {formatTokenAmount(Math.abs(info.payAmount))}
                        </span>
                        <span
                          title={info.paySymbol}
                          className="min-w-0 max-w-[160px] truncate"
                        >
                          {info.paySymbol}
                        </span>
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Bridge metadata facts aligned with prototype field labels */}
            <dl className="m-0 flex flex-col gap-10 text-term-caption-2 font-normal">
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txStatus')}
                </dt>
                <dd
                  className={cn(
                    'm-0 flex items-center',
                    info.statusKind === 'failed'
                      ? 'text-term-caption-1 font-medium text-term-red-default'
                      : info.statusKind === 'pending' ||
                        info.statusKind === 'refunded'
                      ? 'text-term-caption-1 font-medium text-term-orange-default'
                      : 'text-term-title-1'
                  )}
                >
                  <span>
                    {info.statusKind === 'failed'
                      ? t('page.terminal.assets.txStatusFailed')
                      : info.statusKind === 'pending'
                      ? t('page.terminal.assets.txStatusPending')
                      : info.statusKind === 'refunded'
                      ? t('page.terminal.assets.txStatusRefunded')
                      : t('page.terminal.assets.txStatusSuccess')}
                  </span>
                  {info.statusKind === 'failed' && (
                    <AskHint question="txFailed" />
                  )}
                </dd>
              </div>

              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txTime')}
                </dt>
                <dd className="m-0 text-term-title-1 tabular-nums">
                  {formatTxDateTime(info.timestampSec)}
                </dd>
              </div>

              {fromChainName ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txSourceNetwork')}
                  </dt>
                  <dd className="m-0 flex items-center gap-6 text-term-title-1">
                    {fromChain?.logo ? (
                      <img
                        src={fromChain.logo}
                        alt={fromChainName}
                        className="h-16 w-16 shrink-0 rounded-full object-contain"
                      />
                    ) : null}
                    <span>{fromChainName}</span>
                  </dd>
                </div>
              ) : null}

              {toChainName ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txDestinationNetwork')}
                  </dt>
                  <dd className="m-0 flex items-center gap-6 text-term-title-1">
                    {toChain?.logo ? (
                      <img
                        src={toChain.logo}
                        alt={toChainName}
                        className="h-16 w-16 shrink-0 rounded-full object-contain"
                      />
                    ) : null}
                    <span>{toChainName}</span>
                  </dd>
                </div>
              ) : null}

              {info.initiatorAddr ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txInitiatingAddress')}
                  </dt>
                  <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
                    {initiatorInfo.alias ? (
                      <span className="truncate text-term-title-1">
                        {initiatorInfo.alias}
                      </span>
                    ) : null}
                    <span
                      title={info.initiatorAddr}
                      className={cn(
                        'shrink-0 font-mono',
                        initiatorInfo.alias
                          ? 'text-term-text-foot'
                          : 'text-term-title-1'
                      )}
                    >
                      {initiatorInfo.shortAddress}
                    </span>
                  </dd>
                </div>
              ) : null}

              {info.gasFee ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {t('page.terminal.assets.txGasFee')}
                  </dt>
                  <dd className="m-0 text-term-text-foot tabular-nums">
                    {hiddenBalance ? (
                      <span className="tracking-[0.08em]">••••</span>
                    ) : (
                      <>
                        {formatTokenAmount(info.gasFee.amount)} {gasSymbol}
                        {Number.isFinite(info.gasFee.usdFee) &&
                        info.gasFee.usdFee > 0 ? (
                          <span className="ml-4">
                            ({formatUsdValue(info.gasFee.usdFee)})
                          </span>
                        ) : null}
                      </>
                    )}
                  </dd>
                </div>
              ) : null}

              {info.fromTxId ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {hasBothHashes
                      ? t('page.terminal.assets.txSourceHash')
                      : t('page.terminal.assets.txHash')}
                  </dt>
                  <dd className="m-0 flex min-w-0 items-center gap-6">
                    {fromExplorerUrl ? (
                      <button
                        type="button"
                        onClick={() => openInTab(fromExplorerUrl, false)}
                        title={t('page.terminal.assets.viewOnExplorer')}
                        className="inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-mono text-term-caption-2 text-term-text-foot transition-colors hover:text-term-text-body hover:underline"
                      >
                        <span>{ellipsis(info.fromTxId)}</span>
                        <ExternalLinkIcon />
                      </button>
                    ) : (
                      <span
                        title={info.fromTxId}
                        className="font-mono text-term-text-foot"
                      >
                        {ellipsis(info.fromTxId)}
                      </span>
                    )}
                  </dd>
                </div>
              ) : null}

              {info.toTxId ? (
                <div className="flex items-center justify-between gap-12">
                  <dt className="shrink-0 text-term-text-foot">
                    {hasBothHashes
                      ? t('page.terminal.assets.txDestinationHash')
                      : t('page.terminal.assets.txHash')}
                  </dt>
                  <dd className="m-0 flex min-w-0 items-center gap-6">
                    {toExplorerUrl ? (
                      <button
                        type="button"
                        onClick={() => openInTab(toExplorerUrl, false)}
                        title={t('page.terminal.assets.viewOnExplorer')}
                        className="inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-mono text-term-caption-2 text-term-text-foot transition-colors hover:text-term-text-body hover:underline"
                      >
                        <span>{ellipsis(info.toTxId)}</span>
                        <ExternalLinkIcon />
                      </button>
                    ) : (
                      <span
                        title={info.toTxId}
                        className="font-mono text-term-text-foot"
                      >
                        {ellipsis(info.toTxId)}
                      </span>
                    )}
                  </dd>
                </div>
              ) : null}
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
  }

  const tx = row.item;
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
              <h3 className="m-0 truncate text-term-body-16 font-medium text-term-title-1">
                {title}
              </h3>
              {isScam ? (
                <span className="shrink-0 rounded-[4px] bg-term-orange-bg-1 px-6 py-[2px] text-term-tag-label font-medium text-term-orange-default">
                  {t('page.terminal.assets.scamTx')}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-12">
            <button
              type="button"
              onClick={() => {
                window.open(reviewHref, '_blank', 'noopener');
                dialogRef.current?.close();
              }}
              className="inline-flex h-28 cursor-pointer items-center rounded-[6px] border-0 bg-transparent px-6 font-term text-term-caption-2 font-medium text-term-brand-default outline-none transition-colors hover:bg-term-card-bg-small hover:text-term-title-1 focus-visible:bg-term-card-bg-small focus-visible:text-term-title-1"
            >
              {t('page.terminal.assets.securityReview')}
            </button>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label={t('page.terminal.assets.close')}
              className="grid h-28 w-28 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
            >
              <RcIconCloseCC className="h-16 w-16" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-16 overflow-y-auto overscroll-contain p-20 pt-16">
          {/* Token flows or Approval summary */}
          {hiddenBalance && (hasFlows || approveSummary) ? (
            <div className="flex items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-12">
              <span
                className={cn(
                  'text-term-body-14 tracking-[0.08em] text-term-text-foot',
                  isFailed && 'opacity-50'
                )}
              >
                ••••
              </span>
            </div>
          ) : hasFlows ? (
            <div className="flex flex-col gap-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
              {(tx.receives || []).map((item, idx) => {
                const sym = readHistoryTokenSymbol(item.token, item.token_id);
                // 历史成交价可能缺失，避免回退现价造成失真，暂不展示美元估值
                // const usd =
                //   Number(item.amount) *
                //   Number(item.price || item.token?.price || 0);
                return (
                  <div
                    key={`r-${item.token_id}-${idx}`}
                    className={cn(
                      'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                      isFailed && 'opacity-50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge logoUrl={item.token?.logo_url} symbol={sym} />
                      <span
                        className={cn(
                          'flex min-w-0 items-center gap-4 font-medium',
                          isFailed
                            ? 'text-term-title-1'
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
                    {/* {Number.isFinite(usd) && usd > 0 ? (
                      <span className="shrink-0 text-term-caption-1 text-term-text-foot">
                        ≈ {formatUsdValue(usd)}
                      </span>
                    ) : null} */}
                  </div>
                );
              })}
              {(tx.sends || []).map((item, idx) => {
                const sym = readHistoryTokenSymbol(item.token, item.token_id);
                // 历史成交价可能缺失，避免回退现价造成失真，暂不展示美元估值
                // const usd =
                //   Number(item.amount) *
                //   Number(item.price || item.token?.price || 0);
                return (
                  <div
                    key={`s-${item.token_id}-${idx}`}
                    className={cn(
                      'flex items-center justify-between gap-10 text-term-body-14 tabular-nums',
                      isFailed && 'opacity-50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-8">
                      <TokenBadge logoUrl={item.token?.logo_url} symbol={sym} />
                      <span className="flex min-w-0 items-center gap-4 font-medium text-term-title-1">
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
                    {/* {Number.isFinite(usd) && usd > 0 ? (
                      <span className="shrink-0 text-term-caption-1 text-term-text-foot">
                        ≈ {formatUsdValue(usd)}
                      </span>
                    ) : null} */}
                  </div>
                );
              })}
            </div>
          ) : approveSummary ? (
            <div className="flex items-center justify-between gap-10 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12 text-term-body-14 tabular-nums">
              <div
                className={cn(
                  'flex min-w-0 items-center gap-8',
                  isFailed && 'opacity-50'
                )}
              >
                <TokenBadge
                  logoUrl={approveSummary.logoUrl}
                  symbol={approveSummary.symbol}
                />
                <span className="flex min-w-0 items-center gap-4 font-medium text-term-title-1">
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
          <dl className="m-0 flex flex-col gap-10 text-term-caption-2 font-normal">
            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txStatus')}
              </dt>
              <dd
                className={cn(
                  'm-0 flex items-center',
                  isFailed
                    ? 'text-term-caption-1 font-medium text-term-red-default'
                    : 'text-term-title-1'
                )}
              >
                <span>
                  {isFailed
                    ? t('page.terminal.assets.txStatusFailed')
                    : t('page.terminal.assets.txStatusSuccess')}
                </span>
                {isFailed && <AskHint question="txFailed" />}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txTime')}
              </dt>
              <dd className="m-0 text-term-title-1 tabular-nums">
                {formatTxDateTime(tx.time_at)}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-12">
              <dt className="shrink-0 text-term-text-foot">
                {t('page.terminal.assets.txNetwork')}
              </dt>
              <dd className="m-0 flex items-center gap-6 text-term-title-1">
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
                <dd className="m-0 text-term-title-1">Gas Account</dd>
              </div>
            ) : null}

            {showProtocolRow ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {protocolLabel}
                </dt>
                <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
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
                <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
                  {counterpartyInfo.alias ? (
                    <span className="truncate text-term-title-1">
                      {counterpartyInfo.alias}
                    </span>
                  ) : null}
                  <span
                    title={counterpartyAddr}
                    className={cn(
                      'shrink-0 font-mono',
                      counterpartyInfo.alias
                        ? 'text-term-text-foot'
                        : 'text-term-title-1'
                    )}
                  >
                    {counterpartyInfo.shortAddress}
                  </span>
                </dd>
              </div>
            ) : null}

            {initiatorAddr ? (
              <div className="flex items-center justify-between gap-12">
                <dt className="shrink-0 text-term-text-foot">
                  {t('page.terminal.assets.txInitiatingAddress')}
                </dt>
                <dd className="m-0 flex min-w-0 items-center gap-6 text-term-title-1">
                  {initiatorInfo.alias ? (
                    <span className="truncate text-term-title-1">
                      {initiatorInfo.alias}
                    </span>
                  ) : null}
                  <span
                    title={initiatorAddr}
                    className={cn(
                      'shrink-0 font-mono',
                      initiatorInfo.alias
                        ? 'text-term-text-foot'
                        : 'text-term-title-1'
                    )}
                  >
                    {initiatorInfo.shortAddress}
                  </span>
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
