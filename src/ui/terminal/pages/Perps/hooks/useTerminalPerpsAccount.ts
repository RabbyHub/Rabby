import { useTerminalPerpsStore } from '../store';
import { formatUserAvailableBalance } from '../utils';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';

export function useTerminalPerpsAccount() {
  const spot = useTerminalPerpsStore((s) => s.spotState);
  const clearing = useTerminalPerpsStore((s) => s.clearinghouseState);
  const mode = useTerminalPerpsStore((s) => s.userAbstraction);
  const isUnifiedAccount = mode === 'unifiedAccount';
  const isPortfolioMargin = mode === 'portfolioMargin';
  const spotBalancesMap = spot.balancesMap;
  const availableBalance = formatUserAvailableBalance(mode, spot, clearing);
  const getAvailableByAsset = (asset: PerpsQuoteAsset) => {
    if (isPortfolioMargin && asset === 'USDC') return availableBalance;
    if (isUnifiedAccount || isPortfolioMargin)
      return Number(
        spotBalancesMap[asset === 'USDT' ? 'USDT0' : asset]?.available ?? 0
      );
    return asset === 'USDC' ? availableBalance : 0;
  };
  const unrealizedPnl =
    clearing?.assetPositions.reduce(
      (sum, { position }) => sum + Number(position.unrealizedPnl),
      0
    ) ?? 0;
  const maintenanceMargin = Number(clearing?.crossMaintenanceMarginUsed ?? 0);
  const accountEquity = isPortfolioMargin
    ? availableBalance
    : isUnifiedAccount
    ? Number(spot.accountValue)
    : Number(clearing?.marginSummary.accountValue ?? 0);
  const marginBalance =
    isUnifiedAccount || isPortfolioMargin
      ? accountEquity
      : Number(clearing?.crossMarginSummary.accountValue ?? 0);
  const crossMarginRatio = isPortfolioMargin
    ? Number(spot.portfolioMarginRatio ?? 0)
    : marginBalance > 0
    ? maintenanceMargin / marginBalance
    : 0;
  return {
    availableBalance,
    isUnifiedAccount,
    isPortfolioMargin,
    spotBalancesMap,
    getAvailableByAsset,
    crossMarginRatio,
    maintenanceMargin,
    marginBalance,
    accountEquity,
    unrealizedPnl,
  };
}
