import React from 'react';
import { useIdleTimer } from 'react-idle-timer';
import { usePreferenceStore } from '@/ui/state/preference';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { wallet } from '@/ui/wallet';
import { InternalSigningDialog } from '../pages/Security/Signatures/InternalSigningDialog';
import { PolicyBlockedToast } from '../pages/Security/Signatures/PolicyBlockedToast';
import { TerminalHeader } from './TerminalHeader';

// The background owns the timer. Report activity just as the popup does.
function TerminalActivity() {
  const enabled = usePreferenceStore((s) => s.autoLockTime > 0);
  const unlocked = useWalletStatusStore((s) => s.isBooted && s.isUnlocked);
  useIdleTimer({
    disabled: !enabled || !unlocked,
    throttle: 1000,
    onAction(event) {
      if (event?.isTrusted && useWalletStatusStore.getState().isUnlocked) {
        void wallet.setLastActiveTime();
      }
    },
  });
  return null;
}

/**
 * The dark product panel, inset with rounded corners on the light page
 * background. Inside it, the header stays at the top over the open page,
 * which scrolls.
 */
export const TerminalLayout = ({ children }: { children: React.ReactNode }) => (
  <div className="h-full bg-term-page-bg p-(--term-page-inset)">
    <div className="flex h-full flex-col overflow-hidden rounded-term-page bg-term-bg-1">
      <TerminalActivity />
      <TerminalHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      <InternalSigningDialog />
      <PolicyBlockedToast />
    </div>
  </div>
);
