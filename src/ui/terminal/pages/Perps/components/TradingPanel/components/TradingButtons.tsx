import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/ui/utils/cn';
import { OrderSide } from '../../../types';
import { Spinner } from '../../modals/controls';
import { usePerpsTradingGate } from '../hooks/usePerpsTradingGate';

export const primary =
  'flex h-[40px] w-full cursor-pointer items-center justify-center gap-8 rounded-term-element bg-term-brand-default text-term-body-14 font-bold text-term-title-1 disabled:cursor-not-allowed disabled:opacity-50';
function Gate({
  error,
  orderSide,
  children,
}: {
  error?: string;
  orderSide?: OrderSide;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const {
    isLogin,
    hasPermission,
    needDepositFirst,
    needEnableTrading,
    needSwapStableCoin,
    quoteAsset,
    openSwapForCurrentQuote,
    handleActionApproveStatus,
    openPerpsPopup,
  } = usePerpsTradingGate({ orderSide });
  const [loading, setLoading] = useState(false);
  const label = (key: string) => t('page.perpsPro.tradingPanel.' + key);
  const warning = !hasPermission
    ? label('notAvailableInRegion')
    : !isLogin
    ? 'Read only · Select a software account to trade'
    : needDepositFirst
    ? label('addFundsToGetStarted')
    : needEnableTrading
    ? null
    : needSwapStableCoin
    ? t('page.perps.PerpsSpotSwap.swapBeforeTrading', { quoteAsset })
    : error;
  const action = needDepositFirst
    ? { label: label('deposit'), click: () => openPerpsPopup('deposit') }
    : needEnableTrading
    ? {
        label: label('enableTrading'),
        click: () => {
          setLoading(true);
          void handleActionApproveStatus()
            .catch(() => undefined)
            .finally(() => setLoading(false));
        },
      }
    : needSwapStableCoin
    ? { label: label('swapStableCoins'), click: openSwapForCurrentQuote }
    : null;
  return (
    <div className="flex flex-col gap-12">
      {warning && (
        <div
          role="alert"
          className="rounded-term-element bg-term-orange-bg-1 px-12 py-8 text-term-caption-1 text-term-orange-default"
        >
          {warning}
        </div>
      )}
      {hasPermission &&
        isLogin &&
        (action ? (
          <button
            type="button"
            className={primary}
            disabled={loading}
            onClick={action.click}
          >
            {loading && <Spinner />}
            {action.label}
          </button>
        ) : (
          children
        ))}
    </div>
  );
}
function SideButton({
  onClick,
  loading,
  disabled,
  buy,
  children,
}: {
  onClick: () => void;
  loading: boolean;
  disabled: boolean;
  buy: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn(
        primary,
        'min-w-0 flex-auto',
        buy
          ? 'bg-term-green-4 enabled:hover:bg-term-green-default'
          : 'bg-term-red-4 enabled:hover:bg-term-red-default'
      )}
      disabled={disabled || loading}
      onClick={onClick}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}
interface TradingButtonsProps {
  onBuyClick: () => void;
  onSellClick: () => void;
  buyLoading: boolean;
  sellLoading: boolean;
  buyDisabled: boolean;
  sellDisabled: boolean;
  buyError?: string;
  sellError?: string;
}

interface TradingButtonProps {
  loading: boolean;
  onClick: () => void;
  disabled: boolean;
  error?: string;
  isValid: boolean;
  orderSide: OrderSide;
  titleText: string;
}

export function TradingButtons(p: TradingButtonsProps) {
  const { t } = useTranslation();
  return (
    <Gate error={p.buyError || p.sellError}>
      <div className="flex gap-6">
        <SideButton
          buy
          onClick={p.onBuyClick}
          loading={p.buyLoading}
          disabled={p.buyDisabled}
        >
          {t('page.perpsPro.tradingPanel.buyLong')}
        </SideButton>
        <SideButton
          buy={false}
          onClick={p.onSellClick}
          loading={p.sellLoading}
          disabled={p.sellDisabled}
        >
          {t('page.perpsPro.tradingPanel.sellShort')}
        </SideButton>
      </div>
    </Gate>
  );
}
export function TradingButton(p: TradingButtonProps) {
  return (
    <Gate error={p.error} orderSide={p.orderSide}>
      <SideButton
        buy={p.orderSide === OrderSide.BUY}
        onClick={p.onClick}
        disabled={p.disabled || !p.isValid}
        loading={p.loading}
      >
        {p.titleText}
      </SideButton>
    </Gate>
  );
}
