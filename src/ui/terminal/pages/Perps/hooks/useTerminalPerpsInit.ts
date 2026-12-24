import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useWallet, isSameAddress } from '@/ui/utils';
import { usePreferenceStore } from '@/ui/state/preference';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useAccountToDisplayStore } from '@/ui/state/accountToDisplay';
import { frameBatch, useTerminalPerpsStore as store } from '../store';
import { getTerminalPerpsSDK } from '../sdk';
import { getErrorMessage, isSelfSignAccount } from '../utils';
import { useTerminalPerpsState } from './useTerminalPerpsState';

export function useTerminalPerpsInit(isActive = true) {
  const wallet = useWallet();
  const { login, currentAccount } = useTerminalPerpsState();
  const lang = usePreferenceStore((s) => s.locale);
  const unlocked = useWalletStatusStore((s) => s.isUnlocked);
  const accounts = useAccountToDisplayStore((s) => s.accountsList);
  const selectedCoin = store((s) => s.selectedCoin);
  const initialized = store((s) => s.isInitialized);
  const [params, setParams] = useSearchParams();
  const urlCoin = params.get('coin');
  const latestUrl = useRef(urlCoin);
  const active = isActive && unlocked;
  useEffect(() => {
    latestUrl.current = urlCoin;
    if (active && urlCoin) store.getState().selectCoin(urlCoin);
  }, [active, urlCoin]);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    const init = async () => {
      if (!useAccountToDisplayStore.getState().accountsList.length)
        await useAccountToDisplayStore.getState().getAllAccountsToDisplay();
      if (disposed) return;
      const [saved, last] = await Promise.all([
        wallet.getPerpsCurrentAccount(),
        wallet.getPerpsLastUsedAccount(),
        store
          .getState()
          .loadPreferences(wallet, latestUrl.current ?? undefined),
      ]);
      if (disposed) return;
      const list = useAccountToDisplayStore.getState().accountsList;
      const account =
        [saved, last].find(
          (a) =>
            a &&
            list.some(
              (b) => a.type === b.type && isSameAddress(a.address, b.address)
            )
        ) ||
        list.find((a) => isSelfSignAccount(a.type)) ||
        list[0];
      if (latestUrl.current) store.getState().selectCoin(latestUrl.current);
      await login(account, false);
    };
    void init().catch((error) => {
      if (!disposed) store.setState({ error: getErrorMessage(error) });
    });
    return () => {
      disposed = true;
      store.getState().dispose();
    };
  }, [active, wallet, login]);

  useEffect(() => {
    if (!active || !initialized) return;
    if (
      currentAccount &&
      !accounts.some(
        (a) =>
          isSameAddress(a.address, currentAccount.address) &&
          a.type === currentAccount.type
      )
    ) {
      void login(undefined, false).catch(() => undefined);
      return;
    }
    if (store.getState().selectedCoin !== selectedCoin) return;
    if (selectedCoin !== urlCoin) {
      const next = new URLSearchParams(params);
      next.set('coin', selectedCoin);
      setParams(next, { replace: true });
      void wallet
        .setPerpsSelectedCoin(selectedCoin)
        .catch((error) => store.setState({ error: getErrorMessage(error) }));
    }
  }, [
    active,
    initialized,
    currentAccount,
    accounts,
    login,
    selectedCoin,
    urlCoin,
    params,
    setParams,
    wallet,
  ]);

  useEffect(() => {
    if (!active || !initialized || !selectedCoin) return;
    const coin = selectedCoin;
    const { ws } = getTerminalPerpsSDK();
    const batch = frameBatch((patch) => {
      const state = store.getState();
      if (
        state.selectedCoin === coin &&
        state.currentAccount === currentAccount
      )
        store.setState(patch);
    });
    const ctx = ws.subscribeToActiveAssetCtx(coin, (data) => {
      if (data.coin === coin) batch.push(() => ({ wsActiveAssetCtx: data }));
    });
    const user =
      currentAccount &&
      ws.subscribeToActiveAssetData(coin, currentAccount.address, (data) => {
        if (
          data.coin === coin &&
          isSameAddress(data.user, currentAccount.address)
        )
          batch.push(() => ({ wsActiveAssetData: data }));
      });
    void wallet.openapi.getPerpTokenDetail({ name: coin, lang }).then(
      (selectedTokenDetail) => batch.push(() => ({ selectedTokenDetail })),
      () => batch.push(() => ({ selectedTokenDetail: undefined }))
    );
    return () => {
      batch.dispose();
      ctx.unsubscribe();
      user?.unsubscribe();
    };
  }, [active, initialized, selectedCoin, currentAccount, wallet, lang]);
}
