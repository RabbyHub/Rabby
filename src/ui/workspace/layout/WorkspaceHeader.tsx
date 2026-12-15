import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink } from 'react-router-dom';
import IconRabby from 'ui/assets/rabby.svg';
import { RcIconMoreCC } from 'ui/assets/workspace';
import { DEFAULT_PATH, MORE_PATH, PRIMARY_NAV } from '../routes';
import { AddressSwitcher } from './AddressSwitcher';
import { HeaderActionsSlot } from './HeaderActions';
import { PageContainer } from './PageContainer';

export const WorkspaceHeader = () => {
  const { t } = useTranslation();

  return (
    <header className="shrink-0 border-b border-solid border-r-neutral-line">
      <PageContainer className="grid h-[60px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-12">
        <Link
          to={DEFAULT_PATH}
          className="flex min-w-0 items-center gap-8 justify-self-start text-r-neutral-title-1 hover:opacity-80"
        >
          <img src={IconRabby} alt="" className="h-[26px] w-[30px] shrink-0" />
          <span className="truncate text-[16px] leading-[20px] font-semibold tracking-[-0.02em]">
            {t('page.workspace.brand')}
          </span>
        </Link>

        <div className="flex items-center gap-8">
          <nav
            aria-label={t('page.workspace.nav.label')}
            className="flex items-center gap-2 rounded-full bg-r-neutral-card-1 px-[5px] py-[2px]"
          >
            {PRIMARY_NAV.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                className="relative flex min-h-[32px] items-center rounded-full px-[clamp(11px,1.35vw,19px)] text-13 font-semibold whitespace-nowrap text-r-neutral-foot hover:bg-r-neutral-card-2 hover:text-r-neutral-title-1 aria-[current=page]:bg-rb-brand-light-1 aria-[current=page]:text-r-neutral-title-1 aria-[current=page]:after:absolute aria-[current=page]:after:bottom-2 aria-[current=page]:after:left-1/2 aria-[current=page]:after:h-2 aria-[current=page]:after:w-14 aria-[current=page]:after:-translate-x-1/2 aria-[current=page]:after:rounded-[2px] aria-[current=page]:after:bg-rb-brand-default"
              >
                {t(item.labelKey)}
              </NavLink>
            ))}
          </nav>
          <NavLink
            to={MORE_PATH}
            aria-label={t('page.workspace.nav.more')}
            title={t('page.workspace.nav.more')}
            className="grid h-[36px] w-[36px] place-items-center rounded-[8px] text-r-neutral-foot hover:bg-r-neutral-card-1 hover:text-r-neutral-title-1 aria-[current=page]:bg-rb-brand-light-1 aria-[current=page]:text-r-neutral-title-1"
          >
            <RcIconMoreCC className="h-18 w-18" />
          </NavLink>
        </div>

        <div className="flex min-w-0 items-center justify-self-end gap-8">
          <HeaderActionsSlot className="flex shrink-0 items-center gap-8 empty:hidden" />
          <AddressSwitcher />
        </div>
      </PageContainer>
    </header>
  );
};
