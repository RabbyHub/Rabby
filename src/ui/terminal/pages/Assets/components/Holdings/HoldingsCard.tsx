import React, { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import type { Chain } from '@/types/chain';
import { cn } from '@/ui/utils/cn';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import { findChainByServerID } from '@/utils/chain';
import { NetworkDialog } from '../../../../components/NetworkDialog';
import { ProtocolsList } from './ProtocolsList';
import { TokensList } from './TokensList';

type HoldingTab = 'tokens' | 'defi';

export const HoldingsCard = memo(
  ({
    className,
    address,
    tokens,
    allDisplayTokens,
    isTokensLoading,
    protocols,
    isProtocolsLoading,
    selectedChain,
    selectedChainEnum,
    chainBalancesMap,
    hiddenBalance,
    recentUpdatedChains,
    recentUpdatedProtocolIds,
    compact = false,
    embedded = false,
    selectedTokenKey,
    onSelectToken,
    onClearSelectedToken,
    onSelectChainEnum,
    onRefreshProtocol,
  }: {
    className?: string;
    address: string;
    tokens: AbstractPortfolioToken[];
    allDisplayTokens: AbstractPortfolioToken[];
    isTokensLoading: boolean;
    protocols: DisplayedProject[];
    isProtocolsLoading: boolean;
    selectedChain?: Chain;
    selectedChainEnum?: string;
    chainBalancesMap: Map<string, number>;
    hiddenBalance: boolean;
    recentUpdatedChains: Record<string, number>;
    recentUpdatedProtocolIds: Record<string, number>;
    compact?: boolean;
    embedded?: boolean;
    selectedTokenKey?: string | null;
    onSelectToken?: (token: AbstractPortfolioToken) => void;
    onClearSelectedToken?: () => void;
    onSelectChainEnum: (chainEnum: string | undefined) => void;
    onRefreshProtocol: (protocolId: string) => Promise<void>;
  }) => {
    const { t } = useTranslation();
    const [tab, setTab] = useState<HoldingTab>('tokens');
    const [networkOpen, setNetworkOpen] = useState(false);

    // Up to 3 top chains for the stacked logos inside the "All v" button.
    const topChainLogos = useMemo(() => {
      const chainTotals = new Map<string, number>();
      for (const token of allDisplayTokens) {
        chainTotals.set(
          token.chain,
          (chainTotals.get(token.chain) || 0) + (token._usdValue || 0)
        );
      }
      const sortedIds = Array.from(chainTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => id);
      const fallbackIds = ['eth', 'arb', 'base'];
      const ids = sortedIds.length ? sortedIds : fallbackIds;
      return ids
        .map((id) => findChainByServerID(id))
        .filter((c): c is Chain => Boolean(c?.logo))
        .slice(0, 3);
    }, [allDisplayTokens]);

    return (
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-col p-16',
          embedded
            ? 'border-0 border-r border-solid border-term-line bg-transparent'
            : 'rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large',
          className
        )}
      >
        {/* Toolbar: Tokens / DeFi toggle + Chain filter button */}
        <div className="mb-12 flex shrink-0 items-center justify-between gap-12">
          <div
            role="tablist"
            className="inline-flex items-center gap-0 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small p-4"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tokens'}
              onClick={() => setTab('tokens')}
              className={cn(
                'rounded-[5px] border-0 px-10 py-4 text-term-body-14 transition-colors',
                tab === 'tokens'
                  ? 'bg-term-tab-active font-bold text-term-bg-1'
                  : 'bg-transparent font-medium text-term-text-foot hover:text-term-text-body'
              )}
            >
              {t('page.terminal.assets.tokensTab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'defi'}
              onClick={() => {
                setTab('defi');
                onClearSelectedToken?.();
              }}
              className={cn(
                'rounded-[5px] border-0 px-10 py-4 text-term-body-14 transition-colors',
                tab === 'defi'
                  ? 'bg-term-tab-active font-bold text-term-bg-1'
                  : 'bg-transparent font-medium text-term-text-foot hover:text-term-text-body'
              )}
            >
              {t('page.terminal.assets.defiTab')}
            </button>
          </div>

          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setNetworkOpen(true)}
            className="inline-flex h-[40px] items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-8 py-6 text-term-body-14 font-normal hover:border-term-brand-disable"
          >
            {selectedChain ? (
              <img
                src={selectedChain.logo}
                alt={selectedChain.name}
                className="h-18 w-18 rounded-full object-contain"
              />
            ) : (
              <span className="flex items-center -space-x-[6px]">
                {topChainLogos.map((chain) => (
                  <img
                    key={chain.serverId}
                    src={chain.logo}
                    alt={chain.name}
                    className="h-18 w-18 rounded-full border border-solid border-term-bg-1 bg-term-bg-1 object-contain"
                  />
                ))}
              </span>
            )}
            <span
              className={cn(
                'max-w-[110px] truncate',
                selectedChain ? 'text-term-title-1' : 'text-[#6A7587]'
              )}
            >
              {selectedChain?.name || t('page.terminal.assets.allChains')}
            </span>
            <img
              src={IconChevron}
              alt=""
              className="h-12 w-12 opacity-70"
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Scrollable list container */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
          {tab === 'tokens' ? (
            <TokensList
              tokens={tokens}
              isLoading={isTokensLoading}
              hiddenBalance={hiddenBalance}
              recentUpdatedChains={recentUpdatedChains}
              compact={compact}
              selectedTokenKey={selectedTokenKey}
              onSelectToken={onSelectToken}
            />
          ) : (
            <ProtocolsList
              protocols={protocols}
              isLoading={isProtocolsLoading}
              hiddenBalance={hiddenBalance}
              recentUpdatedProtocolIds={recentUpdatedProtocolIds}
              onRefreshProtocol={onRefreshProtocol}
            />
          )}
        </div>

        {networkOpen ? (
          <NetworkDialog
            value={selectedChainEnum}
            address={address}
            allowAll
            defaultSortMode="balance"
            balancesMap={chainBalancesMap}
            onSelect={(chain) => onSelectChainEnum(chain.enum)}
            onSelectAll={() => onSelectChainEnum(undefined)}
            onClose={() => setNetworkOpen(false)}
          />
        ) : null}
      </section>
    );
  }
);
