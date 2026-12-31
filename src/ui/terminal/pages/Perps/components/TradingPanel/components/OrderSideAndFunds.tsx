import { ReactComponent as Plus } from '@/ui/assets/desktop/common/plus-cc.svg';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { splitNumberByStep } from '@/ui/utils';
import BigNumber from 'bignumber.js';
import { ReactComponent as RcIconSwitchCC } from '@/ui/assets/perps/IconSwitchCC.svg';
import { usePerpsTradingGate } from '../hooks/usePerpsTradingGate';

interface AvailableFundsProps {
  availableBalance: number;
  quoteAsset?: string;
}

export const OrderSideAndFunds: React.FC<AvailableFundsProps> = ({
  availableBalance,
  quoteAsset,
}) => {
  const { t } = useTranslation();
  const {
    hasPermission,
    isLogin,
    needDepositFirst,
    needEnableTrading,
    openSwapForCurrentQuote,
    handleActionApproveStatus,
    openPerpsPopup,
  } = usePerpsTradingGate();

  const currentNeedSwap = quoteAsset !== 'USDC';

  const showSwapIcon = !needDepositFirst && currentNeedSwap;

  const handleClick = async () => {
    if (needDepositFirst) {
      openPerpsPopup('deposit');
      return;
    }
    if (currentNeedSwap) {
      if (needEnableTrading) {
        try {
          await handleActionApproveStatus();
        } catch {
          // handleActionApproveStatus already reports failures.
          return;
        }
      }
      openSwapForCurrentQuote();
      return;
    }
    openPerpsPopup('deposit');
  };

  return (
    <div className="flex items-center justify-between">
      <span className="text-term-text-foot text-term-caption-1">
        {t('page.perpsPro.tradingPanel.availableFunds')}
      </span>
      <button
        className="group text-term-text-body text-term-caption-1 flex items-center gap-[4px] cursor-pointer"
        disabled={!hasPermission || !isLogin}
        onClick={handleClick}
      >
        {splitNumberByStep(
          new BigNumber(availableBalance).toFixed(2, BigNumber.ROUND_DOWN)
        )}{' '}
        {quoteAsset || 'USDC'}
        {showSwapIcon ? (
          /* Quote needs a swap and user has none of it — surface the swap entry. */
          <RcIconSwitchCC className="text-term-text-foot" />
        ) : (
          <span
            aria-hidden="true"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-[2px] bg-term-brand-default text-term-title-1 group-hover:brightness-110"
          >
            <Plus viewBox="0 0 20 20" className="h-12 w-12" />
          </span>
        )}
      </button>
    </div>
  );
};
