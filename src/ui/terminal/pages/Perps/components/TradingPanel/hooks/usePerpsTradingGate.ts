import { useMemo } from 'react';
import { SWAP_REQUIRED_QUOTE_ASSETS } from '@/constant/perps';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { useTerminalPerpsStore as store } from '../../../store';
import { useTerminalPerpsAccount } from '../../../hooks/useTerminalPerpsAccount';
import { useTerminalPerpsState } from '../../../hooks/useTerminalPerpsState';
import { usePerpsNav } from '../../../hooks/useTerminalPerpsModalNav';
import { terminalPerpsToast } from '../../PerpsToast';
import { OrderSide } from '../../../types';
export const usePerpsTradingGate = ({
  orderSide,
}: { orderSide?: OrderSide } = {}) => {
  const { openPerpsPopup } = usePerpsNav();
  const clearinghouseState = store((s) => s.clearinghouseState);
  const wsActiveAssetData = store((s) => s.wsActiveAssetData);
  const quoteAsset: PerpsQuoteAsset = store(
    (s) =>
      (s.marketDataMap[s.selectedCoin]?.quoteAsset ?? 'USDC') as PerpsQuoteAsset
  );
  const isLogin = store((s) => s.isLogin);
  const needApproveBuilderFee = store((s) => s.needApproveBuilderFee);
  const hasPermission = store((s) => s.hasPermission);
  const reduceOnly = store((s) => s.reduceOnly);
  const {
    accountEquity: accountValue,
    isUnifiedAccount,
    isPortfolioMargin,
    spotBalancesMap,
  } = useTerminalPerpsAccount();
  const { ensureLoginApproveSign } = useTerminalPerpsState();
  const needEnableTrading = isLogin && needApproveBuilderFee;
  const handleActionApproveStatus = async () => {
    try {
      if (!store.getState().hasPermission && !store.getState().reduceOnly)
        throw new Error('Trading unavailable');
      await ensureLoginApproveSign();
    } catch (e) {
      terminalPerpsToast.error(e);
      throw e;
    }
  };
  const currentAssetBalance =
    isUnifiedAccount || isPortfolioMargin
      ? Number(
          spotBalancesMap[quoteAsset === 'USDT' ? 'USDT0' : quoteAsset]
            ?.available || 0
        )
      : 0;

  const needDepositFirst = useMemo(() => {
    if (!clearinghouseState || accountValue !== 0) return false;
    const buyAvailable = Number(wsActiveAssetData?.availableToTrade[0] || 0);
    const sellAvailable = Number(wsActiveAssetData?.availableToTrade[1] || 0);
    if (orderSide === OrderSide.BUY) return buyAvailable === 0;
    if (orderSide === OrderSide.SELL) return sellAvailable === 0;
    return buyAvailable === 0 && sellAvailable === 0;
  }, [
    clearinghouseState,
    accountValue,
    wsActiveAssetData?.availableToTrade,
    orderSide,
  ]);

  const needSwapStableCoin = useMemo(() => {
    return (
      SWAP_REQUIRED_QUOTE_ASSETS.includes(quoteAsset) &&
      currentAssetBalance < 0.1
    );
  }, [quoteAsset, currentAssetBalance]);

  /**
   * Open the swap popup pre-targeted at the current market's quote, locked so
   * the user must complete USDC → quoteAsset. For non-unified accounts this
   * chains through enable-unified first.
   */
  const openSwapForCurrentQuote = () => {
    const target = quoteAsset === 'USDC' ? undefined : quoteAsset;
    if (!isUnifiedAccount) {
      openPerpsPopup('enable-unified', {
        next: 'swap',
        target,
        disableSwitch: true,
      });
    } else {
      openPerpsPopup('swap', { target, disableSwitch: true });
    }
  };

  return {
    hasPermission: hasPermission || reduceOnly,
    isLogin,
    quoteAsset,
    currentAssetBalance,
    needDepositFirst: needDepositFirst && !reduceOnly,
    needEnableTrading,
    needSwapStableCoin: needSwapStableCoin && !reduceOnly,
    isUnifiedAccount,
    openSwapForCurrentQuote,
    handleActionApproveStatus,
    openPerpsPopup,
  };
};
