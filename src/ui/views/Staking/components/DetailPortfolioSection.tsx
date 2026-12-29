import React from 'react';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { getSqrtRatioAtUniv3Tick } from '@rabby-wallet/staking-sdk';

import { SvgIcSuccess, SvgIcWarning } from '@/ui/assets';
import { cn } from '@/ui/utils/cn';

import { ProtocolLogo, TokenLogos } from './PoolVisuals';
import { RewardsCardIcon, SuppliedCardIcon } from '../icons';
import type {
  StakingPositionAsset,
  StakingPositionItem,
  StakingPositionSummary,
} from '../hooks/useStakingPositionSummary';
import type {
  StakingPendingAction,
  StakingUniv3RangeBps,
} from '../hooks/useStakingPendingActions';
import type { StakingPool } from '../types';
import { formatStakingAmount, formatStakingUsd } from '../utils/format';
import { getPendingActionDisplayTokens } from '../utils/pendingResolution';
import { hasStakingPortfolioData } from '../utils/portfolioVisibility';

export type StakingAction = StakingPendingAction['action'];

export const getActionSupported = (pool: StakingPool, action: StakingAction) =>
  pool.actions?.[action]?.is_supported === true;

const PortfolioAssetRow = ({
  asset,
  pool,
}: {
  asset: StakingPositionAsset;
  pool: StakingPool;
}) => (
  <div className="flex min-h-20 w-[336px] items-center justify-between text-15 leading-[20px] font-normal text-r-neutral-title1">
    <div className="flex min-w-0 flex-1 items-center gap-4">
      <TokenLogos
        tokens={[asset.token]}
        chainServerId={asset.token.chain_id || pool.chain_id}
        size="mini"
      />
      <span className="whitespace-nowrap">
        {formatStakingAmount(asset.amount)}
      </span>
      <span className="truncate">{asset.token.symbol || asset.token.id}</span>
    </div>
    <span className="flex-1 text-right whitespace-nowrap">
      {formatStakingUsd(asset.usdValue)}
    </span>
  </div>
);

const PendingTokenIcon = ({
  token,
}: {
  token: StakingPositionAsset['token'];
}) => (
  <span className="flex h-20 w-20 flex-[0_0_20px] items-center justify-center overflow-hidden rounded-full bg-r-neutral-card2 text-[10px] leading-[12px] font-semibold text-r-neutral-foot">
    {token.logo_url ? (
      <img
        className="block h-full w-full rounded-full object-cover"
        src={token.logo_url}
        alt={token.symbol || token.id}
      />
    ) : (
      <span>{(token.symbol || token.id || '?').slice(0, 1).toUpperCase()}</span>
    )}
  </span>
);

const PendingTokenGroup = ({
  tokens,
}: {
  tokens: StakingPositionAsset['token'][];
}) => {
  const visibleTokens = tokens.slice(0, 2);

  return (
    <span className="flex min-w-0 items-center gap-8 overflow-hidden">
      {visibleTokens.map((token, index) => (
        <React.Fragment key={`${token.chain_id || ''}-${token.id}-${index}`}>
          {index > 0 ? (
            <span className="flex-none text-r-neutral-foot">+</span>
          ) : null}
          <span className="flex min-w-0 items-center gap-4 whitespace-nowrap">
            <PendingTokenIcon token={token} />
            <span className="overflow-hidden text-ellipsis">
              {token.symbol || token.id}
            </span>
          </span>
        </React.Fragment>
      ))}
    </span>
  );
};

const STATUS_ICON = 'h-16 w-16 flex-[0_0_16px]';

const PendingActionCard = ({
  pending,
  pool,
  summary,
}: {
  pending: StakingPendingAction;
  pool: StakingPool;
  summary?: StakingPositionSummary;
}) => {
  const { t } = useTranslation();
  const tokens = pending.displayTokens?.length
    ? pending.displayTokens
    : getPendingActionDisplayTokens({ ...pending, pool, summary });
  const isProtocolToWallet =
    pending.action === 'withdraw' || pending.action === 'claim';
  const tokenGroup = <PendingTokenGroup tokens={tokens} />;
  const protocol = <ProtocolLogo protocol={pool.protocol} size={20} />;
  const statusText =
    pending.status === 'succeed'
      ? t('page.staking.portfolio.succeed')
      : pending.status === 'failed'
        ? t('page.staking.portfolio.failed')
        : t('page.staking.portfolio.pending');

  return (
    <div className="mx-auto flex h-[48px] w-[360px] items-center justify-between rounded-[8px] border-[0.5px] border-r-neutral-line bg-r-neutral-card1 px-[15.5px]">
      <div className="flex min-w-0 flex-auto items-center gap-8 overflow-hidden text-15 font-medium text-r-neutral-title1">
        {isProtocolToWallet ? protocol : tokenGroup}
        <span className="flex-none text-r-neutral-foot">&rarr;</span>
        {isProtocolToWallet ? tokenGroup : protocol}
      </div>
      <div
        className={clsx(
          'flex min-w-0 flex-none items-center gap-6 text-15 font-medium',
          pending.status === 'succeed'
            ? 'text-r-green-default'
            : pending.status === 'failed'
              ? 'text-rb-red-default'
              : 'text-r-orange-default'
        )}
      >
        {pending.status === 'succeed' ? (
          <SvgIcSuccess className={STATUS_ICON} />
        ) : pending.status === 'failed' ? (
          <SvgIcWarning className={STATUS_ICON} />
        ) : (
          <span
            className={clsx(
              STATUS_ICON,
              'animate-[spining_0.8s_linear_infinite] rounded-full border-[1.5px] border-r-orange-default border-r-transparent'
            )}
          />
        )}
        <span>{statusText}</span>
      </div>
    </div>
  );
};

const CARD = 'relative w-[368px] rounded-[16px] border-[0.5px] px-16 py-20';
const SUPPLIED_CARD =
  'border-r-blue-light1 bg-(image:--staking-position-card-bg)';
const CARD_TITLE = 'text-15 font-bold';
const CARD_ROWS = 'mt-16 flex flex-col gap-16';

const PortfolioCardSkeleton = () => {
  const { t } = useTranslation();

  return (
    <div className={cn(CARD, SUPPLIED_CARD)}>
      <div className={cn(CARD_TITLE, 'text-(--staking-section-title-color)')}>
        {t('page.staking.portfolio.supplied')}
      </div>
      <div className={CARD_ROWS}>
        <div className="h-20 w-[336px] rounded-[6px] bg-(--staking-skeleton-bg)" />
        <div className="h-20 w-[240px] rounded-[6px] bg-(--staking-skeleton-bg)" />
      </div>
    </div>
  );
};

interface CardAction {
  action: StakingAction;
  position?: StakingPositionItem;
  disabled?: boolean;
}

const PortfolioCard = ({
  variant,
  pool,
  rows,
  emptyText,
  rangeText,
  actions,
  accountReady,
  onAction,
}: {
  variant: 'supplied' | 'rewards';
  pool: StakingPool;
  rows: StakingPositionAsset[];
  emptyText: string;
  rangeText?: string;
  actions: CardAction[];
  accountReady: boolean;
  onAction: (action: StakingAction, position?: StakingPositionItem) => void;
}) => {
  const { t } = useTranslation();
  const rewards = variant === 'rewards';
  const CardIcon = rewards ? RewardsCardIcon : SuppliedCardIcon;

  return (
    <div
      className={cn(
        CARD,
        rewards
          ? 'border-(--staking-position-rewards-border) bg-(--staking-position-rewards-bg)'
          : SUPPLIED_CARD
      )}
    >
      <CardIcon
        className={clsx(
          'pointer-events-none absolute top-8 right-16 w-[40px]',
          rewards
            ? 'h-[40px] text-(--staking-position-rewards-title)'
            : 'h-[30px] text-r-blue-default'
        )}
      />
      <div className="flex flex-col items-start gap-8">
        <div
          className={clsx(
            CARD_TITLE,
            rewards
              ? 'text-(--staking-position-rewards-title)'
              : 'text-(--staking-section-title-color)'
          )}
        >
          {t(`page.staking.portfolio.${variant}`)}
        </div>
        {rangeText ? (
          <div className="inline-flex h-20 max-w-full items-center rounded-[4px] bg-r-neutral-bg2 px-4 py-2 text-12 font-normal whitespace-nowrap text-r-neutral-foot">
            {rangeText}
          </div>
        ) : null}
      </div>
      {rows.length ? (
        <div className={CARD_ROWS}>
          {rows.map((asset) => (
            <PortfolioAssetRow
              key={`${asset.token.chain_id || pool.chain_id}-${asset.token.id}`}
              asset={asset}
              pool={pool}
            />
          ))}
        </div>
      ) : (
        <div className="mt-16 text-13 leading-[20px] text-r-neutral-foot">
          {emptyText}
        </div>
      )}
      <div
        className={clsx('flex w-[336px] gap-10', rewards ? 'mt-16' : 'mt-32')}
      >
        {actions.map(({ action, position, disabled }) => (
          <button
            key={action}
            type="button"
            className="inline-flex h-[36px] flex-1 items-center justify-center rounded-[8px] border border-r-blue-default bg-transparent text-15 font-medium text-r-blue-default enabled:hover:bg-r-blue-light1 disabled:opacity-50"
            disabled={
              disabled || !accountReady || !getActionSupported(pool, action)
            }
            onClick={() => onAction(action, position)}
          >
            {t(`page.staking.actions.${action}`)}
          </button>
        ))}
      </div>
    </div>
  );
};

const formatPositionRangePercent = (value: BigNumber) => {
  if (!value.isFinite()) {
    return '';
  }

  const absValue = value.abs();
  const decimals = absValue.gte(100) ? 0 : absValue.gte(1) ? 1 : 2;
  const rounded = absValue
    .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
    .toFixed(decimals)
    .replace(/\.0+$/, '');

  const sign = value.gt(0) ? '+' : value.lt(0) ? '-' : '';
  return `${sign}${rounded}%`;
};

/** Percent from the current price to `sqrtPriceX96`'s price. */
const getPriceDistance = (sqrtPriceX96: bigint, currentSqrtPrice: BigNumber) =>
  new BigNumber(sqrtPriceX96.toString())
    .div(currentSqrtPrice)
    .pow(2)
    .minus(1)
    .multipliedBy(100);

/**
 * The range the deposit chose when this page minted the position, else the
 * range read from its ticks.
 */
const getPositionRange = (
  position: StakingPositionItem,
  range: StakingUniv3RangeBps | undefined
): [BigNumber, BigNumber] | undefined => {
  if (range) {
    return [
      new BigNumber(range.lowerBps).div(-100),
      new BigNumber(range.upperBps).div(100),
    ];
  }

  const raw = position.raw?.univ3;
  if (!raw) {
    return undefined;
  }
  try {
    const currentSqrtPrice = new BigNumber(
      raw.poolState.sqrtPriceX96.toString()
    );
    if (!currentSqrtPrice.isFinite() || currentSqrtPrice.lte(0)) {
      return undefined;
    }
    return [
      getPriceDistance(
        getSqrtRatioAtUniv3Tick(raw.tickLower),
        currentSqrtPrice
      ),
      getPriceDistance(
        getSqrtRatioAtUniv3Tick(raw.tickUpper),
        currentSqrtPrice
      ),
    ];
  } catch {
    return undefined;
  }
};

const getPositionRangeText = (
  position: StakingPositionItem,
  range: StakingUniv3RangeBps | undefined,
  t: TFunction
) => {
  const [lower, upper] = (getPositionRange(position, range) || []).map(
    formatPositionRangePercent
  );
  return lower && upper
    ? `${t('page.staking.portfolio.priceRange')}: ${lower}~${upper}`
    : '';
};

const PANEL = 'flex flex-col gap-20 px-16 pb-[41px]';

export const PortfolioTab = ({
  pool,
  accountReady,
  summary,
  loading,
  error,
  pendingActions,
  univ3PositionRanges,
  onAction,
}: {
  pool: StakingPool;
  accountReady: boolean;
  summary?: StakingPositionSummary;
  loading: boolean;
  error?: Error;
  pendingActions: StakingPendingAction[];
  univ3PositionRanges?: Record<string, StakingUniv3RangeBps | undefined>;
  onAction: (action: StakingAction, position?: StakingPositionItem) => void;
}) => {
  const { t } = useTranslation();

  if (loading && !summary && !pendingActions.length) {
    return (
      <div className={PANEL}>
        <PortfolioCardSkeleton />
      </div>
    );
  }

  const showPendingOnly =
    !hasStakingPortfolioData(summary) &&
    pendingActions.some((pending) => pending.status === 'pending');
  const cardProps = { pool, accountReady, onAction };
  const noSupplied = t('page.staking.portfolio.noSuppliedAssets');
  const firstPosition = summary?.positions[0];

  return (
    <div className={PANEL}>
      {pendingActions.map((pending) => (
        <PendingActionCard
          key={pending.id}
          pending={pending}
          pool={pool}
          summary={summary}
        />
      ))}
      {showPendingOnly ? null : pool.type === 'univ3' &&
        summary?.positions.length ? (
        // Each V3 position is an NFT with its own range and uncollected fees.
        summary.positions.map((position) => (
          <React.Fragment key={position.id}>
            <PortfolioCard
              {...cardProps}
              variant="supplied"
              rows={position.supplied}
              emptyText={noSupplied}
              rangeText={getPositionRangeText(
                position,
                univ3PositionRanges?.[position.id],
                t
              )}
              actions={[
                { action: 'deposit', position },
                {
                  action: 'withdraw',
                  position,
                  disabled: !position.supplied.length,
                },
              ]}
            />
            <PortfolioCard
              {...cardProps}
              variant="rewards"
              rows={position.rewards}
              emptyText={t('page.staking.portfolio.noRewards')}
              actions={[
                {
                  action: 'claim',
                  position,
                  disabled: !position.rewards.length,
                },
              ]}
            />
          </React.Fragment>
        ))
      ) : (
        <PortfolioCard
          {...cardProps}
          variant="supplied"
          rows={summary?.supplied || []}
          emptyText={
            error ? t('page.staking.error.failedLoadPosition') : noSupplied
          }
          actions={[
            { action: 'deposit', position: firstPosition },
            // A V3 pool with no position has nothing to withdraw.
            {
              action: 'withdraw',
              position: firstPosition,
              disabled: pool.type === 'univ3',
            },
          ]}
        />
      )}
    </div>
  );
};
