import { Skeleton } from 'antd';
import React from 'react';

export const CollectionListSkeleton: React.FC = () => {
  return (
    <div className="space-y-12">
      {Array.from({ length: 3 }).map((_, index) => (
        <Skeleton.Input
          active
          key={index}
          classNames={{
            root: 'rounded-6px w-full h-[141px]',
            content: 'rounded-6px w-full h-[141px]',
          }}
        />
      ))}
    </div>
  );
};
