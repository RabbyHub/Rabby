import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useNavigate, useLocation } from 'react-router';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { EVENTS, KEYRING_TYPE } from '@/constant';
import { useRequest } from 'ahooks';
import { useEventBusListener } from '@/ui/hooks/useEventBusListener';
import { RcIconSpinCC } from '@/ui/assets/desktop/profile';
import React from 'react';
import { useTransactionsStore } from '@/ui/state/transactions';
import { ignoreCancelledError } from '@/ui/utils/cancelledRequest';

export const DesktopPending = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const currentAccount = useCurrentAccount();
  const isGnosis = currentAccount?.type === KEYRING_TYPE.GnosisKeyring;
  const getPendingTxCountAsync = useTransactionsStore(
    (state) => state.getPendingTxCountAsync
  );

  const { data: pendingTxCount, runAsync } = useRequest(
    async () => {
      if (!currentAccount?.address || isGnosis) {
        return;
      }
      return getPendingTxCountAsync(currentAccount.address);
    },
    {
      refreshDeps: [currentAccount?.address, isGnosis],
      refreshOnWindowFocus: true,
      pollingInterval: 30_000,
    }
  );

  useEventBusListener(EVENTS.TX_SUBMITTING, () => {
    setTimeout(() => {
      runAsync().catch(ignoreCancelledError);
    }, 800);
  });
  useEventBusListener(EVENTS.RELOAD_TX, () => {
    runAsync().catch(ignoreCancelledError);
  });

  if (isGnosis || !pendingTxCount) {
    return null;
  }
  return (
    <>
      <div
        className={clsx(
          'min-w-[112px] h-[32px] px-[10px] rounded-[8px]',
          'flex items-center justify-center gap-[8px] cursor-pointer',
          'text-[14px] font-semibold text-r-orange-default',
          'bg-rb-orange-light-1',
          className
        )}
        onClick={() => {
          navigate(location.pathname + '?action=activities', { replace: true });
        }}
      >
        <RcIconSpinCC className="w-[16px] h-[16px] animate-spin" />
        <div>{t('page.desktopProfile.button.pending', { pendingTxCount })}</div>
      </div>
    </>
  );
};
