import React from 'react';
import { useTranslation } from 'react-i18next';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { AddressMenu } from '../../components/AddressPicker/AddressMenu';
import { NetworkSwitcher } from '../../components/NetworkDialog/NetworkSwitcher';
import { Dapp } from './catalog';
import { useDappSite } from './useDappSite';

/**
 * The open site's address and network, in its tab row. Shown only while the
 * wallet is set up and unlocked, as the header's switcher is.
 */
export const SiteSwitch = ({ dapp, icon }: { dapp: Dapp; icon: string }) => {
  const unlocked = useWalletStatusStore(
    (state) => state.isInitialized && state.isBooted && state.isUnlocked
  );
  return unlocked ? <SiteSwitchControls dapp={dapp} icon={icon} /> : null;
};

const SiteSwitchControls = ({ dapp, icon }: { dapp: Dapp; icon: string }) => {
  const { t } = useTranslation();
  const { account, chainEnum, selectAccount, selectChain } = useDappSite({
    origin: new URL(dapp.embed).origin,
    name: dapp.name,
    icon,
  });
  if (!account) return null;

  return (
    <div
      role="group"
      aria-label={t('page.terminal.dapps.siteSwitch', { name: dapp.name })}
      className="flex min-w-0 shrink items-center gap-8"
    >
      <AddressMenu size="small" account={account} onSelect={selectAccount} />
      <NetworkSwitcher
        size="small"
        chainEnum={chainEnum}
        address={account.address}
        onSelect={selectChain}
      />
    </div>
  );
};
