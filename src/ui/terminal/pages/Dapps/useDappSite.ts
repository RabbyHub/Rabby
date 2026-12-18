import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn, useRequest } from 'ahooks';
import { message } from 'antd';
import type { ConnectedSite } from '@/background/service/permission';
import type { Account } from '@/background/service/preference';
import { CHAINS_ENUM } from '@/types/chain';
import type { Chain } from '@/types/chain';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { usePreferenceStore } from '@/ui/state/preference';
import { useRabbyDispatch } from '@/ui/store';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { wallet } from '@/ui/wallet';
import { isSameAccount } from '@/utils/account';

/**
 * How often the site's record is read again while the page is visible. The
 * background sends no event when a site connects or its network changes,
 * and the site does both from its frame, out of this page's sight.
 */
const SITE_POLL_MS = 2000;

/**
 * The address and network a framed site gets from Rabby, and the means to
 * change them, as the popup's current-connection bar does.
 *
 * Its address follows the "dapp account" setting. Off, every site uses the
 * wallet's address, so choosing one switches the wallet's. On, each site
 * keeps its own, stored in its record.
 *
 * A site that has never connected has no record yet and gets Ethereum.
 * Choosing for it writes a record that is not connected, as the popup's dapp
 * search does for a favorite: Rabby's Connect dialog then suggests that
 * network (and, with dapp accounts on, that address) when the site asks.
 */
export const useDappSite = ({
  origin,
  name,
  icon,
}: {
  origin: string;
  name: string;
  icon: string;
}) => {
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const currentAccount = useCurrentAccount();
  const dappAccount = usePreferenceStore(
    (state) => !!state.isEnabledDappAccount
  );

  // The header's switcher, which does this elsewhere, is not on this page.
  useSyncCurrentAccount();
  useEffect(() => {
    dispatch.account.getCurrentAccountAsync();
  }, [dispatch.account]);

  // Undefined until read; null for a site with no record.
  const { data: site, mutate, refresh } = useRequest(
    async () => {
      const [record] = await Promise.all([
        wallet.getSite(origin),
        // The setting may be changed in the popup meanwhile.
        usePreferenceStore.getState().getPreference('isEnabledDappAccount'),
      ]);
      return record ?? null;
    },
    {
      refreshDeps: [origin],
      pollingInterval: SITE_POLL_MS,
      pollingWhenHidden: false,
    }
  );

  const account = dappAccount && site?.account ? site.account : currentAccount;
  const chainEnum = site?.chain ?? CHAINS_ENUM.ETH;

  const newRecord = (chain: CHAINS_ENUM): ConnectedSite => ({
    origin,
    name,
    icon,
    chain,
    isConnected: false,
    isSigned: false,
    isTop: false,
  });

  // A switch is a session boundary: a request the site made for the old
  // address or network must not be approved for the new one. As when the
  // wallet's address changes, every pending request is rejected.
  const endPendingRequests = async () => {
    if (await wallet.getApproval()) await wallet.rejectAllApprovals();
  };

  const selectAccount = useMemoizedFn(async (picked: Account) => {
    try {
      if (!dappAccount) {
        if (currentAccount && isSameAccount(picked, currentAccount)) return;
        // The background rejects any pending approval when it changes.
        await dispatch.account.changeAccountAsync(picked);
        return;
      }
      if (account && isSameAccount(picked, account)) return;
      const record = site ?? newRecord(chainEnum);
      mutate({ ...record, account: picked });
      await endPendingRequests();
      if (!site) await wallet.setSite(record);
      await wallet.setSiteAccount({ origin, account: picked });
    } catch (error) {
      console.error('[terminal] failed to switch the site address', error);
    }
    refresh();
  });

  const selectChain = useMemoizedFn(async (picked: Chain) => {
    if (picked.enum === chainEnum) return;
    const next = { ...(site ?? newRecord(picked.enum)), chain: picked.enum };
    mutate(next);
    try {
      await endPendingRequests();
      // Tells a connected site of the change (chainChanged).
      await wallet.setSite(next);
      if (
        (await wallet.getCustomRpcByChain(picked.enum)) &&
        !(await wallet.pingCustomRPC(picked.enum))
      ) {
        message.error(t('page.dashboard.recentConnection.rpcUnavailable'));
      }
    } catch (error) {
      console.error('[terminal] failed to switch the site network', error);
    }
    refresh();
  });

  return {
    /** Unset until the site's record has been read, or while no address. */
    account: site === undefined ? undefined : account,
    chainEnum,
    selectAccount,
    selectChain,
  };
};
