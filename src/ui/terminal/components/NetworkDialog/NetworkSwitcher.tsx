import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Chain } from '@/types/chain';
import { findChain } from '@/utils/chain';
import { cn } from '@/ui/utils/cn';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import { NetworkDialog } from './index';

export function NetworkSwitcher({
  chainEnum,
  address,
  disabled,
  size = 'default',
  className,
  allowedChains,
  onSelect,
}: {
  chainEnum: Chain['enum'];
  address?: string;
  disabled?: boolean;
  /** `small` is the 28px button of a toolbar, such as a website's tab row. */
  size?: 'default' | 'small';
  className?: string;
  allowedChains?: readonly Chain['enum'][];
  onSelect: (chain: Chain) => void;
}) {
  const { t } = useTranslation();
  const small = size === 'small';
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
        className={cn(
          'group flex max-w-[min(180px,100%)] min-w-0 shrink-0 items-center border border-solid bg-term-card-bg-small disabled:opacity-50',
          small
            ? 'h-28 gap-4 rounded-[6px] border-term-line-card-sm px-[5px] enabled:hover:border-term-brand-disable aria-expanded:border-term-brand-disable'
            : 'h-[36px] gap-6 rounded-term-element border-term-card-bg-small px-8 enabled:hover:border-term-line-card-sm aria-expanded:border-term-line-card-sm',
          className
        )}
      >
        {chain?.logo && failedLogo !== chain.logo ? (
          <img
            src={chain.logo}
            onError={() => setFailedLogo(chain.logo)}
            alt=""
            className={cn(
              'shrink-0 rounded-[4px] object-contain',
              small ? 'h-14 w-14' : 'h-16 w-16'
            )}
          />
        ) : null}
        <span
          className={cn(
            'min-w-0 truncate text-term-text-body',
            small
              ? 'text-term-caption-1 font-medium'
              : 'text-term-body-14 font-bold'
          )}
        >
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
          allowedChains={allowedChains}
          address={address}
          onSelect={onSelect}
          onClose={closeNetwork}
        />
      ) : null}
    </>
  );
}
