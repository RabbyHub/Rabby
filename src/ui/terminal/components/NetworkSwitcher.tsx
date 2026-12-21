import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Chain } from '@/types/chain';
import { findChain } from '@/utils/chain';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import { NetworkDialog } from './NetworkDialog';

export function NetworkSwitcher({
  chainEnum,
  address,
  disabled,
  onSelect,
}: {
  chainEnum: Chain['enum'];
  address?: string;
  disabled?: boolean;
  onSelect: (chain: Chain) => void;
}) {
  const { t } = useTranslation();
  const [networkOpen, setNetworkOpen] = useState(false);
  const [failedLogo, setFailedLogo] = useState<string>();
  const networkRef = useRef<HTMLButtonElement>(null);

  // A custom testnet the page has not loaded is shown by its enum.
  const chain = findChain({ enum: chainEnum });
  const chainName = chain?.name || chainEnum || '—';
  const closeNetwork = () => {
    setNetworkOpen(false);
    networkRef.current?.focus();
  };

  return (
    <>
      <button
        ref={networkRef}
        disabled={disabled}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={networkOpen}
        aria-label={t('page.terminal.network.trigger', { name: chainName })}
        title={chainName}
        onClick={() => setNetworkOpen(true)}
        className="group flex h-[36px] max-w-[min(180px,100%)] min-w-0 shrink-0 items-center gap-6 rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small px-8 enabled:hover:border-term-line-card-sm disabled:opacity-50 aria-expanded:border-term-line-card-sm"
      >
        {chain?.logo && failedLogo !== chain.logo ? (
          <img
            src={chain.logo}
            onError={() => setFailedLogo(chain.logo)}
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
          address={address}
          onSelect={onSelect}
          onClose={closeNetwork}
        />
      ) : null}
    </>
  );
}
