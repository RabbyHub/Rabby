import { GasAccountRefreshIdProvider } from '@/ui/views/GasAccount/hooks/context';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/ui/query';
import React, { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import {
  HashRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router';
import { cn } from '@/ui/utils/cn';
import { routerWindow } from '../router/routerWindow';
import { WalletController, WalletProvider } from '../utils/WalletContext';
import { wallet } from '../wallet';
import { PagePlaceholder } from './components/PagePlaceholder';
import { MoreSidebar } from './layout/MoreSidebar';
import { PageContainer } from './layout/PageContainer';
import { SectionTabs } from './layout/SectionTabs';
import { TerminalLayout } from './layout/TerminalLayout';
import {
  DEFAULT_PATH,
  GAS_ACCOUNT_PATH,
  MORE_PATH,
  MORE_PAGES,
  PRIMARY_NAV,
  TX_REVIEW_PATH,
  isSigningRequest,
} from './routes';
import type { TerminalPage, TerminalSection } from './routes';
import { TerminalAntdProvider } from './style/AntdProvider';
import { SupportDock } from './support/SupportDock';

/** A route's page, or a placeholder while the page is not built. */
const RoutePage = ({ page }: { page: TerminalPage }) => {
  const { t } = useTranslation();
  const Page = page.component;

  if (!Page) {
    return <PagePlaceholder title={t(page.labelKey)} />;
  }
  // Pages are lazy: only the page area waits for its chunk, not the
  // navigation around it.
  return (
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  );
};

/**
 * Routes for the given pages, to nest under their section's route. A page
 * also takes the paths under its own (`/trade/swap/...`). The section's own
 * path and any other path in it open the first page; the section's path
 * needs an index route, since it outranks the `*` route.
 */
const pageRoutes = (pages: TerminalPage[]) => {
  const toFirst = <Navigate to={pages[0].path} replace />;
  return [
    ...pages.map((page) => (
      <Route
        key={page.path}
        path={`${page.path}/*`}
        element={<RoutePage page={page} />}
      />
    )),
    <Route key="index" index element={toFirst} />,
    <Route key="*" path="*" element={toFirst} />,
  ];
};

/**
 * A section with tabs: its tab row, then the open tab's page. A signing
 * request opens in a browser tab of its own, to be read by itself: it has no
 * tab row and fills the window's height, so its columns can scroll.
 */
const TabsLayout = ({
  tabs,
}: {
  tabs: NonNullable<TerminalSection['tabs']>;
}) => {
  const isRequest = isSigningRequest(useLocation());

  return (
    <PageContainer
      className={cn(
        'py-20',
        isRequest && 'flex h-full min-h-[640px] flex-col sm:h-auto'
      )}
    >
      {!isRequest && (
        <SectionTabs labelKey={tabs.labelKey} pages={tabs.pages} />
      )}
      <Outlet />
    </PageContainer>
  );
};

const MoreLayout = () => (
  <PageContainer className="grid grid-cols-[clamp(214px,22%,286px)_minmax(0,1fr)] items-start gap-[18px] py-24 max-[760px]:grid-cols-1">
    <GasAccountRefreshIdProvider>
      <MoreSidebar />
      <Outlet />
    </GasAccountRefreshIdProvider>
  </PageContainer>
);

const TxReviewPage = lazy(() => import('./pages/Assets/TxReviewPage'));

// The proxy's `openapi` is typed as the service class, which the provider's
// looser type does not accept; the main UI passes it through an `any` prop.
const walletController = (wallet as unknown) as WalletController;

export const App = () => (
  <TerminalAntdProvider>
    <QueryClientProvider client={queryClient}>
      <WalletProvider wallet={walletController}>
        {/* As in the popup, location state stays in memory, out of
            window.history, which the browser can save with the session. */}
        <HashRouter window={routerWindow}>
          <TerminalLayout>
            <Routes>
              <Route
                path={TX_REVIEW_PATH}
                element={
                  <PageContainer className="flex h-full min-h-[640px] flex-col py-20 sm:h-auto">
                    <Suspense fallback={null}>
                      <TxReviewPage />
                    </Suspense>
                  </PageContainer>
                }
              />
              {PRIMARY_NAV.map((section) =>
                section.tabs ? (
                  <Route
                    key={section.path}
                    path={section.path}
                    element={<TabsLayout tabs={section.tabs} />}
                  >
                    {pageRoutes(section.tabs.pages)}
                  </Route>
                ) : (
                  <Route
                    key={section.path}
                    path={`${section.path}/*`}
                    element={
                      // A single page fills the window's height, so its rows
                      // can size to it.
                      section.fullWidth ? (
                        <div className="flex min-h-full flex-col">
                          <RoutePage page={section} />
                        </div>
                      ) : (
                        <PageContainer className="flex min-h-full flex-col py-20">
                          <RoutePage page={section} />
                        </PageContainer>
                      )
                    }
                  />
                )
              )}
              <Route
                path="/more/gas-top-up"
                element={<Navigate to={GAS_ACCOUNT_PATH} replace />}
              />
              <Route path={MORE_PATH} element={<MoreLayout />}>
                {pageRoutes(MORE_PAGES)}
              </Route>
              <Route
                path="*"
                element={<Navigate to={DEFAULT_PATH} replace />}
              />
            </Routes>
          </TerminalLayout>
          <SupportDock />
        </HashRouter>
      </WalletProvider>
    </QueryClientProvider>
  </TerminalAntdProvider>
);
