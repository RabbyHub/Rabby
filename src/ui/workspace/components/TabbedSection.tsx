import React from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Redirect, Route, Switch } from 'react-router-dom';
import type { WorkspaceNavItem } from '../routes';
import { PageContainer } from './PageContainer';
import { PagePlaceholder } from './PagePlaceholder';

/**
 * A primary section split into tabs (Trade, Security): a row of tabs, then the
 * open tab's page. Any other path in the section opens the first tab.
 */
export const TabbedSection = ({
  labelKey,
  tabs,
}: {
  labelKey: string;
  tabs: WorkspaceNavItem[];
}) => {
  const { t } = useTranslation();

  return (
    <PageContainer className="pt-12 pb-24">
      <nav
        aria-label={t(labelKey)}
        className="mb-20 flex gap-[clamp(8px,2.3vw,34px)] overflow-x-auto border-b border-solid border-r-neutral-line"
      >
        {tabs.map(({ path, labelKey: tabLabelKey, Icon }) => (
          <NavLink
            key={path}
            to={path}
            className="inline-flex shrink-0 items-center gap-8 border-b-2 border-solid border-transparent px-2 pt-8 pb-[11px] text-14 leading-[20px] font-semibold whitespace-nowrap text-r-neutral-foot hover:text-r-neutral-title-1 aria-[current=page]:border-rb-brand-default aria-[current=page]:text-rb-brand-default"
          >
            {Icon ? <Icon className="shrink-0" /> : null}
            {t(tabLabelKey)}
          </NavLink>
        ))}
      </nav>
      <Switch>
        {tabs.map((tab) => (
          <Route key={tab.path} path={tab.path}>
            <PagePlaceholder title={t(tab.labelKey)} />
          </Route>
        ))}
        <Redirect to={tabs[0].path} />
      </Switch>
    </PageContainer>
  );
};
