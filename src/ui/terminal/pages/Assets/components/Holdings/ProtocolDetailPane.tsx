import React, { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type {
  NftCollection,
  PortfolioItemNft,
  PortfolioItemToken,
} from '@rabby-wallet/rabby-api/dist/types';
import { openInTab } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import {
  formatAmount,
  formatPrice,
  formatTokenAmount,
  formatUsdValue,
} from '@/ui/utils/number';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import type { AbstractPortfolio } from '@/ui/utils/portfolio/types';
import { findChainByServerID } from '@/utils/chain';
import {
  formatProtocolDate,
  getSafeProtocolSiteUrl,
  matchGuardModeDapp,
  readPortfolioTokenSymbol,
  resolveCommonSupplyTitleKey,
  resolvePrimaryDetailType,
  resolveProtocolPositionKind,
} from './protocolFormatters';

type DisplayAssetRow = {
  key: string;
  symbol: string;
  subtitle?: string;
  logoUrl?: string;
  isNft?: boolean;
  amountText: string;
  usdText: string;
  sortUsd: number;
};

type AssetSection = {
  key: string;
  title: string;
  rows: DisplayAssetRow[];
  isDebt?: boolean;
};

type SupplementItem = {
  label: string;
  value: React.ReactNode;
};

const HealthHeartIcon = () => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    className="h-14 w-14 shrink-0"
    aria-hidden="true"
  >
    <path
      d="M2.2 8.2H4.7L6.2 4.6L8.4 11.4L10 7.4L11.2 8.2H13.8"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const buildTokenRows = (
  tokens: PortfolioItemToken[] | undefined,
  hiddenBalance: boolean,
  subtitle?: string
): DisplayAssetRow[] => {
  if (!tokens?.length) return [];
  return tokens
    .map((token, idx) => {
      const rawAmount = Number(token.amount) || 0;
      const absAmount = Math.abs(rawAmount);
      const usd = absAmount * (Number(token.price) || 0);
      const symbol = readPortfolioTokenSymbol(token);
      return {
        key: `${token.chain || ''}:${token.id || idx}:${idx}`,
        symbol,
        subtitle,
        logoUrl: token.logo_url,
        amountText: hiddenBalance ? '••••' : formatTokenAmount(absAmount),
        usdText: hiddenBalance
          ? '••••'
          : Number.isFinite(usd)
          ? formatUsdValue(usd)
          : '$0.00',
        sortUsd: Number.isFinite(usd) ? usd : 0,
      };
    })
    .sort((a, b) => b.sortUsd - a.sortUsd);
};

const buildNftRows = (
  nfts: PortfolioItemNft[] | undefined,
  hiddenBalance: boolean
): DisplayAssetRow[] => {
  if (!nfts?.length) return [];
  const grouped = new Map<string, { item: PortfolioItemNft; amount: number }>();
  for (const nft of nfts) {
    const colKey = `${nft.collection?.chain_id || ''}:${
      nft.collection?.id || nft.contract_id
    }`;
    const existing = grouped.get(colKey);
    if (existing) {
      existing.amount += nft.amount || 1;
    } else {
      grouped.set(colKey, { item: nft, amount: nft.amount || 1 });
    }
  }
  return Array.from(grouped.entries()).map(([colKey, { item, amount }]) => {
    const col = item.collection;
    const symbol = col?.symbol || col?.name || item.name || 'NFT';
    const floorToken = col?.floor_price_token;
    const usd = floorToken
      ? (Number(floorToken.amount) || 0) *
        (Number(floorToken.price) || 0) *
        amount
      : 0;
    return {
      key: `nft:${colKey}`,
      symbol,
      logoUrl: col?.logo_url || item.thumbnail_url,
      isNft: true,
      amountText: hiddenBalance ? '••••' : `×${amount}`,
      usdText: hiddenBalance ? '••••' : usd > 0 ? formatUsdValue(usd) : '—',
      sortUsd: usd,
    };
  });
};

const buildFractionRow = (
  collection: NftCollection | undefined,
  shareToken: PortfolioItemToken | undefined,
  hiddenBalance: boolean
): DisplayAssetRow[] => {
  if (!collection || !shareToken) return [];
  const floorToken = collection.floor_price_token;
  const usd = floorToken
    ? (Number(floorToken.amount) || 0) *
      (Number(floorToken.price) || 0) *
      (Number(collection.amount) || 0)
    : (Number(shareToken.amount) || 0) * (Number(shareToken.price) || 0);
  const symbol = collection.symbol || collection.name || 'NFT';
  const shareSym = readPortfolioTokenSymbol(shareToken);
  return [
    {
      key: `fraction:${collection.id}`,
      symbol,
      logoUrl: collection.logo_url,
      isNft: true,
      amountText: hiddenBalance
        ? '••••'
        : `${formatAmount(shareToken.amount || 0)} ${shareSym}`,
      usdText: hiddenBalance ? '••••' : usd > 0 ? formatUsdValue(usd) : '—',
      sortUsd: usd,
    },
  ];
};

/**
 * Middle column of the 3-column Protocol detail view (read-only display).
 * Renders protocol header, position breakdown cards across all Rabby `detail_types`,
 * and footer Guard Mode / official site navigation.
 */
export const ProtocolDetailPane = memo(
  ({
    project,
    portfolio,
    hiddenBalance,
  }: {
    project: DisplayedProject;
    portfolio: AbstractPortfolio;
    hiddenBalance: boolean;
  }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();

    const origin = portfolio._originPortfolio;
    const detail = origin.detail;
    const chain = project.chain
      ? findChainByServerID(project.chain)
      : undefined;
    const chainName = chain?.name || project.chain || '';
    const detailType = resolvePrimaryDetailType(origin);
    const kind = resolveProtocolPositionKind(origin);
    const isLending = detailType === 'lending';

    const guardModeDapp = useMemo(() => matchGuardModeDapp(project), [project]);
    const safeSiteUrl = useMemo(
      () => getSafeProtocolSiteUrl(project.site_url),
      [project.site_url]
    );

    const netWorthDisplay = hiddenBalance
      ? '••••'
      : Number.isFinite(portfolio.netWorth)
      ? formatUsdValue(portfolio.netWorth)
      : '$0.00';

    const healthRate = detail?.health_rate;
    const hasHealthRate =
      typeof healthRate === 'number' &&
      Number.isFinite(healthRate) &&
      healthRate > 0;
    const healthRateTone =
      hasHealthRate && healthRate < 1.1
        ? 'text-term-red-default'
        : hasHealthRate && healthRate < 1.5
        ? 'text-term-orange-default'
        : 'text-term-green-default';

    const { sections, supplements, predictionSummary } = useMemo(() => {
      const nextSections: AssetSection[] = [];
      const nextSupplements: SupplementItem[] = [];
      let nextPrediction: {
        marketName: string;
        side: string;
        amount: string;
        price: string;
        value: string;
      } | null = null;

      const pushSection = (
        key: string,
        title: string,
        rows: DisplayAssetRow[],
        isDebt = false
      ) => {
        if (rows.length > 0) {
          nextSections.push({ key, title, rows, isDebt });
        }
      };

      switch (detailType) {
        case 'lending': {
          pushSection(
            'supplies',
            t('page.terminal.assets.protocolYourSupplies'),
            buildTokenRows(detail?.supply_token_list, hiddenBalance)
          );
          pushSection(
            'borrows',
            t('page.terminal.assets.protocolYourBorrows'),
            buildTokenRows(detail?.borrow_token_list, hiddenBalance),
            true
          );
          pushSection(
            'rewards',
            t('page.terminal.assets.protocolClaimableRewards'),
            buildTokenRows(detail?.reward_token_list, hiddenBalance)
          );
          break;
        }
        case 'locked': {
          const unlockDate = formatProtocolDate(detail?.unlock_at);
          pushSection(
            'locked',
            t('page.terminal.assets.protocolYourLock'),
            buildTokenRows(
              detail?.supply_token_list,
              hiddenBalance,
              unlockDate
                ? `${t('page.terminal.assets.protocolUnlocks')} ${unlockDate}`
                : undefined
            )
          );
          pushSection(
            'rewards',
            t('page.terminal.assets.protocolClaimableRewards'),
            buildTokenRows(detail?.reward_token_list, hiddenBalance)
          );
          break;
        }
        case 'vesting': {
          const endDate = formatProtocolDate(detail?.end_at);
          if (detail?.token?.claimable_amount) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolClaimable'),
              value: hiddenBalance
                ? '••••'
                : `${formatTokenAmount(
                    detail.token.claimable_amount
                  )} ${readPortfolioTokenSymbol(detail.token)}`,
            });
          }
          if (detail?.daily_unlock_amount) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolDailyUnlock'),
              value: hiddenBalance
                ? '••••'
                : formatTokenAmount(detail.daily_unlock_amount),
            });
          }
          if (endDate) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolVestingEnds'),
              value: endDate,
            });
          }
          pushSection(
            'vesting',
            t('page.terminal.assets.protocolYourVesting'),
            buildTokenRows(detail?.token ? [detail.token] : [], hiddenBalance)
          );
          break;
        }
        case 'reward': {
          pushSection(
            'rewards',
            t('page.terminal.assets.protocolClaimableRewards'),
            buildTokenRows(detail?.token_list, hiddenBalance)
          );
          break;
        }
        case 'leveraged_farming': {
          if (
            typeof detail?.debt_ratio === 'number' &&
            Number.isFinite(detail.debt_ratio)
          ) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolDebtRatio'),
              value: detail.debt_ratio.toFixed(2),
            });
          }
          pushSection(
            'supplies',
            t('page.terminal.assets.protocolYourLiquidity'),
            buildTokenRows(detail?.supply_token_list, hiddenBalance)
          );
          pushSection(
            'borrows',
            t('page.terminal.assets.protocolYourBorrows'),
            buildTokenRows(detail?.borrow_token_list, hiddenBalance),
            true
          );
          pushSection(
            'rewards',
            t('page.terminal.assets.protocolClaimableRewards'),
            buildTokenRows(detail?.reward_token_list, hiddenBalance)
          );
          break;
        }
        case 'perpetuals': {
          const baseSym = readPortfolioTokenSymbol(detail?.base_token);
          const quoteSym = readPortfolioTokenSymbol(detail?.quote_token);
          if (baseSym && quoteSym) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolTradePair'),
              value: `${baseSym}/${quoteSym}`,
            });
          }
          if (detail?.side !== undefined && detail?.side !== null) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolSide'),
              value: String(detail.side),
            });
          }
          if (
            typeof detail?.leverage === 'number' &&
            Number.isFinite(detail.leverage)
          ) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolLeverage'),
              value: `${detail.leverage.toFixed(2)}×`,
            });
          }
          if (
            typeof detail?.pnl_usd_value === 'number' &&
            Number.isFinite(detail.pnl_usd_value)
          ) {
            const pnl = detail.pnl_usd_value;
            nextSupplements.push({
              label: t('page.terminal.assets.protocolUnrealizedPnl'),
              value: hiddenBalance ? (
                '••••'
              ) : (
                <span
                  className={cn(
                    'font-bold',
                    pnl < 0
                      ? 'text-term-red-default'
                      : pnl > 0
                      ? 'text-term-green-default'
                      : 'text-term-text-body'
                  )}
                >
                  {pnl > 0 ? '+' : pnl < 0 ? '-' : ''}
                  {formatUsdValue(Math.abs(pnl))}
                </span>
              ),
            });
          }
          pushSection(
            'position',
            t('page.terminal.assets.protocolYourPosition'),
            buildTokenRows(
              detail?.position_token ? [detail.position_token] : [],
              hiddenBalance
            )
          );
          pushSection(
            'margin',
            t('page.terminal.assets.protocolMargin'),
            buildTokenRows(
              detail?.margin_token ? [detail.margin_token] : [],
              hiddenBalance
            )
          );
          break;
        }
        case 'options_seller':
        case 'options_buyer': {
          if (detail?.type) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolOptionType'),
              value: detail.type,
            });
          }
          if (detail?.underlying_token?.amount && detail?.strike_token) {
            const strike =
              (detail.strike_token.amount || 0) /
              detail.underlying_token.amount;
            nextSupplements.push({
              label: t('page.terminal.assets.protocolStrikePrice'),
              value: `${formatPrice(strike)} ${readPortfolioTokenSymbol(
                detail.strike_token
              )}`,
            });
          }
          const exerciseEnd = formatProtocolDate(detail?.exercise_end_at);
          if (exerciseEnd) {
            nextSupplements.push({
              label: t('page.terminal.assets.protocolExerciseEnd'),
              value: exerciseEnd,
            });
          }
          pushSection(
            'underlying',
            t('page.terminal.assets.protocolUnderlying'),
            buildTokenRows(
              detail?.underlying_token ? [detail.underlying_token] : [],
              hiddenBalance
            )
          );
          pushSection(
            'collateral',
            t('page.terminal.assets.protocolCollateral'),
            buildTokenRows(detail?.collateral_token_list, hiddenBalance)
          );
          break;
        }
        case 'prediction': {
          nextPrediction = {
            marketName: detail?.name || origin.name || 'Prediction',
            side: detail?.side !== undefined ? String(detail.side) : '—',
            amount: hiddenBalance ? '••••' : formatAmount(detail?.amount ?? 0),
            price: `$${formatPrice(detail?.price ?? 0)}`,
            value: hiddenBalance
              ? '••••'
              : formatUsdValue(origin.stats?.net_usd_value ?? 0),
          };
          break;
        }
        case 'nft_common':
        case 'nft_lending':
        case 'nft_p2p_lender':
        case 'nft_p2p_borrower': {
          const supplyRows = [
            ...buildNftRows(
              detail?.supply_nft_list || detail?.nft_list,
              hiddenBalance
            ),
            ...buildTokenRows(detail?.supply_token_list, hiddenBalance),
          ];
          pushSection(
            'supplies',
            t('page.terminal.assets.protocolYourPosition'),
            supplyRows
          );
          pushSection(
            'borrows',
            t('page.terminal.assets.protocolYourBorrows'),
            buildTokenRows(detail?.borrow_token_list, hiddenBalance),
            true
          );
          pushSection(
            'rewards',
            t('page.terminal.assets.protocolClaimableRewards'),
            buildTokenRows(detail?.reward_token_list, hiddenBalance)
          );
          break;
        }
        case 'nft_fraction': {
          pushSection(
            'fraction',
            t('page.terminal.assets.protocolYourPosition'),
            buildFractionRow(
              detail?.collection,
              detail?.share_token,
              hiddenBalance
            )
          );
          break;
        }
        case 'common':
        default: {
          pushSection(
            'supplies',
            t(resolveCommonSupplyTitleKey(kind)),
            buildTokenRows(detail?.supply_token_list, hiddenBalance)
          );
          pushSection(
            'borrows',
            t('page.terminal.assets.protocolYourBorrows'),
            buildTokenRows(detail?.borrow_token_list, hiddenBalance),
            true
          );
          pushSection(
            'rewards',
            t('page.terminal.assets.protocolClaimableRewards'),
            buildTokenRows(detail?.reward_token_list, hiddenBalance)
          );
          break;
        }
      }

      // Fallback: if a protocol position has asset tokens but no typed detail section rendered,
      // display `asset_token_list` directly so users still see real holdings.
      if (
        !nextSections.length &&
        !nextPrediction &&
        origin.asset_token_list?.length
      ) {
        pushSection(
          'assets',
          t(resolveCommonSupplyTitleKey(kind)),
          buildTokenRows(origin.asset_token_list, hiddenBalance)
        );
      }

      return {
        sections: nextSections,
        supplements: nextSupplements,
        predictionSummary: nextPrediction,
      };
    }, [detail, detailType, hiddenBalance, kind, origin, t]);

    return (
      <section className="flex min-h-0 min-w-0 flex-col p-20">
        {/* Protocol position header */}
        <header className="grid shrink-0 grid-cols-[42px_minmax(0,1fr)_auto] items-center gap-12">
          {project.logo ? (
            <img
              src={project.logo}
              alt={project.name}
              className="h-[42px] w-[42px] rounded-full bg-term-card-bg-small object-cover"
            />
          ) : (
            <span className="grid h-[42px] w-[42px] place-items-center rounded-full bg-term-card-bg-small text-term-body-14 font-bold text-term-text-body">
              {project.name.slice(0, 2).toUpperCase()}
            </span>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-8">
              <h2 className="m-0 truncate text-term-title-20 font-bold text-term-title-1">
                {project.name}
              </h2>
              {chainName ? (
                <span className="inline-flex h-[24px] max-w-[160px] items-center gap-6 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-8 text-term-caption-1 font-normal text-term-text-body">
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
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-8 text-term-caption-1 text-term-text-foot">
              <span className="truncate">{portfolio.name || 'Position'}</span>
              {detail?.description ? (
                <span className="truncate text-term-text-sec">
                  · {detail.description}
                </span>
              ) : null}
              {hasHealthRate ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-4 font-bold tabular-nums',
                    healthRateTone
                  )}
                  title={t('page.terminal.assets.protocolHealthFactor')}
                >
                  <HealthHeartIcon />
                  {healthRate <= 10 ? healthRate.toFixed(2) : '>10'}
                </span>
              ) : null}
            </div>
          </div>

          <div className="shrink-0 text-right tabular-nums">
            <div className="text-term-caption-1 text-term-text-foot">
              {isLending
                ? t('page.terminal.assets.protocolNetWorth')
                : t('page.terminal.assets.protocolPositionValue')}
            </div>
            <strong className="mt-2 block text-term-title-20 font-bold text-term-title-1">
              {netWorthDisplay}
            </strong>
          </div>
        </header>

        {/* Scrollable read-only position breakdown */}
        <div className="mt-16 flex min-h-0 flex-1 flex-col gap-12 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {supplements.length > 0 ? (
            <div className="flex flex-wrap gap-x-20 gap-y-8 rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large px-12 py-10">
              {supplements.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center gap-6 text-term-caption-2 tabular-nums"
                >
                  <span className="text-term-text-foot">{item.label}</span>
                  <span className="font-medium text-term-title-1">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {predictionSummary ? (
            <div className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-16">
              <div className="text-term-body-14 font-bold text-term-title-1">
                {predictionSummary.marketName}
              </div>
              <div className="mt-12 grid grid-cols-4 gap-8 text-term-caption-1 font-medium text-term-text-sec">
                <span>{t('page.terminal.assets.protocolSide')}</span>
                <span>{t('page.terminal.assets.protocolAmount')}</span>
                <span>{t('page.terminal.assets.protocolPrice')}</span>
                <span className="text-right">
                  {t('page.terminal.assets.protocolValue')}
                </span>
              </div>
              <div className="mt-8 grid grid-cols-4 gap-8 text-term-body-14 font-medium text-term-text-body tabular-nums">
                <span className="truncate">{predictionSummary.side}</span>
                <span className="truncate">{predictionSummary.amount}</span>
                <span className="truncate">{predictionSummary.price}</span>
                <span className="truncate text-right text-term-title-1">
                  {predictionSummary.value}
                </span>
              </div>
            </div>
          ) : null}

          {sections.map((section) => (
            <div
              key={section.key}
              className="rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-16"
            >
              <div className="text-term-body-14 font-bold text-term-title-1">
                {section.title}
              </div>

              <div className="mt-10 flex items-center justify-between gap-12 text-term-caption-1 font-medium text-term-text-sec">
                <span>{t('page.terminal.assets.protocolAsset')}</span>
                <span>{t('page.terminal.assets.protocolAmount')}</span>
              </div>

              <ul className="m-0 mt-8 flex list-none flex-col gap-10 p-0">
                {section.rows.map((row) => (
                  <li
                    key={row.key}
                    className="flex items-center justify-between gap-12"
                  >
                    <div className="flex min-w-0 items-center gap-10">
                      {row.logoUrl ? (
                        <img
                          src={row.logoUrl}
                          alt={row.symbol}
                          loading="lazy"
                          decoding="async"
                          className={cn(
                            'h-24 w-24 shrink-0 bg-term-card-bg-small object-cover',
                            row.isNft ? 'rounded-[4px]' : 'rounded-full'
                          )}
                        />
                      ) : (
                        <span
                          className={cn(
                            'grid h-24 w-24 shrink-0 place-items-center bg-term-card-bg-small text-term-tag-label font-bold text-term-text-body',
                            row.isNft ? 'rounded-[4px]' : 'rounded-full'
                          )}
                        >
                          {row.symbol.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div
                          title={row.symbol}
                          className="max-w-[180px] truncate text-term-body-14 font-medium text-term-title-1"
                        >
                          {row.symbol}
                        </div>
                        {row.subtitle ? (
                          <div className="truncate text-term-caption-1 text-term-text-foot">
                            {row.subtitle}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="shrink-0 text-right tabular-nums">
                      {hiddenBalance ? (
                        <span className="text-term-body-14 tracking-[0.08em] text-term-text-foot">
                          ••••
                        </span>
                      ) : (
                        <>
                          <div
                            className={cn(
                              'text-term-body-14 font-bold',
                              section.isDebt
                                ? 'text-term-orange-default'
                                : 'text-term-title-1'
                            )}
                          >
                            {row.amountText}
                          </div>
                          <div className="text-term-caption-1 text-term-text-foot">
                            {row.usdText}
                          </div>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {!sections.length && !predictionSummary ? (
            <div className="grid min-h-[120px] place-items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-large p-16 text-term-body-14 text-term-text-foot">
              {t('page.terminal.assets.protocolUnsupported')}
            </div>
          ) : null}
        </div>

        {/* Footer: read-only notice + Guard Mode or official website link */}
        <footer className="mt-16 flex shrink-0 items-center justify-between gap-12 text-term-caption-2 text-term-text-foot">
          <span className="min-w-0 truncate">
            {t('page.terminal.assets.protocolFooterHint')}
          </span>
          {guardModeDapp ? (
            <button
              type="button"
              onClick={() => navigate(`/dapps/${guardModeDapp.id}`)}
              className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-term-caption-2 font-medium text-term-blue-default transition-opacity hover:opacity-85"
            >
              {t('page.terminal.assets.openInGuardMode')} →
            </button>
          ) : safeSiteUrl ? (
            <button
              type="button"
              onClick={() => openInTab(safeSiteUrl, false)}
              className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-term-caption-2 font-medium text-term-blue-default transition-opacity hover:opacity-85"
            >
              {t('page.terminal.assets.openOfficialSite')} ↗
            </button>
          ) : null}
        </footer>
      </section>
    );
  }
);
