import React from 'react';
import { cn } from '@/ui/utils/cn';

export type AssetsEmptyKind = 'tokens' | 'defi' | 'transactions' | 'filtered';

const EmptyGlyph = ({ kind }: { kind: AssetsEmptyKind }) => {
  switch (kind) {
    case 'tokens':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-20 w-20"
          aria-hidden="true"
        >
          <path d="M17.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z M18 8a6.5 6.5 0 0 1-6 11.5 M11 7v6" />
        </svg>
      );
    case 'defi':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-20 w-20"
          aria-hidden="true"
        >
          <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z M3 12l9 4.5 9-4.5 M3 16.5l9 4.5 9-4.5" />
        </svg>
      );
    case 'transactions':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-20 w-20"
          aria-hidden="true"
        >
          <path d="M20.5 12a8.5 8.5 0 1 1-3-6.5 M12 7.5v5l3.5 2.5" />
        </svg>
      );
    case 'filtered':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-20 w-20"
          aria-hidden="true"
        >
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
      );
  }
};

export const AssetsEmptyState = ({
  kind,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: {
  kind: AssetsEmptyKind;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}) => (
  <div
    className={cn(
      'flex min-h-[158px] flex-col items-center justify-center gap-[5px] px-12 py-24 text-center',
      className
    )}
  >
    <span
      aria-hidden="true"
      className="mb-[5px] grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[12px] bg-term-card-bg-small text-term-text-foot"
    >
      <EmptyGlyph kind={kind} />
    </span>
    <strong className="text-term-body-14 font-medium text-term-title-1">
      {title}
    </strong>
    <p className="m-0 max-w-[30em] text-term-caption-1 font-normal text-term-text-foot">
      {description}
    </p>
    {actionLabel && onAction ? (
      <button
        type="button"
        onClick={onAction}
        className="mt-2 cursor-pointer rounded-[4px] border-0 bg-transparent px-8 py-4 text-term-caption-1 font-medium text-term-brand-default underline-offset-[3px] hover:underline focus-visible:underline"
      >
        {actionLabel}
      </button>
    ) : null}
  </div>
);
