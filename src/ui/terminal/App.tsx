import { GasAccountRefreshIdProvider } from '@/ui/views/GasAccount/hooks/context';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/ui/query';
import React, { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { HashRouter, Redirect, Route, Switch } from 'react-router-dom';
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
  TerminalPage,
} from './routes';
import { TerminalAntdProvider } from './style/AntdProvider';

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

/** One of the given pages by path; any other path opens the first. */
const PageSwitch = ({ pages }: { pages: TerminalPage[] }) => (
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

export const App = () => (
  <TerminalAntdProvider>
    <QueryClientProvider client={queryClient}>
      <WalletProvider wallet={walletController}>
        <HashRouter>
          <TerminalLayout>
            <Switch>
              {PRIMARY_NAV.map((section) => (
                <Route key={section.path} path={section.path}>
                  {section.tabs ? (
                    <PageContainer className="pt-12 pb-24">
                      <SectionTabs
                        labelKey={section.tabs.labelKey}
                        pages={section.tabs.pages}
                      />
                      <PageSwitch pages={section.tabs.pages} />
                    </PageContainer>
                  ) : (
                    // A single page fills the window's height, so its rows
                    // can size to it.
                    <PageContainer className="flex min-h-full flex-col py-20">
                      <RoutePage page={section} />
                    </PageContainer>
                  )}
                </Route>
              ))}
              <Redirect exact from="/more/gas-top-up" to={GAS_ACCOUNT_PATH} />
              <Route path={MORE_PATH}>
                <PageContainer className="grid grid-cols-[clamp(214px,22%,286px)_minmax(0,1fr)] items-start gap-[18px] py-24 max-[760px]:grid-cols-1">
                  <GasAccountRefreshIdProvider>
                    <MoreSidebar />
                    <PageSwitch pages={MORE_PAGES} />
                  </GasAccountRefreshIdProvider>
                </PageContainer>
              </Route>
              <Redirect to={DEFAULT_PATH} />
            </Switch>
          </TerminalLayout>
        </HashRouter>
      </WalletProvider>
    </QueryClientProvider>
  </TerminalAntdProvider>
);
