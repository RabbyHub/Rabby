import React from 'react';
import { useTranslation } from 'react-i18next';
import { HashRouter, Redirect, Route, Switch } from 'react-router-dom';
import { MoreSection } from './components/MoreSection';
import { PageContainer } from './components/PageContainer';
import { PagePlaceholder } from './components/PagePlaceholder';
import { TabbedSection } from './components/TabbedSection';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import { DEFAULT_PATH, MORE_PATH, SECURITY_TABS, TRADE_TABS } from './routes';

const SimplePage = ({ titleKey }: { titleKey: string }) => {
  const { t } = useTranslation();

  return (
    <PageContainer className="py-24">
      <PagePlaceholder title={t(titleKey)} />
    </PageContainer>
  );
};

export const WorkspaceApp = () => (
  <HashRouter>
    <div className="flex h-full flex-col">
      <WorkspaceHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Switch>
          <Route path="/assets">
            <SimplePage titleKey="page.workspace.nav.assets" />
          </Route>
          <Route path="/trade">
            <TabbedSection
              labelKey="page.workspace.trade.label"
              tabs={TRADE_TABS}
            />
          </Route>
          <Route path="/perps">
            <SimplePage titleKey="page.workspace.nav.perps" />
          </Route>
          <Route path="/security">
            <TabbedSection
              labelKey="page.workspace.security.label"
              tabs={SECURITY_TABS}
            />
          </Route>
          <Route path="/dapps">
            <SimplePage titleKey="page.workspace.nav.dapps" />
          </Route>
          <Route path={MORE_PATH}>
            <MoreSection />
          </Route>
          <Redirect to={DEFAULT_PATH} />
        </Switch>
      </main>
    </div>
  </HashRouter>
);
