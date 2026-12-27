import React, { useContext, useMemo, useState } from 'react';
import BigNumber from 'bignumber.js';
import { useTranslation } from 'react-i18next';
import { TokenWithChain } from '@/ui/component';
import { cn } from '@/ui/utils/cn';
import { ReactComponent as RcIconTransferCC } from '@/ui/assets/perps/IconTransferCC.svg';
import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import { ARB_USDC_TOKEN_ITEM, getSpotBalanceKey } from '../../fundingConstants';
import { useTerminalPerpsStore as store } from '../../store';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { useTerminalPerpsDepositWithdraw } from '../../hooks/useTerminalPerpsDepositWithdraw';
import { terminalPerpsToast as toast } from '../PerpsToast';
import { ThousandsNativeInput } from '../ThousandsNativeInput';
import { DismissLock } from './PerpsDialog';
import { ReadOnly, Spinner } from './controls';

export function TransferToPerpsModal() {
  const { t } = useTranslation();
  const { closePerpsPopup } = usePerpsNav();
  const { transferToPerps } = useTerminalPerpsDepositWithdraw();
  const spotBalancesMap = store((s) => s.spotState.balancesMap);
  const isLogin = store((s) => s.isLogin);
  const lock = useContext(DismissLock);

  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const spotUsdc = spotBalancesMap[getSpotBalanceKey('USDC')];
  const balanceBN = useMemo(() => new BigNumber(spotUsdc?.available || 0), [
    spotUsdc?.available,
  ]);
  const amountBN = useMemo(() => new BigNumber(amount || 0), [amount]);

  const errorMessage = useMemo(() => {
    if (!amount) return '';
    if (!amountBN.isFinite() || amountBN.lte(0)) {
      return t('page.perps.PerpsTransferToPerps.invalidAmount');
    }
    if (amountBN.gt(balanceBN)) {
      return t('page.perps.PerpsTransferToPerps.insufficientBalance');
    }
    return '';
  }, [amount, amountBN, balanceBN, t]);

  const canSubmit = isLogin && !errorMessage && amountBN.gt(0) && !submitting;

  const handlePercent = (pct: number) => {
    if (balanceBN.lte(0) || submitting) return;
    const v = balanceBN
      .times(pct)
      .decimalPlaces(2, BigNumber.ROUND_DOWN)
      .toFixed();
    setAmount(v);
  };

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    lock?.(true);
    try {
      await transferToPerps(amountBN.toFixed());
      toast.success(t('page.terminal.perps.transferSubmitted'));
      closePerpsPopup();
    } catch (error) {
      toast.error(error);
    } finally {
      lock?.(false);
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex h-[540px] max-h-[calc(100dvh-40px)] flex-col overflow-hidden bg-term-bg-1 font-term text-term-body-14 text-term-title-1">
      <div className="flex flex-1 flex-col overflow-y-auto px-20 pt-16 pb-20">
        <div className="relative mb-20 flex items-center justify-center">
          <h3 className="m-0 text-term-subtitle-18 font-medium text-term-title-1">
            {t('page.perps.PerpsTransferToPerps.title')}
          </h3>
          <button
            type="button"
            aria-label={t('global.closeButton')}
            disabled={submitting}
            onClick={closePerpsPopup}
            className="absolute right-0 flex cursor-pointer items-center justify-center border-0 bg-transparent p-4 text-term-text-body hover:text-term-title-1 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RcIconCloseCC viewBox="0 0 20 20" className="shrink-0 h-16 w-16" />
          </button>
        </div>

        {!isLogin && (
          <div className="mb-12">
            <ReadOnly />
          </div>
        )}

        <div className="mb-8 text-term-caption-2 text-term-title-1">
          {t('page.perps.PerpsTransferToPerps.title')}
        </div>
        <div className="relative mb-16 rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large px-16 py-14">
          <div className="mb-12 flex items-center">
            <span className="w-40 text-term-caption-2 text-term-text-foot">
              {t('page.perps.PerpsTransferToPerps.from')}
            </span>
            <span className="text-term-body-14 font-medium text-term-title-1">
              {t('page.perps.PerpsTransferToPerps.spot')}
            </span>
          </div>
          <div className="flex items-center">
            <span className="w-40 text-term-caption-2 text-term-text-foot">
              {t('page.perps.PerpsTransferToPerps.to')}
            </span>
            <span className="text-term-body-14 font-medium text-term-title-1">
              {t('page.perps.PerpsTransferToPerps.perps')}
            </span>
          </div>
          <RcIconTransferCC className="absolute right-16 top-1/2 -translate-y-1/2 text-term-text-foot" />
        </div>

        <div className="mb-8 flex items-center justify-between">
          <span className="text-term-caption-2 text-term-title-1">
            {t('page.perps.PerpsTransferToPerps.amount')}
          </span>
          <span className="text-term-caption-2 text-term-text-foot">
            {t('page.perps.PerpsTransferToPerps.balance')}:{' '}
            {balanceBN.toFixed(2, BigNumber.ROUND_DOWN)} USDC
          </span>
        </div>

        <div className="mb-16 rounded-term-card border border-solid border-term-line-card-sm bg-term-card-bg-input px-16 py-14">
          <div className="flex items-center gap-8">
            <ThousandsNativeInput
              aria-label="Amount"
              inputMode="decimal"
              value={amount}
              disabled={submitting}
              placeholder="0"
              onChange={(e) => {
                const v = e.target.value;
                if (/^\d*\.?\d*$/.test(v)) setAmount(v);
              }}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-term-data-28 font-medium text-term-title-1 outline-none placeholder:text-term-text-info"
            />
            <div className="inline-flex h-[42px] shrink-0 items-center justify-center gap-6 rounded-term-element border border-solid border-term-line bg-term-card-bg-small px-12 text-term-body-16 font-medium text-term-title-1">
              <TokenWithChain
                token={ARB_USDC_TOKEN_ITEM}
                hideChainIcon
                hideConer
                width="24px"
                height="24px"
              />
              <span>USDC</span>
            </div>
          </div>
        </div>

        <div className="mb-16 flex gap-8">
          {[0.25, 0.5, 0.75, 1].map((p) => (
            <button
              key={p}
              type="button"
              disabled={submitting}
              onClick={() => handlePercent(p)}
              className={cn(
                'h-[36px] flex-1 cursor-pointer rounded-term-element border border-solid border-transparent bg-term-card-bg-large text-term-caption-2 font-medium text-term-text-foot',
                'hover:border-term-brand-default hover:text-term-brand-default',
                'disabled:cursor-not-allowed disabled:opacity-50'
              )}
            >
              {p === 1
                ? t('page.perps.PerpsTransferToPerps.max')
                : `${p * 100}%`}
            </button>
          ))}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="text-term-caption-2 text-term-red-default"
          >
            {errorMessage}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-solid border-term-line px-20 py-16">
        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
          className={cn(
            'flex h-[44px] w-full cursor-pointer items-center justify-center gap-8 rounded-term-element border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90',
            'disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40'
          )}
        >
          {submitting && <Spinner />}
          {t('page.perps.PerpsTransferToPerps.submit')}
        </button>
      </div>
    </div>
  );
}
