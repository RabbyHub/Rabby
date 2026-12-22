import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import type {
  TransactionGroup,
  TransactionHistoryItem,
} from '@/background/service/transactionHistory';
import { resolvePopupTxTitle } from '@/background/service/terminalSigning/txTitle';
import { useContactBookStore } from '@/ui/state/contactBook';
import { openInTab } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { formatTokenAmount } from '@/ui/utils/number';
import { getTxScanLink } from '@/utils';
import { findChainByID } from '@/utils/chain';

const ClockIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" className="h-18 w-18" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.6" />
    <path
      d="M10 6V10.2L12.8 11.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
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

const pickLatestTx = (
  group: TransactionGroup
): TransactionHistoryItem | undefined => {
  if (!group.txs?.length) return undefined;
  return group.txs.reduce((latest, current) =>
    (current.createdAt || 0) >= (latest.createdAt || 0) ? current : latest
  );
};

const formatPendingValue = (
  tx: TransactionHistoryItem,
  group: TransactionGroup,
  nativeSymbol?: string
): string => {
  const actionData = ((tx.action?.actionData ?? group.action?.actionData) ||
    undefined) as Record<string, any> | undefined;

  const tokenCandidate =
    actionData?.send?.token ||
    actionData?.swap?.payToken ||
    actionData?.multiSwap?.payTokenList?.[0] ||
    actionData?.crossToken?.payToken ||
    actionData?.crossSwapToken?.payToken ||
    actionData?.wrapToken?.payToken ||
    actionData?.unWrapToken?.payToken ||
    actionData?.approveToken?.token;

  if (tokenCandidate?.symbol) {
    const amount = Number(tokenCandidate.amount ?? 0);
    if (Number.isFinite(amount) && amount > 0) {
      return `${formatTokenAmount(amount)} ${tokenCandidate.symbol}`;
    }
    return String(tokenCandidate.symbol);
  }

  const explain = tx.explain ?? group.explain;
  const sendToken = explain?.balance_change?.send_token_list?.[0];
  if (sendToken?.symbol && Number(sendToken.amount) > 0) {
    return `${formatTokenAmount(Number(sendToken.amount))} ${sendToken.symbol}`;
  }
  const recvToken = explain?.balance_change?.receive_token_list?.[0];
  if (recvToken?.symbol && Number(recvToken.amount) > 0) {
    return `${formatTokenAmount(Number(recvToken.amount))} ${recvToken.symbol}`;
  }

  const rawValue = tx.rawTx?.value;
  if (rawValue && rawValue !== '0x' && rawValue !== '0x0' && rawValue !== '0') {
    try {
      const wei = BigInt(rawValue);
      if (wei > 0n) {
        const amount = Number(wei) / 1e18;
        if (Number.isFinite(amount) && amount > 0) {
          return `${formatTokenAmount(amount)} ${nativeSymbol || 'ETH'}`;
        }
      }
    } catch {
      // Ignore malformed rawTx.value.
    }
  }

  return '';
};

export const PendingTxsDialog = ({
  address,
  accountName,
  pendingGroups,
  onClose,
}: {
  address: string;
  accountName?: string;
  pendingGroups: TransactionGroup[];
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const contactBook = useContactBookStore();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const alias =
    accountName ||
    contactBook[address.toLowerCase()]?.name ||
    ellipsis(address);
  const count = pendingGroups.length;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t('page.terminal.assets.pendingModalTitle')}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          dialogRef.current?.close();
        }
      }}
      className="m-auto w-[440px] max-w-[calc(100vw-32px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-title-1 backdrop:bg-term-mask"
    >
      <div className="flex flex-col gap-16 bg-term-card-bg-large p-20">
        {/* Header */}
        <div className="flex items-center justify-between gap-12">
          <div className="flex min-w-0 items-center gap-10">
            <span className="grid h-32 w-32 shrink-0 place-items-center rounded-full bg-term-orange-bg-1 text-term-orange-default">
              <ClockIcon />
            </span>
            <h3 className="m-0 truncate text-term-subtitle-17 font-bold text-term-title-1">
              {t('page.terminal.assets.pendingModalTitle')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('page.terminal.assets.close')}
            className="grid h-32 w-32 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        {/* Summary */}
        <p className="m-0 text-term-caption-2 text-term-text-foot">
          {count === 1
            ? t('page.terminal.assets.pendingSummarySingle')
            : t('page.terminal.assets.pendingSummaryPlural', { count })}
        </p>

        {/* Address group */}
        {count > 0 ? (
          <div className="flex flex-col gap-8">
            <div className="flex items-center gap-8">
              <span className="truncate text-term-body-14 font-bold text-term-title-1">
                {alias}
              </span>
              <span
                title={address}
                className="shrink-0 font-mono text-term-caption-1 text-term-text-foot"
              >
                {ellipsis(address)}
              </span>
            </div>

            <div className="flex max-h-[320px] flex-col gap-4 overflow-y-auto overscroll-contain rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-8">
              {pendingGroups.map((group) => {
                const latestTx = pickLatestTx(group);
                const chain = findChainByID(group.chainId);
                const chainName = chain?.name || `Chain #${group.chainId}`;
                const title = latestTx
                  ? resolvePopupTxTitle(latestTx, group)
                  : 'Transaction';
                const valueLabel = latestTx
                  ? formatPendingValue(
                      latestTx,
                      group,
                      chain?.nativeTokenSymbol
                    )
                  : '';
                const explorerUrl =
                  latestTx?.hash && chain?.scanLink
                    ? getTxScanLink(chain.scanLink, latestTx.hash)
                    : '';

                return (
                  <div
                    key={`${group.chainId}-${group.nonce}`}
                    className="flex min-h-[52px] items-center justify-between gap-12 rounded-term-element px-12 py-8 hover:bg-term-card-bg-large"
                  >
                    <div className="flex min-w-0 items-center gap-10">
                      <span className="relative grid h-32 w-32 shrink-0 place-items-center rounded-full bg-term-card-bg-small text-term-orange-default">
                        <ClockIcon />
                        {chain?.logo ? (
                          <img
                            src={chain.logo}
                            alt={chainName}
                            className="absolute right-0 bottom-0 h-12 w-12 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                          />
                        ) : null}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-term-body-14 font-bold text-term-text-body">
                          {title}
                        </div>
                        <div className="truncate text-term-caption-1 text-term-text-foot">
                          {chainName}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      {valueLabel ? (
                        <div className="text-term-body-14 font-bold text-term-title-1">
                          {valueLabel}
                        </div>
                      ) : null}
                      {explorerUrl && latestTx?.hash ? (
                        <button
                          type="button"
                          onClick={() => openInTab(explorerUrl, false)}
                          title={t('page.terminal.assets.viewOnExplorer')}
                          className="mt-2 inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 font-mono text-term-caption-1 text-term-blue-default hover:underline"
                        >
                          <span>{ellipsis(latestTx.hash)}</span>
                          <ExternalLinkIcon />
                        </button>
                      ) : (
                        <div className="text-term-caption-1 text-term-text-sec">
                          #{group.nonce}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid h-[120px] place-items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large text-term-body-14 text-term-text-foot">
            {t('page.terminal.assets.noPendingTxs')}
          </div>
        )}
      </div>
    </dialog>
  );
};
