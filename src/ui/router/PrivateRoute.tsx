import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import {
  resolvePrivateRouteDecision,
  useWalletStatusStore,
} from '@/ui/state/walletStatus';

export const PrivateRouteGuard = ({ children }) => {
  const location = useLocation();
  const isBooted = useWalletStatusStore((state) => state.isBooted);
  const isUnlocked = useWalletStatusStore((state) => state.isUnlocked);
  const isInitialized = useWalletStatusStore((state) => state.isInitialized);
  const isSyncing = useWalletStatusStore((state) => state.isSyncing);
  // `from` lets Unlock return here instead of the default page.
  const unlockTo = `/unlock?from=${encodeURIComponent(
    location.pathname + location.search
  )}`;
  const to = !isBooted ? '/welcome' : unlockTo;

  const decision = resolvePrivateRouteDecision({
    isInitialized,
    isSyncing,
    isBooted,
    isUnlocked,
    pathname: location.pathname,
  });

  if (decision === 'render') {
    return children;
  }
  if (decision === 'pending') {
    return <></>;
  }
  return <Navigate to={to} replace />;
};

// Layout route for every page that needs an unlocked wallet.
const PrivateRoute = () => {
  return (
    <PrivateRouteGuard>
      <Outlet />
    </PrivateRouteGuard>
  );
};

export default PrivateRoute;
