import React, { useMemo, useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { CHAINS_ENUM } from '@/constant';
import { findChainByServerID } from '@/utils/chain';
import { formatUsdValue, sinceTime, useWallet } from '@/ui/utils';
import { getTokenSymbol } from '@/ui/utils/token';
import { TokenWithChain } from '@/ui/component';
import { useBridgeStore } from '@/ui/state/bridge';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ReactComponent as RcIconLoginLoading } from '@/ui/assets/perps/IconLoginLoading.svg';
import { ReactComponent as RcIconDeposit } from '@/ui/assets/perps/IconDeposit.svg';
import { ReactComponent as RcIconPending } from '@/ui/assets/perps/IconPending.svg';
import { ReactComponent as RcIconWithdraw } from '@/ui/assets/perps/IconWithdraw.svg';
import { ReactComponent as RcIconTransfer } from '@/ui/assets/perps/IconTransfer.svg';
import { ReactComponent as RcIconNoSrc } from '@/ui/assets/perps/IconNoSrc.svg';
import { ReactComponent as RcIconArrowRight } from '@/ui/assets/dashboard/settings/icon-right-arrow-cc.svg';
import {
  WITHDRAW_CHAINS,
  depositTokenKey,
  isDirectDepositToken,
} from '../../fundingConstants';
import { useTerminalPerpsStore as store } from '../../store';
import type { AccountHistoryItem } from '../../types';
import { terminalPerpsToast as toast } from '../PerpsToast';

export interface WithdrawTokenItem {
  token: TokenItem;
  balance: number;
}

export function DepositPendingBadge({
  pendingCount,
}: {
  pendingCount: number;
}) {
  return (
    <span className="relative inline-flex h-20 w-20 items-center justify-center">
      <RcIconPending
        viewBox="0 0 32 32"
        className="shrink-0 h-20 w-20 animate-spin text-term-orange-default"
      />
      <span className="absolute text-term-tag-label font-bold text-term-orange-default">
        {pendingCount}
      </span>
    </span>
  );
}

export function TokenSelectSheet({
  mode,
  tokenList,
  tokenListLoading,
  selectedToken,
  withdrawItems,
  onSelect,
  onCancel,
}: {
  mode: 'deposit' | 'withdraw';
  tokenList: TokenItem[];
  tokenListLoading: boolean;
  selectedToken: TokenItem | null;
  withdrawItems?: WithdrawTokenItem[];
  onSelect: (token: TokenItem) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const wallet = useWallet();
  const supportedChains = useBridgeStore((s) => s.supportedChains);
  const [search, setSearch] = useState('');
  const [clickLoading, setClickLoading] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const isWithdraw = mode === 'withdraw';

  const withdrawBalanceMap = useMemo(() => {
    const map: Record<string, number> = {};
    (withdrawItems || []).forEach((i) => {
      map[depositTokenKey(i.token)] = i.balance;
    });
    return map;
  }, [withdrawItems]);

  const rows = useMemo(() => {
    const base = isWithdraw
      ? (withdrawItems || []).map((i) => i.token)
      : tokenList;
    const q = search.trim().toLowerCase();
    if (!q || isWithdraw) return base;
    return base.filter((item) =>
      [getTokenSymbol(item), item.symbol, item.name, item.id].some((v) =>
        v?.toLowerCase().includes(q)
      )
    );
  }, [isWithdraw, withdrawItems, tokenList, search]);

  async function handleClickToken(token: TokenItem) {
    if (clickLoading) return;
    if (isWithdraw || isDirectDepositToken(token)) {
      onSelect(token);
      return;
    }
    const key = depositTokenKey(token);
    setClickLoading(true);
    setLoadingKey(key);
    try {
      if (typeof wallet.openapi?.getPerpsBridgeIsSupportToken === 'function') {
        const res = await wallet.openapi.getPerpsBridgeIsSupportToken({
          token_id: token.id,
          chain_id: token.chain,
        });
        if (!res?.success) {
          toast.error(t('page.terminal.perps.unsupportedDepositToken'));
          return;
        }
      }
      onSelect(token);
    } catch (error) {
      toast.error(error);
    } finally {
      setClickLoading(false);
      setLoadingKey(null);
    }
  }

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col justify-end bg-term-mask"
      onClick={onCancel}
    >
      <div
        className={cn(
          'flex flex-col rounded-t-[16px] border-t border-solid border-term-line-card-sm bg-term-bg-1 px-16 pt-16',
          isWithdraw ? 'max-h-[380px] pb-24' : 'h-[460px] pb-16'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative mb-12 flex items-center justify-center">
          <span className="text-term-title-20 font-medium text-term-title-1">
            {isWithdraw
              ? t('page.perps.selectTokenToWithdraw')
              : t('page.perps.selectTokenToDeposit')}
          </span>
          <button
            type="button"
            aria-label={t('global.closeButton')}
            onClick={onCancel}
            className="absolute right-0 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1"
          >
            <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
          </button>
        </div>

        {!isWithdraw && (
          <input
            aria-label="Search tokens"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search symbol or name"
            className="mb-12 h-[36px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 text-term-caption-2 text-term-title-1 outline-none placeholder:text-term-text-foot focus:border-term-brand-default"
          />
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {tokenListLoading && !rows.length ? (
            <div className="flex flex-col gap-8">
              {Array.from({ length: 7 }).map((_, i) => (
                <div
                  key={i}
                  className="flex h-[48px] items-center justify-between rounded-term-element bg-term-card-bg-small px-16 opacity-60"
                >
                  <div className="flex items-center gap-12">
                    <span className="h-24 w-24 rounded-full bg-term-card-bg-large" />
                    <span className="h-14 w-[80px] rounded-[4px] bg-term-card-bg-large" />
                  </div>
                  <span className="h-14 w-[64px] rounded-[4px] bg-term-card-bg-large" />
                </div>
              ))}
            </div>
          ) : rows.length ? (
            <div className="flex flex-col gap-8">
              {rows.map((item) => {
                const key = depositTokenKey(item);
                const direct = isDirectDepositToken(item);
                const chainEnum =
                  findChainByServerID(item.chain)?.enum || CHAINS_ENUM.ETH;
                const disabled =
                  !isWithdraw &&
                  !direct &&
                  !supportedChains.includes(chainEnum);
                const selected =
                  !!selectedToken && depositTokenKey(selectedToken) === key;
                const isRowLoading = clickLoading && loadingKey === key;
                return (
                  <button
                    type="button"
                    key={key}
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => {
                      if (!disabled) void handleClickToken(item);
                    }}
                    className={cn(
                      'flex h-[48px] w-full items-center justify-between rounded-term-element border border-solid bg-term-card-bg-small px-16 text-term-caption-2 font-medium text-term-title-1',
                      selected
                        ? 'border-term-brand-default'
                        : 'border-transparent hover:border-term-brand-default',
                      disabled
                        ? 'cursor-not-allowed opacity-40'
                        : 'cursor-pointer'
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-10">
                      <TokenWithChain
                        token={item}
                        hideConer
                        width="24px"
                        height="24px"
                      />
                      <span className="truncate font-medium text-term-title-1">
                        {getTokenSymbol(item)}
                      </span>
                      {direct && !isWithdraw && (
                        <span className="inline-flex shrink-0 items-center gap-4 rounded-[4px] bg-term-brand-1 px-6 py-2 text-term-tag-label font-medium text-term-brand-default">
                          <svg
                            width="8"
                            height="10"
                            viewBox="0 0 10 12"
                            fill="currentColor"
                          >
                            <path d="M5.833 0 0 6.667h4.167L4.167 12 10 5.333H5.833z" />
                          </svg>
                          {t('page.perps.directDepositFast')}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums text-term-title-1">
                      {!isWithdraw ? (
                        isRowLoading ? (
                          <RcIconLoginLoading
                            viewBox="0 0 16 16"
                            className="shrink-0 h-16 w-16 animate-spin text-term-brand-default"
                          />
                        ) : (
                          formatUsdValue(
                            direct ? item.amount : item.amount * item.price || 0
                          )
                        )
                      ) : (
                        Number((withdrawBalanceMap[key] ?? 0).toFixed(4))
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-24 text-center text-term-caption-2 text-term-text-foot">
              No matching tokens
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ChainSelectSheet({
  selected,
  onSelect,
  onCancel,
}: {
  selected: string;
  onSelect: (serverChain: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="absolute inset-0 z-20 flex flex-col justify-end bg-term-mask"
      onClick={onCancel}
    >
      <div
        className="flex flex-col rounded-t-[16px] border-t border-solid border-term-line-card-sm bg-term-bg-1 px-16 pt-16 pb-24"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative mb-16 flex items-center justify-center">
          <span className="text-term-title-20 font-medium text-term-title-1">
            {t('page.perps.selectChainToWithdraw')}
          </span>
          <button
            type="button"
            aria-label={t('global.closeButton')}
            onClick={onCancel}
            className="absolute right-0 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1"
          >
            <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
          </button>
        </div>
        <div className="flex flex-col gap-6">
          {WITHDRAW_CHAINS.map((c) => {
            const chain = findChainByServerID(c.serverChain);
            const active = selected === c.serverChain;
            return (
              <button
                type="button"
                key={c.serverChain}
                aria-pressed={active}
                onClick={() => onSelect(c.serverChain)}
                className={cn(
                  'flex h-[48px] w-full cursor-pointer items-center gap-12 rounded-term-element border border-solid bg-term-card-bg-small px-16 text-term-caption-2 font-medium text-term-title-1',
                  active
                    ? 'border-term-brand-default'
                    : 'border-transparent hover:border-term-brand-default'
                )}
              >
                {chain?.logo && (
                  <img
                    src={chain.logo}
                    alt={chain.name}
                    className="h-20 w-20"
                  />
                )}
                <span>{chain?.name || c.chainEnum}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function HistoryRow({ data }: { data: AccountHistoryItem }) {
  const { t } = useTranslation();
  const isRealDeposit = data.type === 'deposit' || data.type === 'receive';
  const isTransfer = data.type === 'transfer';
  const isTransferToSpot = isTransfer && data.destinationDex === 'spot';

  const titleText = isTransfer
    ? isTransferToSpot
      ? t('page.perps.transferToSpot')
      : t('page.perps.transferToPerps')
    : isRealDeposit
    ? t('page.perps.deposit')
    : t('page.perps.withdraw');

  return (
    <div className="mb-8 flex w-full items-center justify-between rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10">
      <div className="flex items-center gap-10">
        {data.status === 'pending' ? (
          <RcIconPending
            viewBox="0 0 32 32"
            className="shrink-0 h-32 w-32 animate-spin rounded-full text-term-orange-default"
          />
        ) : isTransfer ? (
          <RcIconTransfer
            viewBox="0 0 46 46"
            className="shrink-0 h-32 w-32 text-term-text-body"
          />
        ) : isRealDeposit ? (
          <RcIconDeposit
            viewBox="0 0 32 32"
            className="shrink-0 h-32 w-32 rounded-full"
          />
        ) : (
          <RcIconWithdraw
            viewBox="0 0 32 32"
            className="shrink-0 h-32 w-32 rounded-full"
          />
        )}
        <div className="flex flex-col">
          <span className="text-term-body-14 font-medium text-term-title-1">
            {titleText}
          </span>
          {data.status === 'pending' ? (
            <span className="text-term-caption-1 font-medium text-term-orange-default">
              {t('page.perps.pending')}
            </span>
          ) : (
            <span className="text-term-caption-1 text-term-text-foot">
              {sinceTime(data.time / 1000)}
            </span>
          )}
        </div>
      </div>
      <span
        className={cn(
          'text-term-body-14 font-medium tabular-nums',
          isTransfer
            ? 'text-term-title-1'
            : isRealDeposit
            ? 'text-term-green-default'
            : 'text-term-red-default'
        )}
      >
        {isTransfer ? '' : isRealDeposit ? '+' : '-'}
        {formatUsdValue(new BigNumber(data.usdValue || 0).toFixed())}
      </span>
    </div>
  );
}

export function HistorySheet({
  onBack,
  onClose,
}: {
  onBack: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const localLoadingHistory = store((s) => s.localLoadingHistory);
  const userAccountHistory = store((s) => s.userAccountHistory);
  const list = useMemo(
    () =>
      [...localLoadingHistory, ...userAccountHistory].sort(
        (a, b) => b.time - a.time
      ),
    [localLoadingHistory, userAccountHistory]
  );

  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-term-bg-1">
      <div className="relative flex items-center justify-between px-20 pt-16 pb-12">
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="-ml-4 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-title-1 hover:text-term-brand-default"
        >
          <RcIconArrowRight
            viewBox="0 0 20 20"
            className="shrink-0 h-20 w-20 rotate-180"
          />
        </button>
        <h3 className="m-0 text-term-title-20 font-medium text-term-title-1">
          {t('page.perps.history')}
        </h3>
        <button
          type="button"
          aria-label={t('global.closeButton')}
          onClick={onClose}
          className="-mr-4 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1"
        >
          <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-20 pb-20">
        {list.length ? (
          list.map((item, idx) => (
            <HistoryRow key={`${item.hash || item.time}-${idx}`} data={item} />
          ))
        ) : (
          <div className="flex h-[120px] flex-col items-center justify-center gap-8 rounded-term-element bg-term-card-bg-large p-20">
            <RcIconNoSrc
              viewBox="0 0 25 24"
              className="shrink-0 h-24 w-24 text-term-text-foot"
            />
            <span className="text-term-caption-2 text-term-text-foot">
              {t('page.gasAccount.history.noHistory')}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
