import clsx from 'clsx';
import React from 'react';
import IconUnknown from 'ui/assets/token-default.svg';
import { findChain } from '@/utils/chain';

interface ChainIconProps {
  chain?: string;
  className?: string;
  style?: React.CSSProperties;
}
const ChainIcon = ({ chain, className, style }: ChainIconProps) => {
  if (!chain) {
    return null;
  }
  const data = findChain({ serverId: chain });
  return (
    <img
      src={data?.logo || IconUnknown}
      alt=""
      className={clsx('rabby-chain-icon', className)}
      style={style}
    />
  );
};

export default ChainIcon;
