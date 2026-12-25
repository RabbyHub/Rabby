import type { StakingPositionSummary } from '../hooks/useStakingPositionSummary';
import { getPositiveAssets } from './pendingResolution';

/** Whether the account has any position, supplied amount or reward. */
export const hasStakingPortfolioData = (summary?: StakingPositionSummary) =>
  !!summary &&
  (summary.positions.length > 0 ||
    getPositiveAssets(summary.supplied).length > 0 ||
    getPositiveAssets(summary.rewards).length > 0);

export const shouldShowStakingPortfolio = ({
  backendIsHolding,
  hasActivePendingAction,
  hasPortfolioData,
  positionSummaryLoaded,
  positionSummaryError,
}: {
  backendIsHolding: boolean;
  hasActivePendingAction: boolean;
  hasPortfolioData: boolean;
  positionSummaryLoaded: boolean;
  positionSummaryError: boolean;
}) => {
  const hasConfirmedEmptySummary =
    positionSummaryLoaded && !positionSummaryError && !hasPortfolioData;

  return (
    hasActivePendingAction ||
    hasPortfolioData ||
    (backendIsHolding && !hasConfirmedEmptySummary)
  );
};
