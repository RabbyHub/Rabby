import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistory, useLocation } from 'react-router-dom';

import { AuthenticationModal } from 'ui/component';
import { useRabbyDispatch, useRabbySelector } from 'ui/store';
import { useWallet } from 'ui/utils';
import './style.less';

import PendingApproval from './components/PendingApproval';

import { CurrentConnection } from './components/CurrentConnection';
import { DashboardHeader } from './components/DashboardHeader';
import { DashboardPanel } from './components/DashboardPanel';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { GasPriceBar } from './components/GasPriceBar';
import { CHAINS_ENUM, KEYRING_CLASS } from '@/constant';
import Settings from './components/Settings';
import { useMemoizedFn, useMount } from 'ahooks';
import { useEnterPassphraseModal } from '@/ui/hooks/useEnterPassphraseModal';
import {
  useGasAccountDiscovery,
  useGasAccountSign,
} from '@/ui/views/GasAccount/hooks';
import { StablecoinSwapPopup } from './components/StablecoinSwapPopup';
import { useAppVersionStore } from '@/ui/state/appVersion';
import {
  selectExtensionUpdateBanner,
  selectExtensionUpdateLevel,
  useExtensionUpdateStore,
} from '@/ui/state/extensionUpdate';
import { ExtensionUpdateBanner } from './components/ExtensionUpdateBanner';
import { FirstNoticeDialog } from './components/FirstNoticeDialog';
import { useExtensionVersionInfo } from '@/ui/hooks/useExtensionVersionInfo';
import { refreshBridgeHistoryTop10 } from '@/ui/views/Bridge/utils/historyCache';

const Dashboard = () => {
  const history = useHistory();
  const wallet = useWallet();
  const dispatch = useRabbyDispatch();
  const currentAccount = useCurrentAccount();
  const address = currentAccount?.address;
  useEffect(() => {
    if (!address) return;
    refreshBridgeHistoryTop10(wallet, address).catch(() => {
      // 预热失败，下次请求重试。
    });
  }, [address, wallet]);
  const { refreshDiscovery } = useGasAccountDiscovery({
    autoRefresh: false,
  });
  const { sig, accountId } = useGasAccountSign();
  const hasGasAccountSession = !!sig && !!accountId;

  const {
    firstNotice,
    updateContent,
    version,
    checkIfFirstLoginAsync,
    afterFirstLogin,
  } = useAppVersionStore();
  const locale = useRabbySelector((s) => s.preference.locale);
  const accountsDiscoveryKey = useRabbySelector((s) =>
    s.accountToDisplay.accountsList
      .map(
        (account) =>
          `${account.address.toLowerCase()}:${account.type}:${
            account.brandName || ''
          }`
      )
      .sort()
      .join('|')
  );

  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);

  const getCurrentAccount = async () => {
    const account = await dispatch.account.getCurrentAccountAsync();
    if (!account) {
      history.replace('/no-address');
      return;
    }
  };

  useMount(() => {
    getCurrentAccount();
  });

  useEffect(() => {
    if (currentAccount) {
      dispatch.gift.checkGiftEligibilityAsync({
        address: currentAccount.address,
        currentAccount,
      });
    }
  }, [currentAccount, dispatch.gift]);

  useEffect(() => {
    (async () => {
      await dispatch.addressManagement.getHilightedAddressesAsync();
      dispatch.accountToDisplay.getAllAccountsToDisplay();
      const pendingCount = await wallet.getPendingApprovalCount();
      setPendingApprovalCount(pendingCount);
      const hasAnyAccountClaimedGift = await wallet.getHasAnyAccountClaimedGift();
      dispatch.gift.setField({ hasClaimedGift: hasAnyAccountClaimedGift });
    })();
  }, [
    dispatch.accountToDisplay,
    dispatch.addressManagement,
    dispatch.gift,
    wallet,
  ]);

  // Discovery costs one gas account balance lookup per address. The dashboard
  // only consumes the two fields discovery derives for a logged-out wallet —
  // autoLoginAccount and pendingHardwareAccount — and both are forced to
  // undefined once a session exists, so with one the whole round is wasted. The
  // remaining field, accountsWithGasAccountBalance, is read by the GasAccount
  // page, which refreshes discovery on its own mount. Losing a session mid-flight
  // still rediscovers, from useGasAccountInfo's invalidateSession.
  useEffect(() => {
    if (!accountsDiscoveryKey || hasGasAccountSession) {
      return;
    }
    refreshDiscovery().catch((error) => {
      console.error(
        '[gasAccount] refresh discovery on account change failed',
        error
      );
    });
  }, [accountsDiscoveryKey, hasGasAccountSession, refreshDiscovery]);

  useMount(() => {
    void checkIfFirstLoginAsync(locale);
  });

  const { t } = useTranslation();
  const [
    currentConnectedSiteChain,
    setCurrentConnectedSiteChain,
  ] = useState<CHAINS_ENUM>(CHAINS_ENUM.ETH);

  const [settingVisible, setSettingVisible] = useState(false);
  const [updateClock, setUpdateClock] = useState(Date.now);
  const showUpdateBanner = useExtensionUpdateStore((s) =>
    selectExtensionUpdateBanner(s, updateClock)
  );
  const updateLevel = useExtensionUpdateStore(selectExtensionUpdateLevel);
  const dismissedUntil = useExtensionUpdateStore((s) => s.dismissedUntil);
  const dismissBanner = useExtensionUpdateStore((s) => s.dismissBanner);
  const revealSettingsCard = useExtensionUpdateStore(
    (s) => s.revealSettingsCard
  );
  const pendingVersion = useExtensionUpdateStore((s) => s.pendingVersion);
  useExtensionVersionInfo();
  useEffect(() => {
    setUpdateClock(Date.now());
    if (dismissedUntil <= Date.now()) return;
    const timer = setTimeout(
      () => setUpdateClock(Date.now()),
      Math.min(dismissedUntil - Date.now(), 2147483647)
    );
    return () => clearTimeout(timer);
  }, [dismissedUntil]);
  const [autoScrollToBiometric, setAutoScrollToBiometric] = useState(false);
  const toggleShowMoreSettings = useMemoizedFn(() => {
    setSettingVisible(!settingVisible);
  });

  const location = useLocation();
  const invokeEnterPassphrase = useEnterPassphraseModal('address');
  useMount(() => {
    const check = async () => {
      const cache = await wallet.getPageStateCache();
      if (
        cache?.path === location.pathname &&
        cache?.states?.action === 'open-settings'
      ) {
        wallet.clearPageStateCache();
        setAutoScrollToBiometric(true);
        setSettingVisible(true);
        return;
      }

      if (
        cache?.path === location.pathname &&
        cache?.states?.action === 'address-backup'
      ) {
        wallet.clearPageStateCache();
        const address = currentAccount?.address;
        if (!address) {
          return;
        }
        if (currentAccount?.type !== KEYRING_CLASS.MNEMONIC) {
          return;
        }
        const hasBackup = await wallet.checkSeedPhraseBackup(address);
        if (hasBackup) {
          return;
        }
        let data = '';

        await AuthenticationModal({
          confirmText: t('global.confirm'),
          cancelText: t('global.Cancel'),
          title: t('page.addressDetail.backup-seed-phrase'),
          validationHandler: async (password: string) => {
            await invokeEnterPassphrase(address);

            data = await wallet.getMnemonics(password, address);
          },
          onFinished() {
            history.push({
              pathname: '/settings/address-backup/mneonics',
              state: {
                data: data,
                goBack: true,
              },
            });
          },
          onCancel() {
            // do nothing
          },
          wallet,
        });
      }
    };
    check();
  });

  return (
    <>
      <div className="relative h-full overflow-hidden">
        <div className="dashboard h-full overflow-y-auto">
          <DashboardHeader onSettingClick={toggleShowMoreSettings} />
          <DashboardPanel onSettingClick={toggleShowMoreSettings} />
          <div className="px-[16px] pb-[13px]">
            <GasPriceBar
              currentConnectedSiteChain={currentConnectedSiteChain}
            />
            <CurrentConnection onChainChange={setCurrentConnectedSiteChain} />
          </div>
        </div>
        {/* The settings sheet and the pending-approval overlay cover it. */}
        <StablecoinSwapPopup
          paused={settingVisible || pendingApprovalCount > 0}
        />
        <ExtensionUpdateBanner
          key={`${pendingVersion}:${updateLevel}:${dismissedUntil}`}
          visible={showUpdateBanner && !settingVisible}
          closable={updateLevel === 3}
          onDismiss={dismissBanner}
          onCheck={() => {
            revealSettingsCard();
            setAutoScrollToBiometric(false);
            setSettingVisible(true);
          }}
        />
      </div>
      <FirstNoticeDialog
        visible={!!(firstNotice && updateContent)}
        version={version}
        updateContent={updateContent}
        onClose={afterFirstLogin}
      />

      {pendingApprovalCount > 0 && (
        <PendingApproval
          onRejectAll={() => {
            setPendingApprovalCount(0);
          }}
          count={pendingApprovalCount}
        />
      )}

      <Settings
        visible={settingVisible}
        onClose={toggleShowMoreSettings}
        autoScrollToBiometric={autoScrollToBiometric}
        onAutoScrollDone={() => {
          setAutoScrollToBiometric(false);
        }}
      />
    </>
  );
};

export default Dashboard;
