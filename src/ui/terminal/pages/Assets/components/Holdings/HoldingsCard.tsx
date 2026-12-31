import React, { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCloseCC } from 'ui/assets/terminal';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import type { Chain } from '@/types/chain';
import { cn } from '@/ui/utils/cn';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import type {
  AbstractPortfolio,
  AbstractPortfolioToken,
} from '@/ui/utils/portfolio/types';
import { findChainByServerID } from '@/utils/chain';
import type { HoldingTab } from '../../hooks/useAssetsPageController';
import { ProtocolsList } from './ProtocolsList';
import { TokensList } from './TokensList';

export const HoldingsCard = memo(
  ({
    className,
    activeTab,
    tokens,
    allDisplayTokens,
    totalCoreTokenUsdValue,
    resetTokenExpandKey,
    isTokensLoading,
    protocols,
    allProtocolsCount = 0,
    totalProtocolsNetWorth,
    isProtocolsLoading,
    selectedChain,
    hiddenBalance,
    recentUpdatedChains,
    recentUpdatedProtocolIds,
    compact = false,
    embedded = false,
    selectedTokenKey,
    selectedProtocolKey,
    onChangeTab,
    onSelectToken,
    onSelectProtocolPosition,
    onOpenNetworkDialog,
    onClearChain,
  }: {
    className?: string;
    activeTab: HoldingTab;
    tokens: AbstractPortfolioToken[];
    allDisplayTokens: AbstractPortfolioToken[];
    totalCoreTokenUsdValue?: number;
    resetTokenExpandKey?: string;
    isTokensLoading: boolean;
    protocols: DisplayedProject[];
    allProtocolsCount?: number;
    totalProtocolsNetWorth?: number;
    isProtocolsLoading: boolean;
    selectedChain?: Chain;
    hiddenBalance: boolean;
    recentUpdatedChains: Record<string, number>;
    recentUpdatedProtocolIds: Record<string, number>;
    compact?: boolean;
    embedded?: boolean;
    selectedTokenKey?: string | null;
    selectedProtocolKey?: string | null;
    onChangeTab: (tab: HoldingTab) => void;
    onSelectToken?: (token: AbstractPortfolioToken) => void;
    onSelectProtocolPosition?: (
      project: DisplayedProject,
      portfolio: AbstractPortfolio
    ) => void;
    onOpenNetworkDialog: () => void;
    onClearChain: () => void;
  }) => {
    const { t } = useTranslation();

    // Up to 3 top chains for the stacked logos inside the "All v" button.
    // 对齐原型：空地址没有任何持仓链时不展示占位链图标，仅显示 "All"。
    const topChainLogos = useMemo(() => {
      const chainTotals = new Map<string, number>();
      for (const token of allDisplayTokens) {
        chainTotals.set(
          token.chain,
          (chainTotals.get(token.chain) || 0) + (token._usdValue || 0)
        );
      }
      for (const project of protocols) {
        if (project.chain) {
          chainTotals.set(
            project.chain,
            (chainTotals.get(project.chain) || 0) +
              Math.max(0, project.netWorth || 0)
          );
        }
      }
      const sortedIds = Array.from(chainTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => id);
      return sortedIds
        .map((id) => findChainByServerID(id))
        .filter((c): c is Chain => Boolean(c?.logo))
        .slice(0, 3);
    }, [allDisplayTokens, protocols]);

    return (
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-col',
          embedded
            ? 'border-0 border-r border-solid border-term-line bg-transparent p-16'
            : 'rounded-[16px] border border-solid border-term-line-card-lg bg-term-card-bg-large p-24',
          className
        )}
      >
        {/* Toolbar: Tokens / DeFi toggle + Chain filter button */}
        <div className="mb-12 flex shrink-0 items-center justify-between gap-8">
          <div
            role="tablist"
            className="inline-flex shrink-0 items-center gap-2 rounded-term-element bg-term-bg-1 p-[3px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tokens'}
              onClick={() => onChangeTab('tokens')}
              className={cn(
                'min-h-[28px] min-w-[40px] cursor-pointer rounded-[6px] border border-solid px-10 py-4 text-term-caption-1 font-medium transition-colors',
                activeTab === 'tokens'
                  ? 'border-transparent bg-term-card-bg-small text-term-title-1'
                  : 'border-transparent bg-transparent text-term-text-foot hover:border-term-brand-default hover:text-term-title-1'
              )}
            >
              {t('page.terminal.assets.tokensTab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'defi'}
              onClick={() => onChangeTab('defi')}
              className={cn(
                'min-h-[28px] min-w-[40px] cursor-pointer rounded-[6px] border border-solid px-10 py-4 text-term-caption-1 font-medium transition-colors',
                activeTab === 'defi'
                  ? 'border-transparent bg-term-card-bg-small text-term-title-1'
                  : 'border-transparent bg-transparent text-term-text-foot hover:border-term-brand-default hover:text-term-title-1'
              )}
            >
              {t('page.terminal.assets.defiTab')}
            </button>
          </div>

          {selectedChain ? (
            <div className="inline-flex h-32 min-w-0 items-center overflow-hidden rounded-[6px] bg-term-bg-1">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={onOpenNetworkDialog}
                className="inline-flex h-full min-w-0 cursor-pointer items-center gap-4 border-0 bg-transparent pr-2 pl-6 text-term-caption-2 font-medium text-term-title-1 transition-colors hover:bg-term-brand-default/20"
              >
                <img
                  src={selectedChain.logo}
                  alt={selectedChain.name}
                  className="h-18 w-18 shrink-0 rounded-full object-contain"
                />
                <span
                  className={cn(
                    'min-w-0 truncate',
                    compact ? 'max-w-[72px]' : 'max-w-[80px]'
                  )}
                >
                  {selectedChain.name}
                </span>
              </button>
              <button
                type="button"
                onClick={onClearChain}
                aria-label={t('global.Clear')}
                title={t('global.Clear')}
                className="mr-4 grid h-24 w-24 shrink-0 cursor-pointer place-items-center rounded-[6px] border-0 bg-transparent text-term-text-foot transition-colors hover:bg-term-brand-default/20 hover:text-term-title-1"
              >
                <RcIconCloseCC className="h-10 w-10" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={onOpenNetworkDialog}
              className="inline-flex h-32 min-w-0 cursor-pointer items-center gap-4 rounded-[6px] border-0 bg-term-bg-1 px-6 py-[3px] text-term-caption-2 font-normal text-term-text-body transition-colors hover:bg-term-brand-default/20 hover:text-term-title-1"
            >
              {topChainLogos.length > 0 ? (
                <span className="flex shrink-0 items-center -space-x-8">
                  {topChainLogos.map((chain) => (
                    <img
                      key={chain.serverId}
                      src={chain.logo}
                      alt={chain.name}
                      className="box-border h-20 w-20 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                    />
                  ))}
                </span>
              ) : null}
              <span className="min-w-0 truncate">
                {t('page.terminal.assets.allChains')}
              </span>
              <img
                src={IconChevron}
                alt=""
                className="h-10 w-10 shrink-0 rotate-90 opacity-75"
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {/* Scrollable list container */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {activeTab === 'tokens' ? (
            <TokensList
              tokens={tokens}
              totalCoreUsdValue={totalCoreTokenUsdValue}
              resetExpandKey={resetTokenExpandKey}
              isLoading={isTokensLoading}
              hiddenBalance={hiddenBalance}
              recentUpdatedChains={recentUpdatedChains}
              compact={compact}
              selectedTokenKey={selectedTokenKey}
              selectedChainName={selectedChain?.name}
              hasOtherChainTokens={allDisplayTokens.length > 0}
              onSelectToken={onSelectToken}
              onClearChain={onClearChain}
            />
          ) : (
            <ProtocolsList
              protocols={protocols}
              totalProtocolsNetWorth={totalProtocolsNetWorth}
              resetExpandKey={resetTokenExpandKey}
              isLoading={isProtocolsLoading}
              hiddenBalance={hiddenBalance}
              recentUpdatedProtocolIds={recentUpdatedProtocolIds}
              compact={compact}
              selectedProtocolKey={selectedProtocolKey}
              selectedChainName={selectedChain?.name}
              hasOtherChainProtocols={allProtocolsCount > 0}
              onSelectProtocolPosition={onSelectProtocolPosition}
              onClearChain={onClearChain}
            />
          )}
        </div>
      </section>
    );
  }
);
