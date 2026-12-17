import React from 'react';
import BigNumber from 'bignumber.js';
import clsx from 'clsx';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { getSqrtRatioAtUniv3Tick } from '@rabby-wallet/staking-sdk';

import { SvgIcSuccess, SvgIcWarning } from '@/ui/assets';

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
import {
  getPendingActionDisplayTokens,
  getPositiveAssets,
} from '../utils/pendingResolution';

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
  <div className="staking-position-row">
    <div className="staking-position-row-main">
      <TokenLogos
        tokens={[asset.token]}
        chainServerId={asset.token.chain_id || pool.chain_id}
        size="mini"
      />
      <span className="staking-position-row-amount">
        {formatStakingAmount(asset.amount)}
      </span>
      <span className="truncate">{asset.token.symbol || asset.token.id}</span>
    </div>
    <span className="staking-position-row-value">
      {formatStakingUsd(asset.usdValue)}
    </span>
  </div>
);

const PendingTokenIcon = ({
  token,
}: {
  token: StakingPositionAsset['token'];
}) => (
  <span className="staking-pending-token-icon">
    {token.logo_url ? (
      <img src={token.logo_url} alt={token.symbol || token.id} />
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
    <span className="staking-pending-token-group">
      {visibleTokens.map((token, index) => (
        <React.Fragment key={`${token.chain_id || ''}-${token.id}-${index}`}>
          {index > 0 ? <span className="staking-pending-plus">+</span> : null}
          <span className="staking-pending-token">
            <PendingTokenIcon token={token} />
            <span>{token.symbol || token.id}</span>
          </span>
        </React.Fragment>
      ))}
    </span>
  );
};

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
    <div className="staking-pending-card">
      <div className="staking-pending-flow">
        {isProtocolToWallet ? protocol : tokenGroup}
        <span className="staking-pending-arrow">&rarr;</span>
        {isProtocolToWallet ? tokenGroup : protocol}
      </div>
      <div className={clsx('staking-pending-status', `is-${pending.status}`)}>
        {pending.status === 'succeed' ? (
          <SvgIcSuccess className="staking-pending-status-icon" />
        ) : pending.status === 'failed' ? (
          <SvgIcWarning className="staking-pending-status-icon" />
        ) : (
          <span className="staking-pending-spinner" />
        )}
        <span>{statusText}</span>
      </div>
    </div>
  );
};

const PortfolioCardSkeleton = () => {
  const { t } = useTranslation();

  return (
    <div className="staking-position-card">
      <div className="staking-position-title">
        {t('page.staking.portfolio.supplied')}
      </div>
      <div className="staking-position-rows">
        <div className="staking-position-skeleton-row" />
        <div className="staking-position-skeleton-row is-short" />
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
  const CardIcon = variant === 'rewards' ? RewardsCardIcon : SuppliedCardIcon;

  return (
    <div className={clsx('staking-position-card', `is-${variant}`)}>
      <CardIcon
        className={clsx('staking-position-card-icon', `is-${variant}`)}
      />
      <div className="staking-position-heading">
        <div className="staking-position-title">
          {t(`page.staking.portfolio.${variant}`)}
        </div>
        {rangeText ? (
          <div className="staking-position-range">{rangeText}</div>
        ) : null}
      </div>
      {rows.length ? (
        <div className="staking-position-rows">
          {rows.map((asset) => (
            <PortfolioAssetRow
              key={`${asset.token.chain_id || pool.chain_id}-${asset.token.id}`}
              asset={asset}
              pool={pool}
            />
          ))}
        </div>
      ) : (
        <div className="staking-position-empty">{emptyText}</div>
      )}
      <div className="staking-position-actions">
        {actions.map(({ action, position, disabled }) => (
          <button
            key={action}
            type="button"
            className="staking-inline-action"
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
  univ3PositionRanges?: Record<string, StakingUniv3RangeBps>;
  onAction: (action: StakingAction, position?: StakingPositionItem) => void;
}) => {
  const { t } = useTranslation();

  if (loading && !summary && !pendingActions.length) {
    return (
      <div className="staking-position-panel">
        <PortfolioCardSkeleton />
      </div>
    );
  }

  const hasPortfolioContent =
    !!summary &&
    (summary.positions.length > 0 ||
      getPositiveAssets(summary.supplied).length > 0 ||
      getPositiveAssets(summary.rewards).length > 0);
  const showPendingOnly =
    !hasPortfolioContent &&
    pendingActions.some((pending) => pending.status === 'pending');
  const cardProps = { pool, accountReady, onAction };
  const noSupplied = t('page.staking.portfolio.noSuppliedAssets');
  const firstPosition = summary?.positions[0];

  return (
    <div className="staking-position-panel">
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
