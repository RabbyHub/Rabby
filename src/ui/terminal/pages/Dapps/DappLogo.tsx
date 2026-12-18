import React, { useMemo } from 'react';
import { useRequest } from 'ahooks';
import FallbackSiteLogo from '@/ui/component/FallbackSiteLogo';
import { useWallet } from '@/ui/utils/WalletContext';
import { cn } from '@/ui/utils/cn';
import { DAPPS, Dapp, dappHost } from './catalog';

/**
 * Logo URLs of the catalog's sites, by host, from Rabby's dapp info (the same
 * source as the popup's dapp search). Fetched once for the whole catalog.
 */
export const useDappLogos = () => {
  const wallet = useWallet();
  const { data } = useRequest(
    () => wallet.openapi.getDappsInfo({ ids: DAPPS.map(dappHost) }),
    { cacheKey: 'terminal-dapp-logos', staleTime: 60 * 60 * 1000 }
  );
  return useMemo(
    () => new Map((data ?? []).map((info) => [info.id, info.logo_url ?? ''])),
    [data]
  );
};

/** A site's logo; a colored initial while it loads or when there is none. */
export const DappLogo = ({
  dapp,
  logos,
  size,
  className,
}: {
  dapp: Dapp;
  logos: Map<string, string>;
  size: number;
  className?: string;
}) => (
  <FallbackSiteLogo
    url={logos.get(dappHost(dapp)) ?? ''}
    origin={new URL(dapp.embed).origin}
    width={`${size}px`}
    className={cn('shrink-0', className)}
  />
);
