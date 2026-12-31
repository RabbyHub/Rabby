/* eslint "react-hooks/exhaustive-deps": ["error"] */
/* eslint-enable react-hooks/exhaustive-deps */
import { CHAINS_ENUM } from '@/types/chain';
import { Chain } from 'background/service/openapi';
import clsx from 'clsx';
import React, { useEffect } from 'react';
import {
  SelectChainItem,
  SelectChainItemProps,
  TDisableCheckChainFn,
} from './SelectChainItem';
import { useCustomRPCStore } from '@/ui/state/customRPC';

export type SelectChainListProps = {
  className?: string;
  data: Chain[];
  value?: CHAINS_ENUM;
  onChange?: (value: CHAINS_ENUM) => void;
  onStarChange?: (v: CHAINS_ENUM, value: boolean) => void;
  pinned: CHAINS_ENUM[];
  supportChains?: CHAINS_ENUM[];
  disabledTips?: SelectChainItemProps['disabledTips'];
  disableChainCheck?: TDisableCheckChainFn;
  showRPCStatus?: boolean;
};

export const SelectChainList = (props: SelectChainListProps) => {
  const {
    data,
    className,
    value,
    onChange,
    onStarChange,
    pinned,
    supportChains,
    disabledTips,
    disableChainCheck,
    showRPCStatus = false,
  } = props;
  const getAllRPC = useCustomRPCStore((state) => state.getAllRPC);

  useEffect(() => {
    if (!showRPCStatus) return;
    void getAllRPC();
  }, [getAllRPC, showRPCStatus]);

  if (data?.length <= 0) {
    return null;
  }
  return (
    <div className={clsx('select-chain-list', className)}>
      {data.map((item) => {
        return (
          <SelectChainItem
            key={item.id}
            data={item}
            value={value}
            onStarChange={(v) => {
              onStarChange?.(item.enum, v);
            }}
            stared={!!pinned.find((chain) => chain === item.enum)}
            onChange={onChange}
            disabled={
              supportChains ? !supportChains.includes(item.enum) : false
            }
            disabledTips={disabledTips}
            disableChainCheck={disableChainCheck}
            showRPCStatus={showRPCStatus}
          ></SelectChainItem>
        );
      })}
    </div>
  );
};
