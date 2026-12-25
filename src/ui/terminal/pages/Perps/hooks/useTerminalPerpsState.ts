import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Abstraction, UserAbstraction } from '@rabby-wallet/hyperliquid-sdk';
import {
  PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  PERPS_BUILD_FEE,
  PERPS_REFERENCE_CODE,
} from '@/constant/perps';
import { useWallet } from '@/ui/utils';
import { useTerminalPerpsStore as store } from '../store';
import {
  assertCurrentSDK,
  getTerminalPerpsSDK,
  signPreparedAction,
} from '../sdk';
import type { Account } from '../types';
import { getErrorMessage } from '../utils';
import { terminalPerpsToast as toast } from '../components/PerpsToast';

const ACCOUNT_TYPE_LABEL_KEY: Partial<Record<UserAbstraction, string>> = {
  [UserAbstraction.UNIFIED_ACCOUNT]:
    'page.perpsPro.settings.accountTypeOption.unifiedAccountShortLabel',
  [UserAbstraction.DISABLED]:
    'page.perpsPro.settings.accountTypeOption.manualLabel',
  [UserAbstraction.PORTFOLIO_MARGIN]:
    'page.perpsPro.settings.accountTypeOption.portfolioMarginLabel',
};

export function getTradingSession() {
  const { currentAccount: account, isLogin } = store.getState();
  if (!account || !isLogin)
    throw new Error('Select a software account to trade');
  const sdk = getTerminalPerpsSDK();
  const exchange = sdk.exchange;
  if (!exchange) throw new Error('Perps exchange unavailable');
  return { account, sdk, exchange };
}

export function assertExchangeResult(result: unknown) {
  if (
    !result ||
    typeof result !== 'object' ||
    !('status' in result) ||
    result.status !== 'ok'
  ) {
    throw new Error(
      result && typeof result === 'object' && 'response' in result
        ? getErrorMessage(result.response, 'Unconfirmed Hyperliquid action')
        : 'Unconfirmed Hyperliquid action'
    );
  }
}

const approvals = new WeakMap<
  ReturnType<typeof getTerminalPerpsSDK>,
  Promise<void>
>();
export function useTerminalPerpsState() {
  const wallet = useWallet();
  const { t } = useTranslation();
  const currentAccount = store((s) => s.currentAccount);
  const isLogin = store((s) => s.isLogin);
  const login = useCallback(
    async (account?: Account, persist = true) => {
      store.getState().switchAccount(wallet, account);
      const sdk = getTerminalPerpsSDK();
      try {
        if (persist) await wallet.setPerpsCurrentAccount(account ?? null, true);
        assertCurrentSDK(sdk);
        await store.getState().fetchMarketData(wallet);
        assertCurrentSDK(sdk);
        store.getState().subscribeUserData();
        await store.getState().fetchUserData();
      } catch (error) {
        if (store.getState().currentAccount === account)
          store.setState({ error: getErrorMessage(error) });
        throw error;
      }
    },
    [wallet]
  );

  const handleActionApproveStatus = async () => {
    const { account, sdk } = getTradingSession();
    const max = await sdk.info.getMaxBuilderFee(
      PERPS_BUILD_FEE_RECEIVE_ADDRESS,
      account.address
    );
    assertCurrentSDK(sdk);
    if (!Number.isFinite(max)) throw new Error('Missing builder fee status');
    store.setState({ needApproveBuilderFee: max < PERPS_BUILD_FEE });
    return max >= PERPS_BUILD_FEE;
  };

  const ensureLoginApproveSign = async () => {
    const { account, sdk, exchange } = getTradingSession();
    if (!store.getState().needApproveBuilderFee) return;
    const pending = approvals.get(sdk);
    if (pending) return pending;
    const approve = async () => {
      if (await handleActionApproveStatus()) return;
      const role = await sdk.info.getUserRole(account.address);
      assertCurrentSDK(sdk);
      if (role.role === 'missing') throw new Error('Deposit before trading');
      const action = exchange.prepareApproveBuilderFee({
        builder: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
        maxFee: PERPS_BUILD_FEE / 1000 + '%',
      });
      const signed = await signPreparedAction(wallet, account, sdk, action);
      assertCurrentSDK(sdk);
      assertExchangeResult(await exchange.sendApproveBuilderFee(signed));
      assertCurrentSDK(sdk);
      store.setState({ needApproveBuilderFee: false });
      void exchange
        .agentSetAbstraction(Abstraction.UNIFIED_ACCOUNT)
        .then(() => store.getState().fetchUserData())
        .catch(() => undefined);
      void exchange.setReferrer(PERPS_REFERENCE_CODE).catch(() => undefined);
    };
    const task = approve().finally(() => approvals.delete(sdk));
    approvals.set(sdk, task);
    return task;
  };

  const handleSetUserAbstraction = async (abstraction: UserAbstraction) => {
    try {
      const { account, sdk, exchange } = getTradingSession();
      const action = exchange.prepareUserSetAbstraction({
        user: account.address,
        abstraction,
      });
      const signed = await signPreparedAction(wallet, account, sdk, action);
      assertCurrentSDK(sdk);
      assertExchangeResult(await exchange.sendUserSetAbstraction(signed));
      assertCurrentSDK(sdk);
      await store.getState().refreshUserAbstractionAndSpot();
      const labelKey =
        ACCOUNT_TYPE_LABEL_KEY[abstraction] ||
        'page.perpsPro.settings.accountTypeOption.manualLabel';
      toast.success({
        title: t('page.perps.toast.success'),
        description: t('page.perpsPro.settings.accountTypeSwitchSuccess', {
          type: t(labelKey),
        }),
      });
      return true;
    } catch (error) {
      toast.error({
        title: t('page.perpsPro.settings.accountTypeSwitchFailed'),
        description: getErrorMessage(error),
      });
      throw error;
    }
  };
  return {
    currentAccount,
    isLogin,
    login,
    switchAccount: login,
    ensureLoginApproveSign,
    handleActionApproveStatus,
    handleSetUserAbstraction,
  };
}
