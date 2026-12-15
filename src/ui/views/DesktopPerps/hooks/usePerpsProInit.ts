import { useEffect, useRef } from 'react';
import { useHistory, useLocation } from 'react-router-dom';
import { useSearchParams } from '@/ui/hooks/useSearchParams';
import { usePerpsDefaultAccount } from '../../Perps/hooks/usePerpsDefaultAccount';
import {
  getPerpsSDK,
  applyPerpsSigner,
  isSelfSignPerpsAccount,
  initPerpsAgentAccount,
} from '../../Perps/sdkManager';
import { useRabbyDispatch, useRabbySelector } from '@/ui/store';
import { useWallet } from '@/ui/utils';
import {
  usePerpsProState,
  getPerpsProApproveFlowVersion,
  consumePerpsProExplicitLogin,
} from './usePerpsProState';
import { checkSelfSignBuilderFee } from '../../Perps/utils';
import { preloadSound } from '@/ui/utils/sound';
import { useRequest } from 'ahooks';

export const usePerpsProInit = (
  isActive = true,
  {
    accountManagedByCaller = false,
  }: {
    /**
     * The caller chooses the Perps account and logs it in (the workspace page
     * follows its header's address). Skips picking a default account and the
     * initial login below; the rest of the setup is shared.
     */
    accountManagedByCaller?: boolean;
  } = {}
) => {
  usePerpsDefaultAccount({
    isPro: true,
    disabled: accountManagedByCaller,
  });

  const { ensureLoginApproveSign } = usePerpsProState();

  const selectedCoin = useRabbySelector((state) => state.perps.selectedCoin);
  const currentPerpsAccount = useRabbySelector(
    (state) => state.perps.currentPerpsAccount
  );
  const isInitialized = useRabbySelector((state) => state.perps.isInitialized);
  const dispatch = useRabbyDispatch();
  const wallet = useWallet();
  const history = useHistory();
  const location = useLocation();

  const { coin: urlCoin } = useSearchParams();

  // Init persisted settings + coin (URL coin > persisted coin)
  useEffect(() => {
    dispatch.perps.initQuoteUnit(undefined);
    dispatch.perps.initFavoritedCoins(undefined);
    dispatch.perps.initTpslModePreferences(undefined);
    dispatch.perps.initTpslIntroShown(undefined);
    dispatch.perps.initMarketSlippage(undefined);
    dispatch.perps.initSoundEnabled(undefined);
    dispatch.perps.initSkipMarketCloseConfirm(undefined);
    dispatch.perps.initOrderConfirmations(undefined);
    dispatch.perps.initShowPopularTradings(undefined);
    if (urlCoin) {
      dispatch.perps.updateSelectedCoin(urlCoin);
    } else {
      dispatch.perps.initSelectedCoin(undefined);
    }
  }, []);

  // URL coin changed -> sync to redux
  const prevUrlCoin = useRef(urlCoin);
  useEffect(() => {
    if (!isActive) return;
    if (prevUrlCoin.current === urlCoin) return;
    prevUrlCoin.current = urlCoin;
    if (urlCoin && urlCoin !== selectedCoin) {
      dispatch.perps.updateSelectedCoin(urlCoin);
    }
  }, [urlCoin, isActive]);

  // selectedCoin changed -> sync to URL
  const prevSelectedCoin = useRef(selectedCoin);
  useEffect(() => {
    if (!isActive) return;
    if (prevSelectedCoin.current === selectedCoin) return;
    prevSelectedCoin.current = selectedCoin;
    if (selectedCoin && selectedCoin !== urlCoin) {
      const searchParams = new URLSearchParams(location.search);
      searchParams.set('coin', selectedCoin);
      history.replace({
        pathname: location.pathname,
        search: searchParams.toString(),
      });
    }
  }, [selectedCoin, isActive]);

  useEffect(() => {
    preloadSound('/sounds/order-filled.mp3');
  }, []);

  useEffect(() => {
    const sdk = getPerpsSDK();
    const { unsubscribe } = sdk.ws.subscribeToActiveAssetCtx(
      selectedCoin,
      (data) => {
        dispatch.perps.setWsActiveAssetCtx(data);
      }
    );
    return () => {
      unsubscribe();
    };
  }, [selectedCoin, dispatch.perps]);

  useEffect(() => {
    if (!selectedCoin || !currentPerpsAccount?.address) {
      return;
    }

    const sdk = getPerpsSDK();
    const { unsubscribe } = sdk.ws.subscribeToActiveAssetData(
      selectedCoin,
      currentPerpsAccount?.address,
      (data) => {
        dispatch.perps.setWsActiveAssetData(data);
      }
    );
    return () => {
      unsubscribe();
    };
  }, [selectedCoin, currentPerpsAccount?.address, dispatch.perps]);

  const lang = useRabbySelector((state) => state.preference.locale);

  const { data: tokenDetail } = useRequest(
    async () => {
      const res = await wallet.openapi.getPerpTokenDetail({
        name: selectedCoin,
        lang,
      });
      dispatch.perps.patchState({ selectedTokenDetail: res });
      return res;
    },
    { refreshDeps: [selectedCoin, lang] }
  );

  useEffect(() => {
    if (isInitialized || accountManagedByCaller) {
      return;
    }

    let cancelled = false;
    const flowVersion = getPerpsProApproveFlowVersion();
    const isStale = () =>
      cancelled || flowVersion !== getPerpsProApproveFlowVersion();

    const initIsLogin = async () => {
      try {
        const initAccount = currentPerpsAccount;
        if (!initAccount) {
          return false;
        }
        // If explicit login() already initialized this account (e.g. account
        // switch before initial marketData resolved), don't re-run agent init
        // or ensureLoginApproveSign — just finish marketData + initialized.
        if (consumePerpsProExplicitLogin(initAccount.address)) {
          await dispatch.perps.fetchMarketData(undefined);
          if (!cancelled) {
            dispatch.perps.setInitialized(true);
          }
          return true;
        }
        // self-sign passive init: install externalSign, log in, mark builder-fee
        // status. No signing — signs lazily on the first user action.
        if (isSelfSignPerpsAccount(initAccount.type)) {
          await applyPerpsSigner(initAccount, wallet);
          if (isStale()) return false;
          await dispatch.perps.loginPerpsAccount({
            account: initAccount,
            isPro: true,
          });
          if (isStale()) return false;
          checkSelfSignBuilderFee();
          await dispatch.perps.fetchMarketData(undefined);
          if (!cancelled) {
            dispatch.perps.setInitialized(true);
          }
          return true;
        }
        const {
          vault,
          agentAddress,
        } = await wallet.getOrCreatePerpsAgentWallet(initAccount.address);
        if (isStale()) return false;
        // 开始恢复登录态
        initPerpsAgentAccount(initAccount.address, vault, agentAddress);
        await dispatch.perps.loginPerpsAccount({
          account: initAccount,
          isPro: true,
        });
        if (isStale()) return false;

        await Promise.all([
          ensureLoginApproveSign(initAccount, agentAddress),
          dispatch.perps.fetchMarketData(undefined),
        ]);

        if (!cancelled) {
          dispatch.perps.setInitialized(true);
        }
        return true;
      } catch (error) {
        console.error('Failed to init Perps state:', error);
      }
    };

    initIsLogin();

    return () => {
      cancelled = true;
    };
  }, [
    wallet,
    dispatch,
    isInitialized,
    accountManagedByCaller,
    currentPerpsAccount?.address,
    currentPerpsAccount?.type,
  ]);
};
