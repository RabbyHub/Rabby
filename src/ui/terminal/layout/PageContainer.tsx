import React from 'react';
import { cn } from '@/ui/utils/cn';

/**
 * The terminal's content column, shared by the header and every page: the
 * design's content width (1316px, 70% on wide windows), with at least 20px
 * on each side when the window is narrower.
 */
export const PageContainer = ({
  className,
  fullWidth,
  children,
}: {
  className?: string;
  fullWidth?: boolean;
  children: React.ReactNode;
}) => (
  <div
    className={cn(
      fullWidth
        ? 'w-full px-6'
        : 'mx-auto w-[min(100%-40px,var(--term-content-width))]',
      className
    )}
  >
    {children}
  </div>
);
