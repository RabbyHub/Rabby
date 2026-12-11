import { Skeleton } from 'antd';
import React from 'react';

const TokenItemSkeleton: React.FC = () => {
  return (
    <div className="flex justify-between bg-r-neutral-card-1 rounded-[8px] items-center py-10 pl-12 pr-16 h-[60px]">
      <div className="gap-x-12 flex items-center">
        <Skeleton.Input
          active
          classNames={{
            root: 'rounded-full w-[32px] h-[32px] bg-r-neutral-card-2',
            content: 'rounded-full w-[32px] h-[32px] bg-r-neutral-card-2',
          }}
        />
        <div className="gap-y-4 flex flex-col">
          <Skeleton.Input
            active
            classNames={{
              root: 'bg-r-neutral-card-2 rounded-[2px] w-[40px] h-[18px]',
              content: 'bg-r-neutral-card-2 rounded-[2px] w-[40px] h-[18px]',
            }}
          />
          <Skeleton.Input
            active
            classNames={{
              root: 'bg-r-neutral-card-2 rounded-[2px] w-[80px] h-[15px]',
              content: 'bg-r-neutral-card-2 rounded-[2px] w-[80px] h-[15px]',
            }}
          />
        </div>
      </div>
      <div className="gap-y-2 flex flex-col items-end">
        <Skeleton.Input
          active
          classNames={{
            root: 'bg-r-neutral-card-2 rounded-[2px] w-[80px] h-[18px]',
            content: 'bg-r-neutral-card-2 rounded-[2px] w-[80px] h-[18px]',
          }}
        />
        <Skeleton.Input
          active
          classNames={{
            root: 'bg-r-neutral-card-2 rounded-[2px] w-[120px] h-[15px]',
            content: 'bg-r-neutral-card-2 rounded-[2px] w-[120px] h-[15px]',
          }}
        />
      </div>
    </div>
  );
};

export const TokenListSkeleton = () => {
  return (
    <div className="mt-20 gap-8 flex flex-col">
      {Array.from({ length: 6 }).map((_, index) => (
        <TokenItemSkeleton key={index} />
      ))}
    </div>
  );
};

export const TokenListViewSkeleton: React.FC<{
  isTestnet?: boolean;
}> = ({ isTestnet }) => {
  return (
    <div className="mt-16">
      <div className="flex">
        <Skeleton.Input
          active
          classNames={{
            root:
              'bg-r-neutral-card-2 rounded-[6px] w-[160px] h-[32px] mr-[auto]',
            content:
              'bg-r-neutral-card-2 rounded-[6px] w-[160px] h-[32px] mr-[auto]',
          }}
        />
        {isTestnet ? (
          <div className="flex gap-[12px] items-center">
            <Skeleton.Input
              active
              classNames={{
                root: 'bg-r-neutral-card-2 rounded-[6px] w-[82px] h-[32px]',
                content: 'bg-r-neutral-card-2 rounded-[6px] w-[82px] h-[32px]',
              }}
            />
            <Skeleton.Input
              active
              classNames={{
                root: 'bg-r-neutral-card-2 rounded-[6px] w-[82px] h-[32px]',
                content: 'bg-r-neutral-card-2 rounded-[6px] w-[82px] h-[32px]',
              }}
            />
          </div>
        ) : (
          <Skeleton.Input
            active
            classNames={{
              root: 'bg-r-neutral-card-2 rounded-[6px] w-[100px] h-[32px]',
              content: 'bg-r-neutral-card-2 rounded-[6px] w-[100px] h-[32px]',
            }}
          />
        )}
      </div>
      <TokenListSkeleton />
    </div>
  );
};
