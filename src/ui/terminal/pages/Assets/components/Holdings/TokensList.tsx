import React, { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import {
  formatPrice,
  formatTokenAmount,
  formatUsdValue,
} from '@/ui/utils/number';
import { useExpandList } from '@/ui/utils/portfolio/expandList';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import { findChainByServerID } from '@/utils/chain';
import { AssetsEmptyState } from '../AssetsEmptyState';

const HIGHLIGHT_TTL_MS = 3_500;

const ChevronDownIcon = ({ rotated }: { rotated?: boolean }) => (
  <svg
    viewBox="0 0 14 14"
    fill="none"
    className={cn(
      'h-12 w-12 shrink-0 transition-transform',
      rotated && 'rotate-180'
    )}
    aria-hidden="true"
  >
    <path
      d="M3.5 5.25L7 8.75L10.5 5.25"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const TokensList = memo(
  ({
    tokens,
    totalCoreUsdValue,
    resetExpandKey,
    isLoading,
    hiddenBalance,
    recentUpdatedChains,
    compact = false,
    selectedTokenKey,
    selectedChainName,
    hasOtherChainTokens = false,
    onSelectToken,
    onClearChain,
  }: {
    tokens: AbstractPortfolioToken[];
    totalCoreUsdValue?: number;
    resetExpandKey?: string;
    isLoading: boolean;
    hiddenBalance: boolean;
    recentUpdatedChains: Record<string, number>;
    compact?: boolean;
    selectedTokenKey?: string | null;
    selectedChainName?: string;
    hasOtherChainTokens?: boolean;
    onSelectToken?: (token: AbstractPortfolioToken) => void;
    onClearChain?: () => void;
  }) => {
    const { t } = useTranslation();
    const [now, setNow] = useState(() => Date.now());
    const {
      result: expandedList,
      isExpanded,
      hasExpandSwitch,
      thresholdIndex,
      toggleExpand,
      turnExpand,
    } = useExpandList(tokens, totalCoreUsdValue);

    useEffect(() => {
      turnExpand(false);
    }, [resetExpandKey, turnExpand]);

    useEffect(() => {
      const timestamps = Object.values(recentUpdatedChains);
      if (!timestamps.length) {
        return;
      }
      const latest = Math.max(...timestamps);
      const remaining = latest + HIGHLIGHT_TTL_MS - Date.now();
      if (remaining <= 0) {
        return;
      }
      setNow(Date.now());
      const timer = setTimeout(() => setNow(Date.now()), remaining + 50);
      return () => clearTimeout(timer);
    }, [recentUpdatedChains]);

    if (isLoading && !tokens.length) {
      return (
        <div className="flex flex-col gap-4 py-4">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-[52px] rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
            />
          ))}
        </div>
      );
    }

    if (!tokens.length) {
      if (selectedChainName && hasOtherChainTokens) {
        return (
          <AssetsEmptyState
            kind="filtered"
            title={t('page.terminal.assets.noTokensOnChain', {
              chain: selectedChainName,
            })}
            description={t('page.terminal.assets.noTokensOnChainDesc')}
            actionLabel={
              onClearChain
                ? t('page.terminal.assets.viewAllNetworks')
                : undefined
            }
            onAction={onClearChain}
          />
        );
      }
      return (
        <AssetsEmptyState
          kind="tokens"
          title={t('page.terminal.assets.noTokens')}
          description={t('page.terminal.assets.noTokensDesc')}
        />
      );
    }

    const visibleTokens = expandedList || tokens;
    const hiddenCount = hasExpandSwitch
      ? Math.max(0, tokens.length - thresholdIndex)
      : 0;

    return (
      <div className="flex flex-col">
        <ul className="m-0 flex list-none flex-col gap-8 p-0">
          {visibleTokens.map((token) => {
            const chain = findChainByServerID(token.chain);
            const priceChange = token.price_24h_change;
            const hasPriceChange =
              typeof priceChange === 'number' && Number.isFinite(priceChange);
            const changePct = hasPriceChange ? priceChange * 100 : 0;
            const priceDisplay =
              typeof token.price === 'number' && Number.isFinite(token.price)
                ? `$${formatPrice(token.price)}`
                : '—';
            const usdDisplay =
              typeof token._usdValue === 'number' &&
              Number.isFinite(token._usdValue)
                ? formatUsdValue(token._usdValue)
                : '$0.00';
            const amountOnlyDisplay = formatTokenAmount(
              Math.abs(token.amount || 0)
            );
            const chainUpdatedAt = recentUpdatedChains[token.chain] || 0;
            const isFreshlyUpdated = now - chainUpdatedAt < HIGHLIGHT_TTL_MS;
            const tokenKey = `${token.chain}:${token._tokenId.toLowerCase()}`;
            const isSelected = Boolean(
              selectedTokenKey && selectedTokenKey === tokenKey
            );

            return (
              <li key={token.id}>
                <button
                  type="button"
                  aria-expanded={isSelected}
                  onClick={() => onSelectToken?.(token)}
                  className={cn(
                    'group grid min-h-[52px] w-full cursor-pointer items-center rounded-term-element border border-solid px-12 py-8 text-left transition-colors',
                    compact
                      ? 'grid-cols-[minmax(0,1fr)_auto] gap-8'
                      : 'grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-12',
                    isSelected
                      ? 'border-transparent bg-term-brand-default/20'
                      : isFreshlyUpdated
                      ? 'border-term-green-disable bg-term-green-bg-1'
                      : 'border-term-line-card-lg bg-term-card-bg-small hover:bg-term-brand-default/10'
                  )}
                >
                  {/* Left: token logo + chain badge + symbol / (name or compact price) */}
                  <div
                    className={cn(
                      'flex min-w-0 items-center',
                      compact ? 'gap-10' : 'gap-12'
                    )}
                  >
                    <div className="relative h-32 w-32 shrink-0">
                      {token.logo_url ? (
                        <img
                          src={token.logo_url}
                          alt={token.symbol}
                          loading="lazy"
                          decoding="async"
                          className="h-32 w-32 rounded-full bg-term-card-bg-small object-cover"
                        />
                      ) : (
                        <span className="grid h-32 w-32 place-items-center rounded-full bg-term-card-bg-small text-term-caption-1 font-bold text-term-text-body">
                          {token.symbol.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      {chain?.logo ? (
                        <img
                          src={chain.logo}
                          alt={chain.name}
                          loading="lazy"
                          decoding="async"
                          className="absolute -right-[2px] -bottom-[1px] h-[15px] w-[15px] rounded-full bg-term-bg-1 object-contain ring-[1.5px] ring-term-bg-1"
                        />
                      ) : null}
                    </div>
                    <div className="flex min-w-0 flex-col gap-2">
                      <div
                        title={token.symbol}
                        className="max-w-[140px] truncate text-term-body-14 font-medium text-term-title-1"
                      >
                        {token.symbol}
                      </div>
                      {compact ? (
                        <div className="flex min-w-0 items-center gap-4 text-term-caption-1 font-normal tabular-nums">
                          <span className="min-w-0 truncate text-term-text-foot">
                            {priceDisplay}
                          </span>
                          {hasPriceChange ? (
                            <span
                              className={cn(
                                'shrink-0',
                                Math.abs(changePct) < 0.005
                                  ? 'text-term-text-foot'
                                  : changePct > 0
                                  ? 'text-term-green-default'
                                  : 'text-term-red-default'
                              )}
                            >
                              {changePct > 0 ? '+' : ''}
                              {changePct.toFixed(2)}%
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <div className="truncate text-term-caption-1 font-normal text-term-text-foot">
                          {token.name || chain?.name || token.chain}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Middle: unit price + 24h change (wide overview only) */}
                  {!compact ? (
                    <div className="flex min-w-0 items-center gap-6 text-term-caption-2 font-normal tabular-nums">
                      <span className="text-term-text-foot">
                        {priceDisplay}
                      </span>
                      {hasPriceChange ? (
                        <span
                          className={cn(
                            Math.abs(changePct) < 0.005
                              ? 'text-term-text-foot'
                              : changePct > 0
                              ? 'text-term-green-default'
                              : 'text-term-red-default'
                          )}
                        >
                          {changePct > 0 ? '+' : ''}
                          {changePct.toFixed(2)}%
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Right: USD value + token amount */}
                  <div className="flex min-w-0 items-center justify-end gap-12 tabular-nums">
                    {hiddenBalance ? (
                      <span className="text-term-body-14 tracking-[0.08em] text-term-text-foot">
                        ••••
                      </span>
                    ) : (
                      <div className="flex min-w-0 flex-col gap-2 text-right">
                        <div
                          className={cn(
                            'truncate font-medium text-term-title-1',
                            compact
                              ? 'text-term-caption-2'
                              : 'text-term-body-14'
                          )}
                        >
                          {usdDisplay}
                        </div>
                        <div className="flex items-center justify-end gap-4 text-term-caption-1 font-normal text-term-text-foot">
                          <span className="shrink-0">{amountOnlyDisplay}</span>
                          <span
                            title={token.symbol}
                            className="min-w-0 max-w-[72px] truncate"
                          >
                            {token.symbol}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        {hasExpandSwitch ? (
          isExpanded ? (
            <div className="pointer-events-none sticky bottom-8 z-10 mt-8 flex justify-center">
              <button
                type="button"
                onClick={toggleExpand}
                className="pointer-events-auto inline-flex max-w-full cursor-pointer items-center gap-6 rounded-full border border-solid border-term-line-card-sm bg-term-bg-pop px-14 py-6 text-term-caption-2 font-medium text-term-text-foot shadow-term-pop transition-colors hover:border-term-brand-4 hover:text-term-title-1"
              >
                <span className="truncate">
                  {t('page.desktopProfile.portfolio.hidden.hideSmall')}
                </span>
                <ChevronDownIcon rotated />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={toggleExpand}
              className="mt-8 flex w-full cursor-pointer items-center justify-center gap-6 border-0 border-t border-solid border-term-line bg-transparent px-12 py-12 text-term-caption-2 font-medium text-term-text-foot transition-colors hover:text-term-text-body"
            >
              {!compact ? (
                <span>
                  {t('page.desktopProfile.portfolio.hidden.hideSmallDesc')}
                </span>
              ) : null}
              <span className="inline-flex shrink-0 items-center gap-4 underline">
                {compact
                  ? `${t(
                      'page.desktopProfile.portfolio.hidden.showAll'
                    )} (${hiddenCount})`
                  : t('page.desktopProfile.portfolio.hidden.showAll')}
              </span>
              <ChevronDownIcon />
            </button>
          )
        ) : null}
      </div>
    );
  }
);
