import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import { getTokenSymbol } from '@/ui/utils/token';
import { findChainByServerID } from '@/utils/chain';

export const TxDetailDialog = ({
  tx,
  triggeredInfo,
  onClose,
}: {
  tx: TxHistoryItemRow;
  triggeredInfo?: {
    chains: string[];
    projectIds: string[];
    balance: boolean;
  };
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const chain = findChainByServerID(tx.chain);
  const isFailed = tx.tx?.status === 0;
  const title = tx.cate_item?.name || tx.cate_id || tx.tx?.name || 'Contract';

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
      className="m-auto w-[440px] max-w-[calc(100vw-32px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-title-1 backdrop:bg-term-mask"
    >
      <div className="flex flex-col gap-16 bg-term-card-bg-large p-20">
        <div className="flex items-center justify-between gap-12">
          <div className="flex min-w-0 items-center gap-10">
            {chain?.logo ? (
              <img
                src={chain.logo}
                alt={chain.name}
                className="h-24 w-24 shrink-0 rounded-term-element object-contain"
              />
            ) : null}
            <h3 className="m-0 truncate text-term-subtitle-17 font-bold text-term-title-1">
              {title}
            </h3>
            {isFailed ? (
              <span className="rounded-[5px] bg-term-red-bg-1 px-6 py-[2px] text-term-tag-label font-bold text-term-red-default">
                {t('page.terminal.assets.failed')}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('page.terminal.assets.close')}
            className="grid h-32 w-32 shrink-0 place-items-center rounded-term-element text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        {/* Token changes summary */}
        {tx.receives?.length || tx.sends?.length ? (
          <div className="flex flex-col gap-6 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-12">
            {(tx.receives || []).map((item, idx) => {
              const sym = getTokenSymbol(item.token) || item.token_id;
              const usd =
                Number(item.amount) *
                Number(item.price || item.token?.price || 0);
              return (
                <div
                  key={`r-${item.token_id}-${idx}`}
                  className="flex items-center justify-between gap-8 text-term-body-14 tabular-nums"
                >
                  <span className="font-bold text-term-green-default">
                    +{formatTokenAmount(Math.abs(item.amount))} {sym}
                  </span>
                  {Number.isFinite(usd) && usd > 0 ? (
                    <span className="text-term-caption-1 text-term-text-foot">
                      ≈ {formatUsdValue(usd)}
                    </span>
                  ) : null}
                </div>
              );
            })}
            {(tx.sends || []).map((item, idx) => {
              const sym = getTokenSymbol(item.token) || item.token_id;
              const usd =
                Number(item.amount) *
                Number(item.price || item.token?.price || 0);
              return (
                <div
                  key={`s-${item.token_id}-${idx}`}
                  className="flex items-center justify-between gap-8 text-term-body-14 tabular-nums"
                >
                  <span className="font-medium text-term-text-body">
                    -{formatTokenAmount(Math.abs(item.amount))} {sym}
                  </span>
                  {Number.isFinite(usd) && usd > 0 ? (
                    <span className="text-term-caption-1 text-term-text-foot">
                      ≈ {formatUsdValue(usd)}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Metadata rows */}
        <dl className="m-0 flex flex-col gap-10 text-term-caption-2">
          <div className="flex items-center justify-between gap-12">
            <dt className="text-term-text-foot">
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
            </dd>
          </div>
          <div className="flex items-center justify-between gap-12">
            <dt className="text-term-text-foot">
              {t('page.terminal.assets.txTime')}
            </dt>
            <dd className="m-0 text-term-text-body tabular-nums">
              {new Date(tx.time_at * 1000).toLocaleString()}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-12">
            <dt className="text-term-text-foot">
              {t('page.terminal.assets.txNetwork')}
            </dt>
            <dd className="m-0 text-term-text-body">
              {chain?.name || tx.chain}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-12">
            <dt className="text-term-text-foot">
              {t('page.terminal.assets.txHash')}
            </dt>
            <dd className="m-0 font-mono text-term-text-body">
              {ellipsis(tx.id)}
            </dd>
          </div>
          {tx.project_item?.name || tx.project_id ? (
            <div className="flex items-center justify-between gap-12">
              <dt className="text-term-text-foot">Protocol</dt>
              <dd className="m-0 text-term-text-body">
                {tx.project_item?.name || tx.project_id}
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
    </dialog>
  );
};
