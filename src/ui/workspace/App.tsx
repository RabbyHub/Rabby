import React, { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { HashRouter, Redirect, Route, Switch } from 'react-router-dom';
import { WalletController, WalletProvider } from '../utils/WalletContext';
import { wallet } from '../wallet';
import { PagePlaceholder } from './components/PagePlaceholder';
import { MoreSidebar } from './layout/MoreSidebar';
import { PageContainer } from './layout/PageContainer';
import { SectionTabs } from './layout/SectionTabs';
import { WorkspaceLayout } from './layout/WorkspaceLayout';
import {
  DEFAULT_PATH,
  MORE_PATH,
  MORE_PAGES,
  PRIMARY_NAV,
  WorkspacePage,
} from './routes';

/** A route's page, or a placeholder while the page is not built. */
const RoutePage = ({ page }: { page: WorkspacePage }) => {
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

/** One of the given pages by path; any other path opens the first. */
const PageSwitch = ({ pages }: { pages: WorkspacePage[] }) => (
  <Switch>
    {pages.map((page) => (
      <Route key={page.path} path={page.path}>
        <RoutePage page={page} />
      </Route>
    ))}
    <Redirect to={pages[0].path} />
  </Switch>
);

// The proxy's `openapi` is typed as the service class, which the provider's
// looser type does not accept; the main UI passes it through an `any` prop.
const walletController = (wallet as unknown) as WalletController;

// Loaded apart from the navigation: only pages that sign need it.
const SigningHosts = lazy(() => import('./components/SigningHosts'));

export const App = () => (
  <WalletProvider wallet={walletController}>
    <HashRouter>
      <WorkspaceLayout>
        <Switch>
          {PRIMARY_NAV.map((section) => (
            <Route key={section.path} path={section.path}>
              {section.fullBleed ? (
                <RoutePage page={section} />
              ) : section.tabs ? (
                <PageContainer className="pt-12 pb-24">
                  <SectionTabs
                    labelKey={section.tabs.labelKey}
                    pages={section.tabs.pages}
                  />
                  <PageSwitch pages={section.tabs.pages} />
                </PageContainer>
              ) : (
                <PageContainer className="py-24">
                  <RoutePage page={section} />
                </PageContainer>
              )}
            </Route>
          ))}
          <Route path={MORE_PATH}>
            <PageContainer className="grid grid-cols-[clamp(214px,22%,286px)_minmax(0,1fr)] items-start gap-[18px] py-24">
              <MoreSidebar />
              <PageSwitch pages={MORE_PAGES} />
            </PageContainer>
          </Route>
          <Redirect to={DEFAULT_PATH} />
        </Switch>
      </WorkspaceLayout>
      <Suspense fallback={null}>
        <SigningHosts />
      </Suspense>
    </HashRouter>
  </WalletProvider>
);
