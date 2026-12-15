import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { initializeChainsStore } from '@/ui/state/chains';
import { setPerpsStoreWallet } from '@/ui/state/perps';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useRabbyDispatch } from '@/ui/store';
import { reportWebPageView } from '@/ui/utils/ga-event';
import { WalletProvider } from '@/ui/utils/WalletContext';
import type { WalletController } from '@/ui/utils/WalletContext';
import { wallet } from '@/ui/wallet';
import '@/ui/views/DesktopPerps/index.css';
import { AccountActions } from '@/ui/views/DesktopPerps/components/AccountActions';
import { PerpsActionModals } from '@/ui/views/DesktopPerps/components/PerpsActionModals';
import { PerpsSettingsDrawer } from '@/ui/views/DesktopPerps/components/PerpsSettingsDrawer';
import { usePerpsPopupNav } from '@/ui/views/DesktopPerps/hooks/usePerpsPopupNav';
import { usePerpsProInit } from '@/ui/views/DesktopPerps/hooks/usePerpsProInit';
import { OrderConfirmProvider } from '@/ui/views/DesktopPerps/modal/OrderConfirmProvider';
import { setPerpsLocalStorageKeyPrefix } from '@/ui/views/DesktopPerps/perpsLocalStorage';
import {
  PerpsViewOnlyContext,
  PerpsViewOnlyGuard,
} from '@/ui/views/DesktopPerps/viewOnly';
import { destroyBboSDK, destroyPerpsSDK } from '@/ui/views/Perps/sdkManager';
import { HeaderActions } from '../../layout/HeaderActions';
import { initializeWorkspacePerpsPreferences } from '../../state/perpsPreferences';
import { PerpsLayout } from './PerpsLayout';
import { createWorkspacePerpsWallet } from './perpsWallet';
import { useWorkspacePerpsAccount } from './useWorkspacePerpsAccount';

const perpsWallet = createWorkspacePerpsWallet(wallet);

// Set once for this page, before any Perps code reads them: the Perps store
// calls the workspace's wallet, and Perps' UI memory in localStorage gets its
// own keys.
setPerpsStoreWallet(perpsWallet);
setPerpsLocalStorageKeyPrefix('workspace:');

let chainsInitialized = false;

const Notice = ({ text }: { text: string }) => (
  <div className="flex h-full items-center justify-center p-24 text-14 text-r-neutral-foot">
    {text}
  </div>
);

/** Everything Perps needs while it is open for an address. */
const PerpsSession = () => {
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const { status, viewOnlyReason, retry } = useWorkspacePerpsAccount();
  usePerpsProInit(true, { accountManagedByCaller: true });
  const { actions, closeAllPerpsPopups } = usePerpsPopupNav();
  const [settingsVisible, setSettingsVisible] = useState(false);

  // An address that can't trade has no deposit, withdraw or swap; close any
  // that was open for the previous address.
  useEffect(() => {
    if (viewOnlyReason && actions.length) closeAllPerpsPopups();
  }, [viewOnlyReason, actions.length, closeAllPerpsPopups]);

  // Perps Pro's page-level styles, only while Perps is shown.
  useLayoutEffect(() => {
    document.documentElement.classList.add('perps-pro-theme');
    document.body.classList.add('perps-pro-page');
    return () => {
      document.documentElement.classList.remove('perps-pro-theme');
      document.body.classList.remove('perps-pro-page');
    };
  }, []);

  useEffect(() => {
    reportWebPageView('/workspace/perps');
  }, []);

  // Leaving the page or locking the wallet ends the session: subscriptions,
  // the account's data and the signer kept by the SDK.
  useEffect(
    () => () => {
      dispatch.perps.logout();
      dispatch.perps.resetProAccountInfo();
      // After the children's own cleanups, which still unsubscribe through
      // the SDK.
      setTimeout(() => {
        destroyPerpsSDK();
        destroyBboSDK();
      });
    },
    [dispatch]
  );

  return (
    <PerpsViewOnlyContext.Provider value={viewOnlyReason}>
      <OrderConfirmProvider>
        <div className="relative h-full">
          <PerpsLayout onOpenSettings={() => setSettingsVisible(true)} />

          {status === 'failed' ? (
            <div className="absolute top-[12px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-12 rounded-[8px] bg-rb-orange-light-1 px-12 py-8 text-13 text-rb-orange-default">
              {t('page.workspace.perps.setupFailed')}
              <button
                type="button"
                className="font-medium underline"
                onClick={retry}
              >
                {t('page.workspace.perps.retry')}
              </button>
            </div>
          ) : null}

          {/* Covers the page while the header's address is being set up, so
              nothing acts on the previous address. */}
          {status === 'binding' ? (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-r-neutral-bg-1/60 text-14 text-r-neutral-title-1">
              {t('page.workspace.perps.switching')}
            </div>
          ) : null}
        </div>

        <HeaderActions>
          <PerpsViewOnlyGuard>
            <AccountActions />
          </PerpsViewOnlyGuard>
        </HeaderActions>

        {viewOnlyReason ? null : <PerpsActionModals />}

        <PerpsSettingsDrawer
          visible={settingsVisible}
          onClose={() => setSettingsVisible(false)}
        />
      </OrderConfirmProvider>
    </PerpsViewOnlyContext.Provider>
  );
};

/**
 * Loads the workspace's Perps preferences (the first time, from the
 * extension's), then opens the session with the workspace's wallet.
 */
const PerpsPreparation = () => {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!chainsInitialized) {
      chainsInitialized = true;
      initializeChainsStore().catch((error) => {
        console.error('[workspace perps] chains failed', error);
      });
    }
    initializeWorkspacePerpsPreferences(wallet)
      .catch((error) => {
        // The defaults are used; nothing is written over the stored values
        // until the user changes one.
        console.error('[workspace perps] preferences failed', error);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const providerWallet = useMemo(
    () => (perpsWallet as unknown) as WalletController,
    []
  );

  if (!ready) return <Notice text={t('page.workspace.perps.loading')} />;
  return (
    <WalletProvider wallet={providerWallet}>
      <PerpsSession />
    </WalletProvider>
  );
};

const WorkspacePerpsPage = () => {
  const { t } = useTranslation();
  const unlocked = useWalletStatusStore(
    (state) => state.isInitialized && state.isBooted && state.isUnlocked
  );
  if (!unlocked) return <Notice text={t('page.workspace.perps.unlockHint')} />;
  return <PerpsPreparation />;
};

export default WorkspacePerpsPage;
