import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RcIconCheckCC } from 'ui/assets/terminal';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { formatTokenAmount, formatUsdValue } from '@/ui/utils/number';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import { abstractTokenToTokenItem } from '@/ui/utils/token';
import { findChainByServerID } from '@/utils/chain';
import { TokenSecurity } from '../../../Trade/Swap/TokenSecurity';
import {
  DEFAULT_TOKEN_ACTION_TABS,
  resolveVisibleTokenActionTabs,
} from './tokenActionTabs';
import type { TokenActionTabDefinition } from './tokenActionTabs';

const CopyIcon = () => (
  <svg viewBox="0 0 14 14" fill="none" className="h-12 w-12" aria-hidden="true">
    <rect
      x="4.5"
      y="4.5"
      width="7"
      height="7"
      rx="1.2"
      stroke="currentColor"
      strokeWidth="1.2"
    />
    <path
      d="M9.5 4.5V3.3C9.5 2.7 9 2.2 8.4 2.2H3.3C2.7 2.2 2.2 2.7 2.2 3.3V8.4C2.2 9 2.7 9.5 3.3 9.5H4.5"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Middle column of the 3-column Token detail view.
 * Renders the selected token summary header followed by an extensible
 * action-tab shell driven by `TokenActionTabDefinition[]`.
 */
export const TokenDetailPane = memo(
  ({
    token,
    hiddenBalance,
    account,
    onRefresh,
    actionTabs = DEFAULT_TOKEN_ACTION_TABS,
  }: {
    token: AbstractPortfolioToken;
    hiddenBalance: boolean;
    account?: import('../../../Perps/types').Account;
    onRefresh?: () => Promise<void>;
    actionTabs?: readonly TokenActionTabDefinition[];
  }) => {
    const { t } = useTranslation();
    const [copied, setCopied] = useState(false);
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const mountedRef = useRef(true);

    const tokenIdentity = `${token.chain}:${token._tokenId}`;
    const visibleTabs = useMemo(
      () => resolveVisibleTokenActionTabs(actionTabs, token),
      [actionTabs, token]
    );
    const [tabSelection, setTabSelection] = useState<{
      tokenIdentity: string;
      key: string;
    }>(() => ({
      tokenIdentity,
      key: visibleTabs[0]?.key ?? '',
    }));

    const activeTab = useMemo(() => {
      const candidateKey =
        tabSelection.tokenIdentity === tokenIdentity ? tabSelection.key : '';
      return (
        visibleTabs.find((tab) => tab.key === candidateKey) ??
        visibleTabs[0] ??
        null
      );
    }, [tabSelection, tokenIdentity, visibleTabs]);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
        if (copyTimerRef.current) {
          clearTimeout(copyTimerRef.current);
          copyTimerRef.current = null;
        }
      };
    }, []);

    // Reset copy feedback when switching between tokens.
    useEffect(() => {
      setCopied(false);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    }, [token.chain, token._tokenId]);

    const chain = findChainByServerID(token.chain);
    const chainName = chain?.name || token.chain;
    const securityToken = useMemo(() => abstractTokenToTokenItem(token), [
      token,
    ]);
    const rawTokenId = token._tokenId || '';
    const isNativeToken =
      !rawTokenId.startsWith('0x') ||
      (Boolean(chain?.nativeTokenAddress) &&
        rawTokenId.toLowerCase() === chain?.nativeTokenAddress?.toLowerCase());

    const amountDisplay = hiddenBalance
      ? '••••'
      : formatTokenAmount(Math.abs(token.amount || 0));
    const usdDisplay =
      typeof token._usdValue === 'number' && Number.isFinite(token._usdValue)
        ? `≈ ${formatUsdValue(token._usdValue)}`
        : '≈ $0.00';

    const handleCopyContract = async () => {
      if (isNativeToken || !rawTokenId) {
        return;
      }
      try {
        await navigator.clipboard.writeText(rawTokenId);
        if (!mountedRef.current) {
          return;
        }
        setCopied(true);
        if (copyTimerRef.current) {
          clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = setTimeout(() => {
          copyTimerRef.current = null;
          if (mountedRef.current) {
            setCopied(false);
          }
        }, 1800);
      } catch {
        // Clipboard may be unavailable in restricted contexts.
      }
    };

    return (
      <section className="@container/detail flex min-h-0 min-w-0 flex-col p-20">
        {/* Token summary header */}
        <header className="grid shrink-0 grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-10">
          {token.logo_url ? (
            <img
              src={token.logo_url}
              alt={token.symbol}
              className="h-[36px] w-[36px] rounded-full bg-term-card-bg-small object-cover"
            />
          ) : (
            <span className="grid h-[36px] w-[36px] place-items-center rounded-full bg-term-card-bg-small text-term-caption-2 font-medium text-term-text-body">
              {token.symbol.slice(0, 2).toUpperCase()}
            </span>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-6">
              <h2 className="m-0 truncate text-term-subtitle-18 font-medium tracking-[-0.02em] text-term-title-1">
                {token.symbol}
              </h2>
              <TokenSecurity
                token={securityToken}
                fallbackVerified={token.is_verified === true}
                hiddenBalance={hiddenBalance}
                placement="bottomLeft"
              />
              <span className="inline-flex h-[22px] max-w-[160px] items-center gap-4 rounded-[6px] bg-term-card-bg-small px-[7px] text-term-caption-1 font-medium text-term-text-body">
                {chain?.logo ? (
                  <img
                    src={chain.logo}
                    alt=""
                    aria-hidden="true"
                    className="h-14 w-14 shrink-0 rounded-full object-contain"
                  />
                ) : null}
                <span className="truncate">{chainName}</span>
              </span>
            </div>

            <div className="mt-2 flex items-center gap-6 text-term-caption-1 text-term-text-foot">
              {isNativeToken ? (
                <span className="truncate">
                  {t('page.terminal.assets.nativeToken', { chain: chainName })}
                </span>
              ) : (
                <>
                  <span title={rawTokenId} className="truncate font-mono">
                    {ellipsis(rawTokenId)}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyContract}
                    aria-label={t('page.terminal.assets.copyAddress')}
                    title={
                      copied
                        ? t('page.terminal.assets.copied')
                        : t('page.terminal.assets.copyAddress')
                    }
                    className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-term-element border-0 bg-transparent text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
                  >
                    {copied ? (
                      <RcIconCheckCC className="h-12 w-12 text-term-green-default" />
                    ) : (
                      <CopyIcon />
                    )}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right tabular-nums">
            <div className="flex flex-col items-end justify-end @[400px]/detail:flex-row @[400px]/detail:items-baseline @[400px]/detail:gap-6">
              <span className="text-[11px] leading-[14px] text-term-text-foot">
                {t('page.terminal.assets.availableBalance')}
              </span>
              <strong
                className={cn(
                  'text-term-body-16 font-medium tracking-[-0.02em]',
                  hiddenBalance
                    ? 'tracking-[0.08em] text-term-text-foot'
                    : 'text-term-title-1'
                )}
              >
                {amountDisplay}
              </strong>
            </div>
            {!hiddenBalance ? (
              <div className="mt-2 text-term-caption-1 font-normal text-term-text-foot">
                {usdDisplay}
              </div>
            ) : null}
          </div>
        </header>

        {/* 对齐原型：一体式 5-Tab 交易操作卡片（宽屏默认左图标+右文案，<=410px 折成上下布局） */}
        {visibleTabs.length > 0 && activeTab ? (
          <div className="@container/workspace mt-12 flex min-h-0 flex-1 flex-col overflow-hidden rounded-term-card border border-solid border-term-brand-default/20 bg-term-brand-default/[0.04]">
            <div
              role="tablist"
              aria-label="Token actions"
              className="grid shrink-0 grid-cols-5 gap-4 bg-term-brand-default/[0.08] p-6"
            >
              {visibleTabs.map((tab) => {
                const isSelected = tab.key === activeTab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`token-action-tab-${tab.key}`}
                    aria-selected={isSelected}
                    aria-controls={`token-action-panel-${tab.key}`}
                    onClick={() =>
                      setTabSelection({ tokenIdentity, key: tab.key })
                    }
                    className={cn(
                      'inline-flex min-h-[32px] min-w-0 cursor-pointer flex-col items-center justify-center gap-[3px] rounded-term-element border border-solid px-2 py-6 font-term text-term-caption-1 font-medium whitespace-nowrap outline-none transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-4 @[411px]/workspace:flex-row @[411px]/workspace:gap-[5px] @[411px]/workspace:py-4 @[411px]/workspace:text-term-caption-2',
                      isSelected
                        ? 'border-term-brand-default/50 bg-term-brand-default/20 text-term-title-1'
                        : 'border-transparent bg-transparent text-term-text-body/75 hover:bg-term-card-bg-small hover:text-term-title-1'
                    )}
                  >
                    <span className="inline-flex shrink-0">{tab.icon}</span>
                    <span className="max-w-full truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              id={`token-action-panel-${activeTab.key}`}
              aria-labelledby={`token-action-tab-${activeTab.key}`}
              className="grid min-h-0 min-w-0 flex-1 place-items-center overflow-y-auto p-14 text-term-body-14 text-term-text-foot [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {activeTab.renderPanel ? (
                activeTab.renderPanel({
                  token,
                  tab: activeTab,
                  account,
                  hiddenBalance,
                  onRefresh,
                })
              ) : (
                <span>{activeTab.label}</span>
              )}
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1" />
        )}
      </section>
    );
  }
);
