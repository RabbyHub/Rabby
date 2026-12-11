import { EcologyNavBar } from '@/ui/component/Ecology/EcologyNavBar';
import React, { useMemo } from 'react';
import { useParams } from 'react-router';
import { EcoChainMap } from './constants';

export const Ecology = () => {
  const { chainId } = useParams() as { chainId: string };

  const chain = useMemo(() => EcoChainMap[chainId], [chainId]);

  return (
    <div
      className="bg-r-neutral-bg2 h-full"
      style={{
        fontFamily: "'Lato', sans-serif",
      }}
    >
      <EcologyNavBar
        className={`sticky top-0 w-full ${chain.navBarClassName}`}
        chainId={+chainId}
      />
      {chain.entry && <chain.entry />}
    </div>
  );
};
