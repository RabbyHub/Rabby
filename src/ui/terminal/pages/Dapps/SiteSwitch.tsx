import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { findChain } from '@/utils/chain';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import { AddressMenu } from '../../components/AddressMenu';
import { NetworkDialog } from '../../components/NetworkDialog';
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
  const [networkOpen, setNetworkOpen] = useState(false);
  const networkRef = useRef<HTMLButtonElement>(null);

  if (!account) return null;

  // A custom testnet the page has not loaded is shown by its enum.
  const chain = findChain({ enum: chainEnum });
  const chainName = chain?.name ?? chainEnum;
  const closeNetwork = () => {
    setNetworkOpen(false);
    networkRef.current?.focus();
  };

  return (
    <div
      role="group"
      aria-label={t('page.terminal.dapps.siteSwitch', { name: dapp.name })}
      className="flex min-w-0 shrink items-center gap-8"
    >
      <AddressMenu account={account} onSelect={selectAccount} />
      <button
        ref={networkRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={networkOpen}
        aria-label={t('page.terminal.network.trigger', { name: chainName })}
        title={chainName}
        onClick={() => setNetworkOpen(true)}
        className="group flex h-[36px] max-w-[180px] min-w-0 shrink-0 items-center gap-6 rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small px-8 hover:border-term-line-card-sm aria-expanded:border-term-line-card-sm"
      >
        {chain ? (
          <img
            src={chain.logo}
            alt=""
            className="h-16 w-16 shrink-0 rounded-[4px] object-contain"
          />
        ) : null}
        <span className="min-w-0 truncate text-term-body-14 font-bold text-term-text-body">
          {chainName}
        </span>
        <img
          src={IconChevron}
          alt=""
          className="h-[14px] w-[14px] shrink-0 rotate-90"
        />
      </button>
      {networkOpen ? (
        <NetworkDialog
          value={chainEnum}
          address={account.address}
          onSelect={(picked) => {
            closeNetwork();
            selectChain(picked);
          }}
          onClose={closeNetwork}
        />
      ) : null}
    </div>
  );
};
