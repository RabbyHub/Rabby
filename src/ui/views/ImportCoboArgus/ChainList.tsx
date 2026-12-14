import { CHAINS_ENUM, COBO_ARGUS_SUPPORT_CHAINS } from '@/constant';
import { ChainItem } from './ChainItem';
import React from 'react';
import { findChainByEnum } from '@/utils/chain';

interface Props {
  onChecked: (chain: CHAINS_ENUM | string) => void;
  checked?: CHAINS_ENUM | string;
}

export const ChainList: React.FC<Props> = ({ onChecked, checked }) => {
  return (
    <div className="space-y-8">
      {COBO_ARGUS_SUPPORT_CHAINS.map((chainEnum) => {
        const chain = findChainByEnum(chainEnum);
        if (!chain) return null;
        return (
          <ChainItem
            checked={checked === chainEnum}
            onChecked={() => onChecked(chainEnum)}
            key={chainEnum}
            chain={chain}
          />
        );
      })}
    </div>
  );
};
