import React from 'react';
import { cn } from '@/ui/utils/cn';

/** The workspace's content column, shared by the header and every page. */
export const PageContainer = ({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) => (
  <div
    className={cn(
      'mx-auto w-full max-w-[1536px] px-[clamp(18px,3.4vw,44px)]',
      className
    )}
  >
    {children}
  </div>
);
