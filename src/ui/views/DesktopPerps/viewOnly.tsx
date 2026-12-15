import React, { createContext, useContext } from 'react';
import { cn } from '@/ui/utils/cn';
import perpsToast from './components/PerpsToast';

/**
 * Why the current Perps account can't act (e.g. a watch or Safe address), or
 * null when it can. Perps Pro never provides it, so it stays null there; a
 * host that shows read-only accounts provides an already-translated reason.
 */
export const PerpsViewOnlyContext = createContext<string | null>(null);

export const usePerpsViewOnlyReason = () => useContext(PerpsViewOnlyContext);

const blockEvent = (e: React.SyntheticEvent, reason: string) => {
  e.preventDefault();
  e.stopPropagation();
  perpsToast.info({ title: reason });
};

/**
 * Wraps an action control. Renders the children unchanged when the account
 * can act; in view-only mode greys them out and swallows clicks and Enter
 * before they reach the control, showing the reason instead.
 */
export const PerpsViewOnlyGuard: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => {
  const reason = usePerpsViewOnlyReason();
  if (!reason) return <>{children}</>;
  return (
    <span
      title={reason}
      aria-disabled
      className={cn(
        'inline-flex cursor-not-allowed opacity-40 [&_*]:cursor-not-allowed',
        className
      )}
      onClickCapture={(e) => blockEvent(e, reason)}
      onKeyDownCapture={(e) => {
        if (e.key === 'Enter') blockEvent(e, reason);
      }}
    >
      {children}
    </span>
  );
};
