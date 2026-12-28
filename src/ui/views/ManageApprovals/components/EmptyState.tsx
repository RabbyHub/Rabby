import React from 'react';
import { RcIconFindCC } from '@/ui/assets/desktop/common';

export const EmptyState: React.FC<{ text: string }> = ({ text }) => {
  return (
    <div className="flex min-h-[300px] flex-col items-center justify-center gap-[12px] text-r-neutral-foot">
      <div className="flex flex-col gap-[8px] items-center justify-center">
        <RcIconFindCC viewBox="0 0 14 14" className="w-[36px] h-[36px]" />
        <div className="text-[13px] leading-[16px]">{text}</div>
      </div>
    </div>
  );
};
