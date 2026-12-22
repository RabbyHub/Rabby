import React, { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  RcIconBridgeCC,
  RcIconCloseCC,
  RcIconSwapCC,
} from 'ui/assets/terminal';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { getTokenSymbol } from '@/ui/utils/token';
import { findChainByServerID } from '@/utils/chain';

const PAGE_SIZE = 6;

const ActionGlyph = ({ cateId }: { cateId?: string | null }) => {
  const lower = (cateId || '').toLowerCase();
  if (lower.includes('swap')) {
    return <RcIconSwapCC className="h-16 w-16" />;
  }
  if (lower.includes('bridge')) {
    return <RcIconBridgeCC className="h-16 w-16" />;
  }
  if (lower.includes('receive')) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className="h-16 w-16"
        aria-hidden="true"
      >
        <path
          d="M8 2.5V10.5M8 10.5L5 7.5M8 10.5L11 7.5M3 13H13"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (lower.includes('send')) {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        className="h-16 w-16"
        aria-hidden="true"
      >
        <path
          d="M8 13.5V5.5M8 5.5L5 8.5M8 5.5L11 8.5M3 3H13"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className="h-16 w-16"
      aria-hidden="true"
    >
      <path
        d="M8 2L13 5V11L8 14L3 11V5L8 2Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
};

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

const getActionTitle = (tx: TxHistoryItemRow) => {
  if (tx.cate_item?.name) return tx.cate_item.name;
  if (tx.cate_id) {
    return tx.cate_id.charAt(0).toUpperCase() + tx.cate_id.slice(1);
  }
  if (tx.tx?.name) return tx.tx.name;
  if (tx.receives?.length && !tx.sends?.length) return 'Receive';
  if (tx.sends?.length && !tx.receives?.length) return 'Send';
  return 'Contract';
};

const getActionSubtitle = (tx: TxHistoryItemRow) => {
  if (tx.project_item?.name) return tx.project_item.name;
  if (tx.other_addr) return ellipsis(tx.other_addr);
  const chain = findChainByServerID(tx.chain);
  return chain?.name || tx.chain;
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
    onCloseRelated?: () => void;
    onSelectTx: (tx: TxHistoryItemRow) => void;
  }) => {
    const { t } = useTranslation();
    const [page, setPage] = useState(1);
    const isRelated = mode === 'related';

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
            ? 'border-0 border-l border-solid border-term-line-card-lg bg-transparent'
            : 'rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large',
          className
        )}
      >
        <div className="mb-4 flex h-[36px] shrink-0 items-center justify-between gap-8 px-12">
          <h2 className="m-0 truncate text-term-body-14 font-bold text-term-title-1">
            {isRelated
              ? t('page.terminal.assets.relatedHistory')
              : t('page.terminal.assets.history')}
          </h2>
          {isRelated ? (
            <button
              type="button"
              onClick={onCloseRelated}
              aria-label={t('page.terminal.assets.closeTokenDetail')}
              className="grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
            >
              <RcIconCloseCC className="h-14 w-14" />
            </button>
          ) : (
            <div className="flex shrink-0 items-center gap-4 text-term-body-14 font-normal text-term-text-foot tabular-nums">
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

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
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
                ? t('page.terminal.assets.noTokenHistory')
                : t('page.terminal.assets.noHistory')}
            </div>
          ) : (
            <div className="flex flex-col gap-8">
              {dayGroups.map((group) => (
                <div key={group.label} className="flex flex-col gap-2">
                  <h3 className="m-0 px-12 py-4 text-term-caption-2 font-medium text-term-text-sec">
                    {group.label}
                  </h3>
                  <ul className="m-0 flex list-none flex-col gap-4 p-0">
                    {group.items.map((tx) => {
                      const chain = findChainByServerID(tx.chain);
                      const isFailed = tx.tx?.status === 0;
                      const primaryRecv = tx.receives?.[0];
                      const primarySend = tx.sends?.[0];
                      const triggered = txTriggersById[tx._id];

                      const recvSym = primaryRecv
                        ? getTokenSymbol(primaryRecv.token) ||
                          primaryRecv.token_id
                        : '';
                      const sendSym = primarySend
                        ? getTokenSymbol(primarySend.token) ||
                          primarySend.token_id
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
                            <div className="flex min-w-0 items-center gap-12">
                              <div className="relative grid h-32 w-32 shrink-0 place-items-center rounded-[11px] bg-term-brand-2 text-term-brand-default">
                                <ActionGlyph cateId={tx.cate_id} />
                                {chain?.logo ? (
                                  <img
                                    src={chain.logo}
                                    alt={chain.name}
                                    className="absolute right-0 bottom-0 h-12 w-12 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                                  />
                                ) : null}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-6">
                                  <span className="truncate text-term-body-14 font-bold text-term-text-body">
                                    {getActionTitle(tx)}
                                  </span>
                                  {isFailed ? (
                                    <span className="shrink-0 rounded-[4px] bg-term-red-bg-1 px-4 py-[1px] text-term-tag-label font-bold text-term-red-default">
                                      {t('page.terminal.assets.failed')}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="truncate text-term-caption-1 font-normal text-term-text-foot">
                                  {getActionSubtitle(tx)}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 text-right tabular-nums">
                              {hiddenBalance ? (
                                <span className="text-term-body-14 text-term-text-foot">
                                  ****
                                </span>
                              ) : primaryRecv && primarySend ? (
                                <>
                                  <div className="text-term-body-14 font-bold text-term-green-default">
                                    +{' '}
                                    {formatTokenAmount(
                                      Math.abs(primaryRecv.amount)
                                    )}{' '}
                                    {recvSym}
                                  </div>
                                  <div className="text-term-caption-1 font-medium text-term-text-foot">
                                    -{' '}
                                    {formatTokenAmount(
                                      Math.abs(primarySend.amount)
                                    )}{' '}
                                    {sendSym}
                                  </div>
                                </>
                              ) : primaryRecv ? (
                                <>
                                  <div className="text-term-body-14 font-bold text-term-green-default">
                                    +{' '}
                                    {formatTokenAmount(
                                      Math.abs(primaryRecv.amount)
                                    )}{' '}
                                    {recvSym}
                                  </div>
                                  {Number.isFinite(recvUsd) && recvUsd > 0 ? (
                                    <div className="text-term-caption-1 font-medium text-term-text-foot">
                                      ≈ {formatUsdValue(recvUsd)}
                                    </div>
                                  ) : null}
                                </>
                              ) : primarySend ? (
                                <>
                                  <div className="text-term-body-14 font-bold text-term-text-body">
                                    -{' '}
                                    {formatTokenAmount(
                                      Math.abs(primarySend.amount)
                                    )}{' '}
                                    {sendSym}
                                  </div>
                                  {Number.isFinite(sendUsd) && sendUsd > 0 ? (
                                    <div className="text-term-caption-1 font-medium text-term-text-foot">
                                      ≈ {formatUsdValue(sendUsd)}
                                    </div>
                                  ) : null}
                                </>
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
