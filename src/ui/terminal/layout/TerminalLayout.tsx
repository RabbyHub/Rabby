import React from 'react';
import { TerminalHeader } from './TerminalHeader';

/**
 * The dark product panel, inset with rounded corners on the light page
 * background. Inside it, the header stays at the top over the open page,
 * which scrolls.
 */
export const TerminalLayout = ({ children }: { children: React.ReactNode }) => (
  <div className="h-full bg-term-page-bg p-(--term-page-inset)">
    <div className="flex h-full flex-col overflow-hidden rounded-term-page bg-term-bg-1">
      <TerminalHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
    </div>
  </div>
);
