import React, { lazy, Suspense, useEffect } from 'react';
import {
  createHashRouter,
  Outlet,
  useLocation,
  useNavigate,
  useRouteError,
} from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { getUiType, useWallet, WalletProvider } from 'ui/utils';
import { PrivateRoute } from 'ui/component';
import Dashboard from './Dashboard';
import Unlock from './Unlock';
import SortHat from './SortHat';
import eventBus from '@/eventBus';
import { EVENTS } from '@/constant';
import { useIdleTimer } from 'react-idle-timer';
import { useRabbyDispatch, useRabbySelector } from '../store';
import { useMemoizedFn, useMount } from 'ahooks';
import { useThemeModeOnMain } from '../hooks/usePreference';
import {
  useCurrentAccount,
  useSubscribeCurrentAccountChanged,
} from '../hooks/backgroundState/useAccount';
import { useSyncCurrentAccount } from '../utils/withAccountChange';
import { useSyncDbHistory } from '@/db/hooks/history';
import { ScreenshotContextMenu } from '../component/ScreenshotContextMenu';
import { desktopRoutes, mainRoutes } from './routes';
import { routerWindow } from './routerWindow';
const UiType = getUiType();
const AsyncLayout = lazy(() =>
  UiType.isDesktop ? import('./DesktopLayout') : import('./MainLayout')
);

const useAutoLock = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const wallet = useWallet();
  const autoLockTime = useRabbySelector(
    (state) => state.preference.autoLockTime
  );

  const dispatch = useRabbyDispatch();

  useMount(() => {
    dispatch.preference.getPreference('autoLockTime').then((v) => {
      if (v) {
        wallet.setLastActiveTime();
      }
    });
  });

  useIdleTimer({
    onAction() {
      if (autoLockTime > 0 && location.pathname !== '/unlock') {
        wallet.setLastActiveTime();
      }
    },
    throttle: 1000,
  });

  const listener = useMemoizedFn(() => {
    if (location.pathname !== '/unlock') {
      if (UiType.isTab || UiType.isDesktop) {
        navigate(
          `/unlock?from=${encodeURIComponent(
            location.pathname + location.search
          )}`,
          { replace: true }
        );
      } else {
        navigate('/unlock');
      }
    }
  });

  useEffect(() => {
    eventBus.addEventListener(EVENTS.LOCK_WALLET, listener);
    return () => {
      eventBus.removeEventListener(EVENTS.LOCK_WALLET, listener);
    };
  }, [listener]);

  const handleLockShortcut = useMemoizedFn((event: KeyboardEvent) => {
    if (!(UiType.isPop || UiType.isTab || UiType.isDesktop)) return;
    if (event.repeat) return;
    const isLockKey = event.key?.toLowerCase() === 'l' || event.code === 'KeyL';
    if (!isLockKey) return;
    if (!event.metaKey && !event.ctrlKey) return;

    event.preventDefault();
    event.stopPropagation();
    wallet.lockWallet();
  });

  useEffect(() => {
    window.addEventListener('keydown', handleLockShortcut, true);
    return () => {
      window.removeEventListener('keydown', handleLockShortcut, true);
    };
  }, [handleLockShortcut]);
};

const SyncHook = () => {
  const account = useCurrentAccount();
  useSyncDbHistory({
    account,
  });

  return null;
};

// Side-effect-only hooks. They subscribe to the route, the theme preference,
// the system color scheme and the wallet context, but only toggle classes on
// <html>, add listeners and redirect on lock. Calling them here instead of in
// Main means those changes re-render this component, not the whole route tree.
const GlobalEffects = () => {
  useAutoLock();
  useThemeModeOnMain();
  useSubscribeCurrentAccountChanged();
  useSyncCurrentAccount();

  return null;
};

// Keep the layout free of state and context subscriptions: a re-render here
// re-renders every global overlay below.
const RootLayout = () => {
  return (
    <>
      <Outlet />
      <Suspense fallback={null}>
        <AsyncLayout />
      </Suspense>

      <SyncHook />
      {/* After the page, so its effects still run after the page's effects. */}
      <GlobalEffects />
      <ScreenshotContextMenu />
    </>
  );
};

// Hand route errors to the Sentry boundary in app.tsx instead of React
// Router's built-in error page.
const RethrowRouteError = () => {
  throw useRouteError();
};

const pageRoutes = UiType.isDesktop ? desktopRoutes : mainRoutes;

const router = createHashRouter(
  [
    {
      element: <RootLayout />,
      errorElement: <RethrowRouteError />,
      // Shown while the first page's chunk loads.
      HydrateFallback: () => null,
      children: [
        { path: '/', element: <SortHat /> },
        { path: '/unlock', element: <Unlock /> },
        {
          path: '/forgot-password',
          lazy: () =>
            import('./ForgotPassword/ForgotPassword').then((m) => ({
              Component: m.ForgotPassword,
            })),
        },
        ...pageRoutes.public,
        {
          element: <PrivateRoute />,
          children: [
            { path: '/dashboard', element: <Dashboard /> },
            ...pageRoutes.private,
          ],
        },
        // An unknown path renders no page, only the layout.
        { path: '*', element: null },
      ],
    },
  ],
  { window: routerWindow }
);

const App = ({ wallet }: { wallet: any }) => {
  return (
    <WalletProvider wallet={wallet}>
      <RouterProvider router={router} />
    </WalletProvider>
  );
};

export default App;
