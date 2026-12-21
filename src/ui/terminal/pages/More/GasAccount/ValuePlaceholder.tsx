import React from 'react';

export function ValuePlaceholder() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-12 w-[64px] rounded-term-element bg-term-card-bg-small align-middle motion-safe:animate-pulse"
    />
  );
}
