import React, { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UserAbstraction } from '@rabby-wallet/hyperliquid-sdk';
import { cn } from '@/ui/utils/cn';
import { usePerpsNav } from '../../hooks/useTerminalPerpsModalNav';
import { useTerminalPerpsState } from '../../hooks/useTerminalPerpsState';
import { getErrorMessage } from '../../utils';
import { DismissLock } from './PerpsDialog';
import { ReadOnly, Spinner } from './controls';

export function EnableUnifiedAccountModal() {
  const { t } = useTranslation();
  const { next, advancePerpsPopup, closePerpsPopup } = usePerpsNav();
  const { isLogin, handleSetUserAbstraction } = useTerminalPerpsState();
  const lock = useContext(DismissLock);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleConfirm() {
    if (loading || !isLogin) return;
    setLoading(true);
    setError('');
    lock?.(true);
    try {
      await handleSetUserAbstraction(UserAbstraction.UNIFIED_ACCOUNT);
      if (next) advancePerpsPopup();
      else closePerpsPopup();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      lock?.(false);
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-12 p-20 font-term text-term-body-14 text-term-title-1">
      <h2 className="m-0 text-center text-term-title-20 font-medium text-term-title-1">
        {t('page.perps.EnableUnifiedAccount.title')}
      </h2>

      {!isLogin && <ReadOnly />}

      <p className="m-0 text-term-body-14 leading-[20px] text-term-text-body">
        {t('page.perps.EnableUnifiedAccount.desc')}
      </p>

      <p className="mt-12 mb-24 text-term-body-14 leading-[20px] font-medium text-term-title-1">
        {'💡'}
        {t('page.perps.EnableUnifiedAccount.importantTips')}
      </p>

      {error && (
        <p
          role="alert"
          className="m-0 text-term-caption-2 text-term-red-default"
        >
          {error}
        </p>
      )}

      <div className="grid w-full grid-cols-2 gap-12">
        <button
          type="button"
          disabled={loading}
          onClick={closePerpsPopup}
          className={cn(
            'h-[44px] cursor-pointer rounded-term-element border border-solid border-term-brand-4 bg-transparent text-term-body-14 font-medium text-term-brand-default hover:bg-term-brand-1',
            'disabled:cursor-not-allowed disabled:border-term-brand-disable disabled:text-term-brand-disable'
          )}
        >
          {t('page.perps.EnableUnifiedAccount.cancel')}
        </button>
        <button
          type="button"
          disabled={loading || !isLogin}
          onClick={() => void handleConfirm()}
          className={cn(
            'flex h-[44px] cursor-pointer items-center justify-center gap-8 rounded-term-element border-0 bg-term-brand-default text-term-body-14 font-bold text-term-title-1 hover:opacity-90',
            'disabled:cursor-not-allowed disabled:bg-term-brand-disable disabled:text-term-title-1/40'
          )}
        >
          {loading && <Spinner />}
          {t('page.perps.EnableUnifiedAccount.enable')}
        </button>
      </div>
    </div>
  );
}
