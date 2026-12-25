import React from 'react';
import { ValuePlaceholder } from '@/ui/terminal/components/ValuePlaceholder';

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="grid gap-12 py-16">
      {Array.from({ length: rows }, (_, i) => (
        <ValuePlaceholder
          key={i}
          className="h-[52px] w-full rounded-term-element"
        />
      ))}
    </div>
  );
}
