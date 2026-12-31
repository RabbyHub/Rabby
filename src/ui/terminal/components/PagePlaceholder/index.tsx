import React from 'react';
import { cn } from '@/ui/utils/cn';

/** Stands in for a page that is not built yet. */
export const PagePlaceholder = ({
  title,
  className,
}: {
  title: string;
  className?: string;
}) => (
  <section
    className={cn(
      'min-h-[460px] rounded-[16px] bg-r-neutral-card-1 px-[clamp(18px,2vw,32px)] pt-[22px] pb-[30px]',
      className
    )}
  >
    <h1 className="text-20 font-semibold text-r-neutral-title-1">{title}</h1>
  </section>
);
