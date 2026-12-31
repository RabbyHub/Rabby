import React, { memo } from 'react';
import { cn } from '@/ui/utils/cn';
import type { ProtocolPositionKind } from './protocolFormatters';

const renderGlyphPath = (kind: ProtocolPositionKind) => {
  switch (kind) {
    case 'staking':
      return (
        <path
          d="M10 3L3 7L10 11L17 7L10 3ZM3 11L10 15L17 11"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'farming':
      return (
        <path
          d="M10 17V9M10 9C10 6.2 7.8 4.2 4.2 4.2C4.2 7.6 6.2 9.6 10 9.6M10 11.2C10 8.5 12.2 6.5 15.8 6.5C15.8 9.8 13.8 11.8 10 11.8"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'locked':
      return (
        <path
          d="M5 9H15V17H5V9ZM7 9V6.5A3 3 0 0 1 13 6.5V9"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'lending':
      return (
        <path
          d="M6 4V16M6 16L3.2 13.2M6 16L8.8 13.2M14 16V4M14 4L11.2 6.8M14 4L16.8 6.8"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'rewards':
      return (
        <path
          d="M4 8H16V11H4V8ZM5 11V17H15V11M10 8V17M10 8C8.4 8 6.5 7 6.5 5.4C6.5 4.2 7.4 3.5 8.4 3.5C9.4 3.5 10 4.8 10 8ZM10 8C11.6 8 13.5 7 13.5 5.4C13.5 4.2 12.6 3.5 11.6 3.5C10.6 3.5 10 4.8 10 8Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'liquidity':
      return (
        <path
          d="M10 3C10 3 15 8.2 15 11.6A5 5 0 0 1 5 11.6C5 8.2 10 3 10 3Z"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'deposit':
      return (
        <path
          d="M10 3V11M10 11L7 8M10 11L13 8M4 13V16H16V13"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'vesting':
      return (
        <path
          d="M10 3A7 7 0 1 0 10 17A7 7 0 0 0 10 3ZM10 6.5V10L12.5 11.5"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'yield':
      return (
        <path
          d="M3 14L8 9L11 12L17 5M17 5H13M17 5V9"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'perpetuals':
      return (
        <path
          d="M6.5 7C4.5 7 3 8.3 3 10C3 11.7 4.5 13 6.5 13C9.5 13 10.5 7 13.5 7C15.5 7 17 8.3 17 10C17 11.7 15.5 13 13.5 13C10.5 13 9.5 7 6.5 7Z"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'options':
      return (
        <path
          d="M4 15H16M5 12L9 8L12 10L16 5"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'nft':
      return (
        <path
          d="M4 5H16V15H4V5ZM7.5 8.5A1 1 0 1 0 7.5 8.49M4 13L8.2 9.5L11.2 12L13.4 10.2L16 12.6"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case 'prediction':
      return (
        <path
          d="M4 15V10M8 15V6M12 15V9M16 15V5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      );
    default:
      return (
        <path
          d="M10 3.5L16 6.8V13.2L10 16.5L4 13.2V6.8L10 3.5ZM10 10V16.5M10 10L16 6.8M10 10L4 6.8"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
  }
};

export const ProtocolTypeGlyph = memo(
  ({
    kind,
    size = 'md',
    className,
  }: {
    kind: ProtocolPositionKind;
    size?: 'sm' | 'md';
    className?: string;
  }) => (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-term-element border border-solid border-term-line-card-lg bg-term-card-bg-small text-term-text-body',
        size === 'sm' ? 'h-28 w-28' : 'h-32 w-32',
        className
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        className={size === 'sm' ? 'h-16 w-16' : 'h-18 w-18'}
      >
        {renderGlyphPath(kind)}
      </svg>
    </span>
  )
);
