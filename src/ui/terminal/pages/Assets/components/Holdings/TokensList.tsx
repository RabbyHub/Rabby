import React, { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import {
  formatPrice,
  formatTokenAmount,
  formatUsdValue,
} from '@/ui/utils/number';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import { findChainByServerID } from '@/utils/chain';

const HIGHLIGHT_TTL_MS = 3_500;

export const TokensList = memo(
  ({
    tokens,
    isLoading,
    hiddenBalance,
    recentUpdatedChains,
    compact = false,
    selectedTokenKey,
    onSelectToken,
  }: {
    tokens: AbstractPortfolioToken[];
    isLoading: boolean;
    hiddenBalance: boolean;
    recentUpdatedChains: Record<string, number>;
    compact?: boolean;
    selectedTokenKey?: string | null;
    onSelectToken?: (token: AbstractPortfolioToken) => void;
  }) => {
    const { t } = useTranslation();
    const [now, setNow] = useState(() => Date.now());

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

    return (
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {tokens.map((token) => {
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
          const amountDisplay = hiddenBalance
            ? '****'
            : `${formatTokenAmount(Math.abs(token.amount || 0))} ${
                token.symbol
              }`;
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
                  'grid h-[52px] w-full cursor-pointer items-center gap-12 rounded-term-element border border-solid px-12 text-left transition-colors',
                  compact
                    ? 'grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'
                    : 'grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]',
                  isSelected
                    ? 'border-term-brand-disable bg-term-brand-1'
                    : isFreshlyUpdated
                    ? 'border-term-green-disable bg-term-green-bg-1'
                    : 'border-transparent bg-transparent hover:bg-term-card-bg-large'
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
                        className="absolute -right-[2px] -bottom-[2px] h-14 w-14 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                      />
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-term-body-14 font-bold text-term-title-1">
                      {token.symbol}
                    </div>
                    {compact ? (
                      <div className="flex min-w-0 items-center gap-4 truncate text-term-caption-1 tabular-nums">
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
                      <div className="truncate text-term-caption-1 text-term-text-foot">
                        {token.name || chain?.name || token.chain}
                      </div>
                    )}
                  </div>
                </div>

                {/* Middle: unit price + 24h change (wide overview only) */}
                {!compact ? (
                  <div className="flex min-w-0 items-center gap-6 text-term-caption-2 tabular-nums">
                    <span className="text-term-text-body">{priceDisplay}</span>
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
                <div className="min-w-0 text-right tabular-nums">
                  <div className="truncate text-term-body-14 font-bold text-term-title-1">
                    {usdDisplay}
                  </div>
                  <div className="truncate text-term-caption-1 text-term-text-foot">
                    {amountDisplay}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }
);
