import React from 'react';
import { cn } from '@/ui/utils/cn';

export function ValuePlaceholder({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-12 w-[64px] rounded-term-element bg-term-card-bg-small align-middle motion-safe:animate-pulse',
        className
      )}
    />
  );
}
