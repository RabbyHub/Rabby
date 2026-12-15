import React from 'react';
import { HeaderActionsProvider } from './HeaderActions';
import { WorkspaceHeader } from './WorkspaceHeader';

/** The header, fixed at the top, over the open page, which scrolls. */
export const WorkspaceLayout = ({
  children,
}: {
  children: React.ReactNode;
}) => (
  <HeaderActionsProvider>
    <div className="flex h-full flex-col">
      <WorkspaceHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
    </div>
  </HeaderActionsProvider>
);
