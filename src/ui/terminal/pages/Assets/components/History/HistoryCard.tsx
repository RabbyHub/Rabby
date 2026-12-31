import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { useContactBookStore } from '@/ui/state/contactBook';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { findChainByServerID } from '@/utils/chain';
import {
  getApproveSummary,
  getTxActionTitle,
  getTxSubtitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from './historyFormatters';
import { TxActionGlyph } from './TxActionGlyph';

const PAGE_SIZE = 6;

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
    txTriggersById,
    mode = 'all',
    embedded = false,
    emptyRelatedText,
    onCloseRelated,
    onSelectTx,
  }: {
    className?: string;
    history: TxHistoryItemRow[];
    isLoading: boolean;
    hiddenBalance: boolean;
    selectedChainKey?: string;
    txTriggersById: Record<
      string,
      { chains: string[]; projectIds: string[]; balance: boolean }
    >;
    mode?: 'all' | 'related';
    embedded?: boolean;
    emptyRelatedText?: string;
    onCloseRelated?: () => void;
    onSelectTx: (tx: TxHistoryItemRow) => void;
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

    const dayGroups = useMemo(() => {
      const todayLabel = t('page.terminal.assets.today');
      const yesterdayLabel = t('page.terminal.assets.yesterday');
      const groups: Array<{ label: string; items: TxHistoryItemRow[] }> = [];
      for (const item of pageItems) {
        const label = getDayLabel(item.time_at, todayLabel, yesterdayLabel);
        const lastGroup = groups[groups.length - 1];
        if (lastGroup && lastGroup.label === label) {
          lastGroup.items.push(item);
        } else {
          groups.push({ label, items: [item] });
        }
      }
      return groups;
    }, [pageItems, t]);

    return (
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-col p-16',
          embedded
            ? 'border-0 bg-transparent'
            : 'rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large',
          className
        )}
      >
        <div className="mb-4 flex h-[36px] shrink-0 items-center justify-between gap-8 px-12">
          <h2
            className={cn(
              'm-0 truncate font-bold text-term-title-1',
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
          ) : (
            <div className="flex shrink-0 items-center gap-4 text-term-caption-1 font-normal text-term-text-foot tabular-nums">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="grid h-24 w-24 place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-35"
              >
                ‹
              </button>
              <span>
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="grid h-24 w-24 place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-35"
              >
                ›
              </button>
            </div>
          )}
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
            <div className="grid h-[180px] place-items-center text-term-body-14 text-term-text-foot">
              {isRelated
                ? emptyRelatedText || t('page.terminal.assets.noTokenHistory')
                : t('page.terminal.assets.noHistory')}
            </div>
          ) : (
            <div className="flex flex-col gap-8">
              {dayGroups.map((group) => (
                <div key={group.label} className="flex flex-col gap-2">
                  <h3 className="m-0 px-12 py-4 text-term-caption-1 font-medium text-term-text-foot">
                    {group.label}
                  </h3>
                  <ul className="m-0 flex list-none flex-col gap-4 p-0">
                    {group.items.map((tx) => {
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
                        ? 'text-term-title-1 opacity-50'
                        : 'text-term-green-default';
                      const sendColorClass = isFailed
                        ? 'text-term-title-1 opacity-50'
                        : 'text-term-title-1';

                      return (
                        <li key={tx._id}>
                          <button
                            type="button"
                            onClick={() => onSelectTx(tx)}
                            className={cn(
                              'flex h-[52px] w-full items-center justify-between gap-10 rounded-term-element border border-solid px-12 py-4 text-left transition-colors',
                              triggered
                                ? 'border-term-green-disable bg-term-green-bg-1 hover:bg-term-green-bg-2'
                                : 'border-transparent bg-transparent hover:bg-term-card-bg-large'
                            )}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-12">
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
                                />
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-6">
                                  <span
                                    className={cn(
                                      'truncate text-term-body-14 font-normal text-term-text-body',
                                      isFailed && 'opacity-50'
                                    )}
                                  >
                                    {title}
                                  </span>
                                  {isFailed ? (
                                    <span className="shrink-0 text-term-caption-1 font-medium text-term-red-default">
                                      {t('page.terminal.assets.failed')}
                                    </span>
                                  ) : null}
                                  {isScam ? (
                                    <span className="shrink-0 rounded-[4px] bg-term-orange-bg-1 px-4 py-[1px] text-term-tag-label font-bold text-term-orange-default">
                                      {t('page.terminal.assets.scamTx')}
                                    </span>
                                  ) : null}
                                </div>
                                <div
                                  className={cn(
                                    'truncate text-term-caption-1 font-normal text-term-text-foot',
                                    isFailed && 'opacity-50'
                                  )}
                                >
                                  {subtitle}
                                </div>
                              </div>
                            </div>

                            <div className="min-w-0 max-w-[54%] shrink-0 text-right tabular-nums">
                              {hiddenBalance ? (
                                <span className="text-term-body-14 tracking-[0.08em] text-term-text-foot">
                                  ••••
                                </span>
                              ) : primaryRecv && primarySend ? (
                                <>
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-4 text-term-body-14 font-medium',
                                      recvColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      +{' '}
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
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-4 text-term-caption-1 font-normal text-term-text-foot',
                                      isFailed && 'opacity-50'
                                    )}
                                  >
                                    <span className="shrink-0">
                                      -{' '}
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
                                      'flex items-center justify-end gap-4 text-term-body-14 font-medium',
                                      recvColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      +{' '}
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
                                    <div
                                      className={cn(
                                        'truncate text-term-caption-1 font-normal text-term-text-foot',
                                        isFailed && 'opacity-50'
                                      )}
                                    >
                                      ≈ {formatUsdValue(recvUsd)}
                                    </div>
                                  ) : null}
                                </>
                              ) : primarySend ? (
                                <>
                                  <div
                                    className={cn(
                                      'flex items-center justify-end gap-4 text-term-body-14 font-medium',
                                      sendColorClass
                                    )}
                                  >
                                    <span className="shrink-0">
                                      -{' '}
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
                                    <div
                                      className={cn(
                                        'truncate text-term-caption-1 font-normal text-term-text-foot',
                                        isFailed && 'opacity-50'
                                      )}
                                    >
                                      ≈ {formatUsdValue(sendUsd)}
                                    </div>
                                  ) : null}
                                </>
                              ) : approveSummary ? (
                                <div
                                  className={cn(
                                    'flex items-center justify-end gap-4 text-term-body-14 font-medium',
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
                                <span className="text-term-caption-1 text-term-text-sec">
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
