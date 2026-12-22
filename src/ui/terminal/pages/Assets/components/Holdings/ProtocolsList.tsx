import React, { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import { findChainByServerID } from '@/utils/chain';

const HIGHLIGHT_TTL_MS = 4_500;

const RefreshIcon = ({ spinning }: { spinning: boolean }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    className={cn('h-14 w-14', spinning && 'animate-spin')}
    aria-hidden="true"
  >
    <path
      d="M13.2 8A5.2 5.2 0 1 1 11.7 4.3M13.2 3.2V5.8H10.6"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const CategoryGlyph = ({ name }: { name: string }) => {
  const lower = (name || '').toLowerCase();
  const label = lower.includes('stak')
    ? 'S'
    : lower.includes('lend') || lower.includes('borrow')
    ? 'L'
    : lower.includes('liquid') || lower.includes('pool')
    ? 'LP'
    : lower.includes('farm') || lower.includes('yield')
    ? 'Y'
    : lower.includes('perp')
    ? 'P'
    : lower.includes('reward')
    ? 'R'
    : 'D';

  return (
    <span className="grid h-28 w-28 shrink-0 place-items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small text-term-tag-label font-bold text-term-text-body">
      {label}
    </span>
  );
};

const summarizePortfolioAssets = (
  portfolio: DisplayedProject['_portfolios'][number]
) => {
  const symbols = Array.from(
    new Set(
      (portfolio._tokenList || []).map((token) => token.symbol).filter(Boolean)
    )
  );
  if (!symbols.length) {
    return portfolio.name || 'Position';
  }
  if (symbols.length <= 3) {
    return symbols.join(' / ');
  }
  return `${symbols[0]} +${symbols.length - 1}`;
};

export const ProtocolsList = memo(
  ({
    protocols,
    isLoading,
    hiddenBalance,
    recentUpdatedProtocolIds,
    onRefreshProtocol,
  }: {
    protocols: DisplayedProject[];
    isLoading: boolean;
    hiddenBalance: boolean;
    recentUpdatedProtocolIds: Record<string, number>;
    onRefreshProtocol: (protocolId: string) => Promise<void>;
  }) => {
    const { t } = useTranslation();
    const [refreshingId, setRefreshingId] = useState<string | null>(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
      const timestamps = Object.values(recentUpdatedProtocolIds);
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
    }, [recentUpdatedProtocolIds]);

    const handleRefresh = async (protocolId: string) => {
      if (refreshingId) {
        return;
      }
      setRefreshingId(protocolId);
      try {
        await onRefreshProtocol(protocolId);
      } finally {
        setRefreshingId(null);
      }
    };

    if (isLoading && !protocols.length) {
      return (
        <div className="flex flex-col gap-8 py-4">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-[88px] rounded-[6px] bg-gradient-to-r from-[rgba(232,235,248,0.05)] to-[rgba(232,235,248,0.01)] motion-safe:animate-pulse"
            />
          ))}
        </div>
      );
    }

    if (!protocols.length) {
      return (
        <div className="grid h-[180px] place-items-center text-term-body-14 text-term-text-foot">
          {t('page.terminal.assets.noProtocols')}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-12">
        {protocols.map((project) => {
          const chain = project.chain
            ? findChainByServerID(project.chain)
            : undefined;
          const updatedAt =
            recentUpdatedProtocolIds[project.id.toLowerCase()] || 0;
          const isFreshlyUpdated = now - updatedAt < HIGHLIGHT_TTL_MS;
          const netWorthDisplay = hiddenBalance
            ? '****'
            : Number.isFinite(project.netWorth)
            ? formatUsdValue(project.netWorth)
            : '$0.00';

          return (
            <div
              key={project.id}
              className={cn(
                'group rounded-term-element border border-solid p-12 transition-colors',
                isFreshlyUpdated
                  ? 'border-term-green-disable bg-term-green-bg-1'
                  : 'border-term-line-card-lg bg-term-card-bg-large'
              )}
            >
              {/* Protocol group header */}
              <div className="flex items-center justify-between gap-10 pb-8">
                <div className="flex min-w-0 items-center gap-10">
                  <div className="relative h-24 w-24 shrink-0">
                    {project.logo ? (
                      <img
                        src={project.logo}
                        alt={project.name}
                        loading="lazy"
                        decoding="async"
                        className="h-24 w-24 rounded-full bg-term-card-bg-small object-cover"
                      />
                    ) : (
                      <span className="grid h-24 w-24 place-items-center rounded-full bg-term-card-bg-small text-term-tag-label font-bold text-term-text-body">
                        {project.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    {chain?.logo ? (
                      <img
                        src={chain.logo}
                        alt={chain.name}
                        loading="lazy"
                        decoding="async"
                        className="absolute -right-[2px] -bottom-[2px] h-12 w-12 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                      />
                    ) : null}
                  </div>
                  <span className="truncate text-term-body-14 font-bold text-term-title-1">
                    {project.name}
                  </span>
                  {isFreshlyUpdated ? (
                    <span className="rounded-full bg-term-green-bg-2 px-6 py-[1px] text-term-tag-label font-medium text-term-green-default">
                      {t('page.terminal.assets.updated')}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    title={t('page.terminal.assets.refreshProtocol')}
                    aria-label={t('page.terminal.assets.refreshProtocol')}
                    onClick={() => void handleRefresh(project.id)}
                    className="grid h-24 w-24 place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot opacity-0 transition-opacity group-hover:opacity-100 hover:bg-term-card-bg-small hover:text-term-title-1 focus-visible:opacity-100"
                  >
                    <RefreshIcon spinning={refreshingId === project.id} />
                  </button>
                </div>
                <strong className="shrink-0 text-term-body-14 font-bold text-term-title-1 tabular-nums">
                  {netWorthDisplay}
                </strong>
              </div>

              {/* Position rows */}
              <ul className="m-0 flex list-none flex-col gap-4 border-t border-solid border-term-line pt-8 pl-0">
                {project._portfolios.map((portfolio, idx) => {
                  const posValue = hiddenBalance
                    ? '****'
                    : Number.isFinite(portfolio.netWorth)
                    ? formatUsdValue(portfolio.netWorth)
                    : '$0.00';
                  return (
                    <li
                      key={`${portfolio.id}-${idx}`}
                      className="flex min-h-[52px] items-center justify-between gap-10 rounded-term-element px-12 py-8 hover:bg-term-card-bg-large"
                    >
                      <div className="flex min-w-0 items-center gap-10">
                        <CategoryGlyph name={portfolio.name || ''} />
                        <div className="min-w-0">
                          <div className="truncate text-term-caption-2 font-medium text-term-title-1">
                            {summarizePortfolioAssets(portfolio)}
                          </div>
                          <div className="truncate text-term-caption-1 text-term-text-foot">
                            {portfolio.name}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 text-term-caption-2 font-medium text-term-text-body tabular-nums">
                        {posValue}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    );
  }
);
