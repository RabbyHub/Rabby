import React, { memo, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import type { AbstractPortfolio } from '@/ui/utils/portfolio/types';
import { useExpandList } from '@/ui/views/DesktopProfile/components/TokensTabPane/useExpandList';
import { findChainByServerID } from '@/utils/chain';
import { AssetsEmptyState } from '../AssetsEmptyState';
import {
  buildProtocolPositionKey,
  matchGuardModeDapp,
  resolveProtocolPositionKind,
  summarizePortfolioAssets,
} from './protocolFormatters';
import { ProtocolTypeGlyph } from './ProtocolTypeGlyph';

const HIGHLIGHT_TTL_MS = 4_500;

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

export const ProtocolsList = memo(
  ({
    protocols,
    totalProtocolsNetWorth,
    resetExpandKey,
    isLoading,
    hiddenBalance,
    recentUpdatedProtocolIds,
    compact = false,
    selectedProtocolKey,
    selectedChainName,
    hasOtherChainProtocols = false,
    onSelectProtocolPosition,
    onClearChain,
  }: {
    protocols: DisplayedProject[];
    totalProtocolsNetWorth?: number;
    resetExpandKey?: string;
    isLoading: boolean;
    hiddenBalance: boolean;
    recentUpdatedProtocolIds: Record<string, number>;
    compact?: boolean;
    selectedProtocolKey?: string | null;
    selectedChainName?: string;
    hasOtherChainProtocols?: boolean;
    onSelectProtocolPosition?: (
      project: DisplayedProject,
      portfolio: AbstractPortfolio
    ) => void;
    onClearChain?: () => void;
  }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [now, setNow] = useState(() => Date.now());
    const {
      result: expandedList,
      isExpanded,
      hasExpandSwitch,
      smallLength,
      toggleExpand,
      turnExpand,
    } = useExpandList(protocols, totalProtocolsNetWorth);

    useEffect(() => {
      turnExpand(false);
    }, [resetExpandKey, turnExpand]);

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
      if (selectedChainName && hasOtherChainProtocols) {
        return (
          <AssetsEmptyState
            kind="filtered"
            title={t('page.terminal.assets.noProtocolsOnChain', {
              chain: selectedChainName,
            })}
            description={t('page.terminal.assets.noProtocolsOnChainDesc')}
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
          kind="defi"
          title={t('page.terminal.assets.noProtocols')}
          description={t('page.terminal.assets.noProtocolsDesc')}
        />
      );
    }

    const visibleProtocols = expandedList || protocols;

    return (
      <div className="flex flex-col gap-10">
        {visibleProtocols.map((project, projectIdx) => {
          const chain = project.chain
            ? findChainByServerID(project.chain)
            : undefined;
          const updatedAt =
            recentUpdatedProtocolIds[project.id.toLowerCase()] || 0;
          const isFreshlyUpdated = now - updatedAt < HIGHLIGHT_TTL_MS;
          const guardModeDapp = matchGuardModeDapp(project);
          const activePortfolioInProject = selectedProtocolKey
            ? project._portfolios.find(
                (item) =>
                  buildProtocolPositionKey(project.id, item.id) ===
                  selectedProtocolKey
              )
            : undefined;
          const headerTargetPortfolio =
            activePortfolioInProject ?? project._portfolios[0];
          const handleSelectHeader = () => {
            if (headerTargetPortfolio) {
              onSelectProtocolPosition?.(project, headerTargetPortfolio);
            }
          };
          const netWorthDisplay = hiddenBalance
            ? '••••'
            : Number.isFinite(project.netWorth)
            ? formatUsdValue(project.netWorth)
            : '$0.00';

          return (
            <div key={project.id} className="flex flex-col">
              {/* 协议分组头：对齐原型直接平铺在面板底色上，无外层套框 */}
              <div
                className={cn(
                  'flex items-center justify-between gap-8 px-8 pb-8',
                  projectIdx === 0 ? 'pt-0' : 'pt-4'
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-8">
                  <button
                    type="button"
                    disabled={!headerTargetPortfolio}
                    aria-expanded={Boolean(activePortfolioInProject)}
                    onClick={handleSelectHeader}
                    className="group/header flex min-w-0 cursor-pointer items-center gap-8 border-0 bg-transparent p-0 text-left disabled:cursor-default"
                  >
                    <div className="relative h-16 w-16 shrink-0">
                      {project.logo ? (
                        <img
                          src={project.logo}
                          alt={project.name}
                          loading="lazy"
                          decoding="async"
                          className="h-16 w-16 rounded-full bg-term-card-bg-small object-cover"
                        />
                      ) : (
                        <span className="grid h-16 w-16 place-items-center rounded-full bg-term-card-bg-small text-term-tag-label font-bold text-term-text-body">
                          {project.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      {chain?.logo ? (
                        <img
                          src={chain.logo}
                          alt={chain.name}
                          loading="lazy"
                          decoding="async"
                          className="absolute -right-[4px] -bottom-[3px] h-[10px] w-[10px] rounded-full bg-term-bg-1 object-contain ring-[1.5px] ring-term-bg-1"
                        />
                      ) : null}
                    </div>
                    <span className="truncate text-term-caption-2 font-medium tracking-[0.02em] text-term-title-1 transition-colors group-hover/header:text-term-brand-4">
                      {project.name}
                    </span>
                  </button>
                  {guardModeDapp ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate(`/dapps/${guardModeDapp.id}`);
                      }}
                      className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-[11px] leading-[14px] font-medium text-term-brand-default transition-colors hover:text-term-title-1 hover:underline"
                    >
                      {t('page.terminal.assets.guardMode')} →
                    </button>
                  ) : null}
                  {isFreshlyUpdated ? (
                    <span className="shrink-0 rounded-full bg-term-green-bg-2 px-6 py-[1px] text-term-tag-label font-medium text-term-green-default">
                      {t('page.terminal.assets.updated')}
                    </span>
                  ) : null}
                </div>
                {!compact ? (
                  <button
                    type="button"
                    disabled={!headerTargetPortfolio}
                    onClick={handleSelectHeader}
                    className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-term-caption-1 font-medium text-term-text-foot tabular-nums transition-colors hover:text-term-brand-4 disabled:cursor-default"
                  >
                    {netWorthDisplay}
                  </button>
                ) : null}
              </div>

              {/* Position rows：每个仓位独立卡片，与 Token 卡片样式统一 */}
              <ul className="m-0 flex list-none flex-col gap-8 p-0">
                {project._portfolios.map((portfolio, idx) => {
                  const positionKey = buildProtocolPositionKey(
                    project.id,
                    portfolio.id
                  );
                  const isSelected = Boolean(
                    selectedProtocolKey && selectedProtocolKey === positionKey
                  );
                  const kind = resolveProtocolPositionKind(
                    portfolio._originPortfolio
                  );
                  const posValue = hiddenBalance
                    ? '••••'
                    : Number.isFinite(portfolio.netWorth)
                    ? formatUsdValue(portfolio.netWorth)
                    : '$0.00';

                  return (
                    <li key={`${portfolio.id}-${idx}`}>
                      <button
                        type="button"
                        aria-expanded={isSelected}
                        onClick={() =>
                          onSelectProtocolPosition?.(project, portfolio)
                        }
                        className={cn(
                          'group flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-10 rounded-term-element border border-solid px-12 py-8 text-left transition-colors',
                          isSelected
                            ? 'border-transparent bg-term-brand-default/20'
                            : isFreshlyUpdated
                            ? 'border-term-green-disable bg-term-green-bg-1'
                            : 'border-term-line-card-lg bg-term-card-bg-small hover:bg-term-brand-default/10'
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-10">
                          <ProtocolTypeGlyph
                            kind={kind}
                            size={compact ? 'sm' : 'md'}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-term-body-14 font-medium text-term-title-1">
                              {summarizePortfolioAssets(portfolio)}
                            </div>
                            <div className="truncate text-[11px] leading-[14px] font-normal text-term-text-foot">
                              {portfolio.name}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-10 tabular-nums">
                          <span
                            className={cn(
                              'font-medium text-term-title-1',
                              compact
                                ? 'text-term-caption-2'
                                : 'text-term-body-14'
                            )}
                          >
                            {posValue}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        {hasExpandSwitch ? (
          isExpanded ? (
            <div className="pointer-events-none sticky bottom-8 z-10 flex justify-center">
              <button
                type="button"
                onClick={toggleExpand}
                className="pointer-events-auto inline-flex max-w-full cursor-pointer items-center gap-6 rounded-full border border-solid border-term-line-card-sm bg-term-bg-pop px-14 py-6 text-term-caption-2 font-medium text-term-text-foot shadow-term-pop transition-colors hover:border-term-brand-4 hover:text-term-title-1"
              >
                <span className="truncate">
                  {t(
                    'page.desktopProfile.portfolio.hidden.hideDeFiWithSmallDeposits'
                  )}
                </span>
                <ChevronDownIcon rotated />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={toggleExpand}
              className="flex w-full cursor-pointer items-center justify-center gap-6 border-0 border-t border-solid border-term-line bg-transparent px-12 py-12 text-term-caption-2 font-medium text-term-text-foot transition-colors hover:text-term-text-body"
            >
              {!compact ? (
                <span>
                  {t(
                    'page.desktopProfile.portfolio.hidden.hideDeFiWithSmallDepositsDesc'
                  )}
                </span>
              ) : null}
              <span className="inline-flex shrink-0 items-center gap-4 underline">
                {compact
                  ? `${t(
                      'page.desktopProfile.portfolio.hidden.showAll'
                    )} (${smallLength})`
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
