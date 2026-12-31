import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import type { ConnectedSite } from '@/background/service/permission';
import { wallet } from '@/ui/wallet';

// Call after ending requests for the old network. setSite also broadcasts
// chainChanged to this origin, as in the popup's current connection bar.
export function useSetDappNetwork() {
  const { t } = useTranslation();
  return async (site: ConnectedSite) => {
    await wallet.setSite(site);
    if (
      (await wallet.getCustomRpcByChain(site.chain)) &&
      !(await wallet.pingCustomRPC(site.chain))
    ) {
      message.error(t('page.dashboard.recentConnection.rpcUnavailable'));
    }
  };
}
