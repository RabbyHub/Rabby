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

const HIGHLIGHT_TTL_MS = 3_500;

const ArrowRightIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" className="h-14 w-14" aria-hidden="true">
    <path
      d="M3 8H13M13 8L8.8 3.8M13 8L8.8 12.2"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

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
    onSelectToken,
  }: {
    tokens: AbstractPortfolioToken[];
    totalCoreUsdValue?: number;
    resetExpandKey?: string;
    isLoading: boolean;
    hiddenBalance: boolean;
    recentUpdatedChains: Record<string, number>;
    compact?: boolean;
    selectedTokenKey?: string | null;
    onSelectToken?: (token: AbstractPortfolioToken) => void;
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
      return (
        <div className="grid h-[180px] place-items-center text-term-body-14 text-term-text-foot">
          {t('page.terminal.assets.noTokens')}
        </div>
      );
    }

    const visibleTokens = expandedList || tokens;
    const hiddenCount = hasExpandSwitch
      ? Math.max(0, tokens.length - thresholdIndex)
      : 0;

    return (
      <div className="flex flex-col gap-2">
        {!compact ? (
          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-12 px-12 py-4 text-term-caption-1 font-medium text-term-text-sec">
            <span>{t('page.terminal.assets.tokenColToken')}</span>
            <span>{t('page.terminal.assets.tokenColPriceChange')}</span>
            <span className="pr-[48px] text-right">
              {t('page.terminal.assets.tokenColValue')}
            </span>
          </div>
        ) : null}
        <ul className="m-0 flex list-none flex-col gap-4 p-0">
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
            const usdDisplay = hiddenBalance
              ? '****'
              : typeof token._usdValue === 'number' &&
                Number.isFinite(token._usdValue)
              ? formatUsdValue(token._usdValue)
              : '$0.00';
            const amountOnlyDisplay = hiddenBalance
              ? '****'
              : formatTokenAmount(Math.abs(token.amount || 0));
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
                    'group grid h-[52px] w-full cursor-pointer items-center gap-12 rounded-term-element border border-solid px-12 text-left transition-colors',
                    compact
                      ? 'grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'
                      : 'grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]',
                    isSelected
                      ? 'border-term-brand-disable bg-term-brand-1'
                      : isFreshlyUpdated
                      ? 'border-term-green-disable bg-term-green-bg-1'
                      : 'border-transparent bg-transparent hover:border-term-card-bg-large hover:bg-term-card-bg-large'
                  )}
                >
                  {/* Left: token logo + chain badge + symbol / (name or compact price) */}
                  <div className="flex min-w-0 items-center gap-12">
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
                          className="absolute right-0 bottom-0 h-12 w-12 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                        />
                      ) : null}
                    </div>
                    <div className="flex min-w-0 flex-col gap-2">
                      <div
                        title={token.symbol}
                        className={cn(
                          'max-w-[140px] truncate font-bold text-term-text-body',
                          compact ? 'text-term-body-14' : 'text-term-body-16'
                        )}
                      >
                        {token.symbol}
                      </div>
                      {compact ? (
                        <div className="flex min-w-0 items-center gap-4 truncate text-term-caption-1 font-medium tabular-nums">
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
                      ) : (
                        <div className="truncate text-term-caption-1 font-medium text-term-text-foot">
                          {token.name || chain?.name || token.chain}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Middle: unit price + 24h change (wide overview only) */}
                  {!compact ? (
                    <div className="flex min-w-0 items-center gap-6 tabular-nums">
                      <span className="text-term-body-16 font-medium text-term-text-body">
                        {priceDisplay}
                      </span>
                      {hasPriceChange ? (
                        <span
                          className={cn(
                            'text-term-caption-1 font-medium',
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

                  {/* Right: USD value + token amount (+ detail arrow in wide overview) */}
                  <div className="flex min-w-0 items-center justify-end gap-12 tabular-nums">
                    <div className="flex min-w-0 flex-col gap-2 text-right">
                      <div
                        className={cn(
                          'truncate font-bold text-term-text-body',
                          compact ? 'text-term-body-14' : 'text-term-body-16'
                        )}
                      >
                        {usdDisplay}
                      </div>
                      <div className="flex items-center justify-end gap-4 text-term-caption-1 font-medium text-term-text-foot">
                        <span className="shrink-0">{amountOnlyDisplay}</span>
                        {!hiddenBalance ? (
                          <span
                            title={token.symbol}
                            className="min-w-0 max-w-[72px] truncate"
                          >
                            {token.symbol}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {!compact ? (
                      <span className="grid h-[36px] w-[36px] shrink-0 place-items-center text-term-text-sec transition-colors group-hover:text-term-text-body">
                        <ArrowRightIcon />
                      </span>
                    ) : null}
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
