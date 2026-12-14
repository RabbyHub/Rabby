import React from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Redirect, Route, Switch } from 'react-router-dom';
import { cn } from '@/ui/utils/cn';
import { MORE_GROUPS, MORE_ITEMS, MoreIconTone } from '../routes';
import { PageContainer } from './PageContainer';
import { PagePlaceholder } from './PagePlaceholder';

const TONE_CLASS: Record<MoreIconTone, string> = {
  brand: 'bg-rb-brand-light-1 text-rb-brand-default',
  orange: 'bg-rb-orange-light-1 text-rb-orange-default',
  green: 'bg-rb-green-light-1 text-rb-green-default',
  blue: 'bg-rb-blue-light-1 text-rb-blue-default',
  neutral: 'bg-r-neutral-card-2 text-r-neutral-foot',
};

/**
 * The More page: the list of wallet tools and settings on the left, the open
 * tool's page on the right. `/more` itself opens the first tool.
 */
export const MoreSection = () => {
  const { t } = useTranslation();

  return (
    <PageContainer className="grid grid-cols-[clamp(214px,22%,286px)_minmax(0,1fr)] items-start gap-[18px] py-24">
      <nav
        aria-label={t('page.workspace.more.label')}
        className="flex flex-col gap-10 rounded-[16px] bg-r-neutral-card-1 p-8"
      >
        {MORE_GROUPS.map((group) => (
          <div key={group.key}>
            {group.titleKey ? (
              <h2 className="px-10 pt-[5px] pb-[3px] text-12 leading-[18px] font-semibold text-r-neutral-foot">
                {t(group.titleKey)}
              </h2>
            ) : null}
            <ul>
              {group.items.map(({ path, labelKey, Icon, tone }) => (
                <li key={path}>
                  <NavLink
                    to={path}
                    className="flex min-h-[38px] w-full items-center gap-[11px] rounded-[8px] px-10 py-6 text-14 leading-[20px] font-semibold text-r-neutral-title-1 hover:bg-r-neutral-card-2 aria-[current=page]:bg-rb-brand-light-1 aria-[current=page]:text-rb-brand-default"
                  >
                    <span
                      className={cn(
                        'h-28 w-28 shrink-0 rounded-[8px]',
                        tone ? ['p-[5px]', TONE_CLASS[tone]] : 'p-4'
                      )}
                    >
                      <Icon className="block h-full w-full" />
                    </span>
                    <span className="min-w-0">{t(labelKey)}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <Switch>
        {MORE_ITEMS.map((item) => (
          <Route key={item.path} path={item.path}>
            <PagePlaceholder title={t(item.labelKey)} />
          </Route>
        ))}
        <Redirect to={MORE_ITEMS[0].path} />
      </Switch>
    </PageContainer>
  );
};
