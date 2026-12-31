import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import { useContactBookStore } from '@/ui/state/contactBook';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { findChainByServerID } from '@/utils/chain';
import { AssetsEmptyState } from '../AssetsEmptyState';
import {
  getBridgeDisplayPresentation,
  getHistoryRowTimestamp,
} from './bridgeHistoryAdapter';
import type { TerminalHistoryRow } from './bridgeHistoryAdapter';
import {
  getApproveSummary,
  getTxActionTitle,
  getTxSubtitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from './historyFormatters';
import { TxActionGlyph } from './TxActionGlyph';

const PAGE_SIZE = 5;

const getDayLabel = (
  timestampSec: number,
  todayLabel: string,
  yesterdayLabel: string
) => {
  const date = new Date(timestampSec * 1000);
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays === 0) return todayLabel;
  if (diffDays === 1) return yesterdayLabel;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

export const HistoryCard = memo(
  ({
    className,
    history,
    isLoading,
    hiddenBalance,
    selectedChainKey,
    selectedChainName,
    hasOtherChainHistory = false,
    txTriggersById,
    mode = 'all',
    embedded = false,
    emptyRelatedText,
    onCloseRelated,
    onClearChain,
    onVisibleRangeChange,
    onSelectTx,
  }: {
    className?: string;
    history: TerminalHistoryRow[];
    isLoading: boolean;
    hiddenBalance: boolean;
    selectedChainKey?: string;
    selectedChainName?: string;
    hasOtherChainHistory?: boolean;
    txTriggersById: Record<
      string,
      { chains: string[]; projectIds: string[]; balance: boolean }
    >;
    mode?: 'all' | 'related';
    embedded?: boolean;
    emptyRelatedText?: string;
    onCloseRelated?: () => void;
    onClearChain?: () => void;
    onVisibleRangeChange?: (startIndex: number, endIndex: number) => void;
    onSelectTx: (row: TerminalHistoryRow) => void;
  }) => {
    const { t } = useTranslation();
    const contactBook = useContactBookStore();
    const [page, setPage] = useState(1);
    const isRelated = mode === 'related';

    const resolveAlias = useCallback(
      (address?: string | null) =>
        address ? contactBook[address.toLowerCase()]?.name || '' : '',
      [contactBook]
    );

    const totalPages = Math.max(1, Math.ceil(history.length / PAGE_SIZE));

    // Reset pagination when chain filter or account list shrinks.
    useEffect(() => {
      setPage(1);
    }, [selectedChainKey, mode]);

    useEffect(() => {
      if (page > totalPages) {
        setPage(totalPages);
      }
    }, [page, totalPages]);

    const pageItems = useMemo(() => {
      if (isRelated) {
        return history;
      }
      const start = (page - 1) * PAGE_SIZE;
      return history.slice(start, start + PAGE_SIZE);
    }, [history, isRelated, page]);

    const handleChangePage = useCallback(
      (nextPage: number) => {
        const clamped = Math.max(1, Math.min(totalPages, nextPage));
        setPage(clamped);
        if (!isRelated && history.length > 0 && onVisibleRangeChange) {
          const start = (clamped - 1) * PAGE_SIZE;
          const end = Math.min(history.length - 1, start + PAGE_SIZE - 1);
          if (start <= end) {
            onVisibleRangeChange(start, end);
          }
        }
      },
      [history.length, isRelated, onVisibleRangeChange, totalPages]
    );

    const dayGroups = useMemo(() => {
      const todayLabel = t('page.terminal.assets.today');
      const yesterdayLabel = t('page.terminal.assets.yesterday');
      const groups: Array<{ label: string; items: TerminalHistoryRow[] }> = [];
      for (const row of pageItems) {
        const label = getDayLabel(
          getHistoryRowTimestamp(row),
          todayLabel,
          yesterdayLabel
        );
        const lastGroup = groups[groups.length - 1];
        if (lastGroup && lastGroup.label === label) {
          lastGroup.items.push(row);
        } else {
          groups.push({ label, items: [row] });
        }
      }
      return groups;
    }, [pageItems, t]);

    return (
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-col',
          embedded
            ? 'border-0 bg-transparent px-14 py-16'
            : 'rounded-[16px] border border-solid border-term-line-card-lg bg-term-card-bg-large px-14 pt-24 pb-12',
          className
        )}
      >
        <div
          className={cn(
            'mb-12 flex shrink-0 items-center justify-between gap-8 px-6',
            isRelated
              ? 'border-b border-solid border-term-line pb-12'
              : 'h-[34px]'
          )}
        >
          <h2
            className={cn(
              'm-0 truncate font-medium text-term-title-1',
              isRelated ? 'text-term-body-14' : 'text-term-body-16'
            )}
          >
            {isRelated
              ? t('page.terminal.assets.relatedHistory')
              : t('page.terminal.assets.history')}
          </h2>
          {isRelated ? (
            <button
              type="button"
              onClick={onCloseRelated}
              aria-label={t('page.terminal.assets.closeDetail')}
              className="grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
            >
              <RcIconCloseCC className="h-14 w-14" />
            </button>
          ) : totalPages > 1 ? (
            <div className="flex shrink-0 items-center gap-4 text-term-caption-1 font-normal text-term-text-foot tabular-nums">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => handleChangePage(page - 1)}
                aria-label="Previous page"
                className="grid h-[26px] w-24 cursor-pointer place-items-center rounded-[6px] border-0 bg-transparent text-[20px] leading-none font-medium text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-35"
              >
                ‹
              </button>
              <span>
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => handleChangePage(page + 1)}
                aria-label="Next page"
                className="grid h-[26px] w-24 cursor-pointer place-items-center rounded-[6px] border-0 bg-transparent text-[20px] leading-none font-medium text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-35"
              >
                ›
              </button>
            </div>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {isLoading && !history.length ? (
            <div className="flex flex-col gap-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-[52px] rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
                />
              ))}
            </div>
          ) : !dayGroups.length ? (
            isRelated ? (
              <p className="m-0 px-6 py-10 text-term-caption-2 font-normal text-term-text-foot">
                {emptyRelatedText || t('page.terminal.assets.noTokenHistory')}
              </p>
            ) : selectedChainName && hasOtherChainHistory ? (
              <AssetsEmptyState
                kind="filtered"
                className="min-h-[145px] px-2"
                title={t('page.terminal.assets.noHistoryOnChain', {
                  chain: selectedChainName,
                })}
                description={t('page.terminal.assets.noHistoryOnChainDesc')}
                actionLabel={
                  onClearChain
                    ? t('page.terminal.assets.viewAllNetworks')
                    : undefined
                }
                onAction={onClearChain}
              />
            ) : (
              <AssetsEmptyState
                kind="transactions"
                className="min-h-[145px] px-2"
                title={t('page.terminal.assets.noHistory')}
                description={t('page.terminal.assets.noHistoryDesc')}
              />
            )
          ) : (
            <div className="flex flex-col gap-12">
              {dayGroups.map((group) => (
                <div key={group.label} className="flex flex-col gap-[1px]">
                  <h3 className="m-0 px-6 text-term-caption-1 font-medium text-term-text-foot">
                    {group.label}
                  </h3>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {group.items.map((row, rowIdx) => {
                      const itemDividerClass = cn(
                        'relative [&:hover+li]:before:opacity-0 [&:focus-within+li]:before:opacity-0',
                        rowIdx > 0 &&
                          "before:pointer-events-none before:absolute before:top-0 before:right-6 before:left-[46px] before:h-px before:bg-term-line before:transition-opacity before:content-[''] hover:before:opacity-0 focus-within:before:opacity-0"
                      );
                      if (row.kind === 'bridge') {
                        const info = getBridgeDisplayPresentation(row);
                        const fromChain = findChainByServerID(info.fromChainId);
                        const toChain = findChainByServerID(info.toChainId);
                        const fromChainName =
                          fromChain?.name || info.fromChainId;
                        const toChainName = toChain?.name || info.toChainId;
                        const subtitle = toChainName || fromChainName;
                        const routeTooltip =
                          fromChainName &&
                          toChainName &&
                          fromChainName !== toChainName
                            ? `${fromChainName} → ${toChainName}`
                            : subtitle;
                        const triggered =
                          (row.anchorTx && txTriggersById[row.anchorTx._id]) ||
                          (row.sourceTx && txTriggersById[row.sourceTx._id]);
                        const recvColorClass = info.isFailed
                          ? 'text-term-title-1'
                          : 'text-term-green-default';
                        const sendColorClass = 'text-term-title-1';

                        return (
                          <li key={row.key} className={itemDividerClass}>
                            <button
                              type="button"
                              onClick={() => onSelectTx(row)}
                              className={cn(
                                'flex min-h-[56px] w-full items-center justify-between gap-10 rounded-term-element border border-solid px-6 py-6 text-left transition-colors',
                                triggered
                                  ? 'border-term-green-disable bg-term-green-bg-1 hover:bg-term-green-bg-2'
                                  : 'border-transparent bg-transparent hover:bg-term-card-bg-large'
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-10">
                                <span
                                  className={cn(
                                    'shrink-0',
                                    info.isFailed && 'opacity-50'
                                  )}
                                >
                                  <TxActionGlyph
                                    kind="bridge"
                                    chainLogo={fromChain?.logo}
                                    chainName={fromChainName}
                                    size="sm"
                                  />
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-6">
                                    <span
                                      className={cn(
                                        'truncate text-term-caption-2 font-normal text-term-text-body',
                                        info.isFailed && 'opacity-50'
                                      )}
                                    >
                                      Bridge
                                    </span>
                                    {info.statusKind === 'failed' ? (
                                      <span className="shrink-0 text-[11px] leading-[15px] font-medium text-term-red-default">
                                        {t('page.terminal.assets.failed')}
                                      </span>
                                    ) : info.statusKind === 'pending' ? (
                                      <span className="shrink-0 text-[11px] leading-[15px] font-medium text-term-orange-default">
                                        {t('page.terminal.assets.pending')}
                                      </span>
                                    ) : info.statusKind === 'refunded' ? (
                                      <span className="shrink-0 text-[11px] leading-[15px] font-medium text-term-orange-default">
                                        {t('page.terminal.assets.refunded')}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div
                                    title={routeTooltip}
                                    className={cn(
                                      'truncate text-[11px] leading-[15px] font-normal text-term-text-foot',
                                      info.isFailed && 'opacity-50'
                                    )}
                                  >
                                    {subtitle}
                                  </div>
                                </div>
                              </div>

                              <div
                                className={cn(
                                  'min-w-0 max-w-[54%] shrink-0 text-right tracking-[-0.01em] tabular-nums',
                                  info.isFailed && 'opacity-50'
                                )}
                              >
                                {hiddenBalance ? (
                                  <span className="text-term-caption-2 tracking-[0.08em] text-term-text-foot">
                                    ••••
                                  </span>
                                ) : info.hasReceived && info.hasSent ? (
                                  <>
                                    <div
                                      className={cn(
                                        'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                        recvColorClass
                                      )}
                                    >
                                      <span className="shrink-0">
                                        +{info.receiveApprox ? '≈' : ''}
                                        {formatTokenAmount(
                                          Math.abs(info.receiveAmount)
                                        )}
                                      </span>
                                      <span
                                        title={info.receiveSymbol}
                                        className="min-w-0 max-w-[72px] truncate"
                                      >
                                        {info.receiveSymbol}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-end gap-[3px] text-[11px] leading-[15px] font-normal text-term-text-foot">
                                      <span className="shrink-0">
                                        -
                                        {formatTokenAmount(
                                          Math.abs(info.payAmount)
                                        )}
                                      </span>
                                      <span
                                        title={info.paySymbol}
                                        className="min-w-0 max-w-[72px] truncate"
                                      >
                                        {info.paySymbol}
                                      </span>
                                    </div>
                                  </>
                                ) : info.hasReceived ? (
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                      recvColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      +{info.receiveApprox ? '≈' : ''}
                                      {formatTokenAmount(
                                        Math.abs(info.receiveAmount)
                                      )}
                                    </span>
                                    <span
                                      title={info.receiveSymbol}
                                      className="min-w-0 max-w-[72px] truncate"
                                    >
                                      {info.receiveSymbol}
                                    </span>
                                  </div>
                                ) : info.hasSent ? (
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                      sendColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      -
                                      {formatTokenAmount(
                                        Math.abs(info.payAmount)
                                      )}
                                    </span>
                                    <span
                                      title={info.paySymbol}
                                      className="min-w-0 max-w-[72px] truncate"
                                    >
                                      {info.paySymbol}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-[11px] leading-[15px] text-term-text-sec">
                                    —
                                  </span>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      }

                      const tx = row.item;
                      const chain = findChainByServerID(tx.chain);
                      const chainName = chain?.name || tx.chain;
                      const kind = resolveTxActionKind(tx, chain?.enum);
                      const title = getTxActionTitle(tx, kind);
                      const subtitle = getTxSubtitle(
                        tx,
                        kind,
                        chainName,
                        resolveAlias
                      );
                      const approveSummary = getApproveSummary(tx);
                      const isFailed = tx.tx?.status === 0;
                      const isScam = Boolean(tx.is_scam);
                      const primaryRecv = tx.receives?.[0];
                      const primarySend = tx.sends?.[0];
                      const triggered = txTriggersById[tx._id];

                      const recvSym = primaryRecv
                        ? readHistoryTokenSymbol(
                            primaryRecv.token,
                            primaryRecv.token_id
                          )
                        : '';
                      const sendSym = primarySend
                        ? readHistoryTokenSymbol(
                            primarySend.token,
                            primarySend.token_id
                          )
                        : '';
                      const recvUsd = primaryRecv
                        ? Number(primaryRecv.amount) *
                          Number(
                            primaryRecv.price || primaryRecv.token?.price || 0
                          )
                        : 0;
                      const sendUsd = primarySend
                        ? Number(primarySend.amount) *
                          Number(
                            primarySend.price || primarySend.token?.price || 0
                          )
                        : 0;

                      const recvColorClass = isFailed
                        ? 'text-term-title-1'
                        : 'text-term-green-default';
                      const sendColorClass = 'text-term-title-1';

                      return (
                        <li key={row.key} className={itemDividerClass}>
                          <button
                            type="button"
                            onClick={() => onSelectTx(row)}
                            className={cn(
                              'flex min-h-[56px] w-full items-center justify-between gap-10 rounded-term-element border border-solid px-6 py-6 text-left transition-colors',
                              triggered
                                ? 'border-term-green-disable bg-term-green-bg-1 hover:bg-term-green-bg-2'
                                : 'border-transparent bg-transparent hover:bg-term-card-bg-large'
                            )}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-10">
                              <span
                                className={cn(
                                  'shrink-0',
                                  isFailed && 'opacity-50'
                                )}
                              >
                                <TxActionGlyph
                                  kind={kind}
                                  chainLogo={chain?.logo}
                                  chainName={chainName}
                                  size="sm"
                                />
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-6">
                                  <span
                                    className={cn(
                                      'truncate text-term-caption-2 font-normal text-term-text-body',
                                      isFailed && 'opacity-50'
                                    )}
                                  >
                                    {title}
                                  </span>
                                  {isFailed ? (
                                    <span className="shrink-0 text-[11px] leading-[15px] font-medium text-term-red-default">
                                      {t('page.terminal.assets.failed')}
                                    </span>
                                  ) : null}
                                  {isScam ? (
                                    <span className="shrink-0 rounded-[4px] bg-term-orange-bg-1 px-4 py-[1px] text-term-tag-label font-medium text-term-orange-default">
                                      {t('page.terminal.assets.scamTx')}
                                    </span>
                                  ) : null}
                                </div>
                                <div
                                  className={cn(
                                    'truncate text-[11px] leading-[15px] font-normal text-term-text-foot',
                                    isFailed && 'opacity-50'
                                  )}
                                >
                                  {subtitle}
                                </div>
                              </div>
                            </div>

                            <div
                              className={cn(
                                'min-w-0 max-w-[54%] shrink-0 text-right tracking-[-0.01em] tabular-nums',
                                isFailed && 'opacity-50'
                              )}
                            >
                              {hiddenBalance ? (
                                <span className="text-term-caption-2 tracking-[0.08em] text-term-text-foot">
                                  ••••
                                </span>
                              ) : primaryRecv && primarySend ? (
                                <>
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                      recvColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      +
                                      {formatTokenAmount(
                                        Math.abs(primaryRecv.amount)
                                      )}
                                    </span>
                                    <span
                                      title={recvSym}
                                      className="min-w-0 max-w-[72px] truncate"
                                    >
                                      {recvSym}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-end gap-[3px] text-[11px] leading-[15px] font-normal text-term-text-foot">
                                    <span className="shrink-0">
                                      -
                                      {formatTokenAmount(
                                        Math.abs(primarySend.amount)
                                      )}
                                    </span>
                                    <span
                                      title={sendSym}
                                      className="min-w-0 max-w-[72px] truncate"
                                    >
                                      {sendSym}
                                    </span>
                                  </div>
                                </>
                              ) : primaryRecv ? (
                                <>
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                      recvColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      +
                                      {formatTokenAmount(
                                        Math.abs(primaryRecv.amount)
                                      )}
                                    </span>
                                    <span
                                      title={recvSym}
                                      className="min-w-0 max-w-[72px] truncate"
                                    >
                                      {recvSym}
                                    </span>
                                  </div>
                                  {Number.isFinite(recvUsd) && recvUsd > 0 ? (
                                    <div className="truncate text-[11px] leading-[15px] font-normal text-term-text-foot">
                                      ≈ {formatUsdValue(recvUsd)}
                                    </div>
                                  ) : null}
                                </>
                              ) : primarySend ? (
                                <>
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                      sendColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      -
                                      {formatTokenAmount(
                                        Math.abs(primarySend.amount)
                                      )}
                                    </span>
                                    <span
                                      title={sendSym}
                                      className="min-w-0 max-w-[72px] truncate"
                                    >
                                      {sendSym}
                                    </span>
                                  </div>
                                  {Number.isFinite(sendUsd) && sendUsd > 0 ? (
                                    <div className="truncate text-[11px] leading-[15px] font-normal text-term-text-foot">
                                      ≈ {formatUsdValue(sendUsd)}
                                    </div>
                                  ) : null}
                                </>
                              ) : approveSummary ? (
                                <div
                                  className={cn(
                                    'flex items-center justify-end gap-[3px] text-term-caption-2 font-medium',
                                    sendColorClass
                                  )}
                                >
                                  {!approveSummary.isRevoke ? (
                                    <span className="shrink-0">
                                      {approveSummary.isUnlimited
                                        ? t('page.terminal.assets.unlimited')
                                        : formatTokenAmount(
                                            approveSummary.amount
                                          )}
                                    </span>
                                  ) : null}
                                  <span
                                    title={approveSummary.symbol}
                                    className="min-w-0 max-w-[72px] truncate"
                                  >
                                    {approveSummary.symbol}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[11px] leading-[15px] text-term-text-sec">
                                  —
                                </span>
                              )}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }
);
