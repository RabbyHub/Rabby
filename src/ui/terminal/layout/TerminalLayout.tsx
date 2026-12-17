import React from 'react';
import { TerminalHeader } from './TerminalHeader';

/** The header, fixed at the top, over the open page, which scrolls. */
export const TerminalLayout = ({ children }: { children: React.ReactNode }) => (
  <div className="flex h-full flex-col">
    <TerminalHeader />
    <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
  </div>
);
