import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, matchPath, NavLink, useLocation } from 'react-router';
import IconAdd from 'ui/assets/terminal/nav-add.svg';
import IconLogo from 'ui/assets/terminal/nav-logo.svg';
import IconMoreActive from 'ui/assets/terminal/nav-more-active.svg';
import IconMore from 'ui/assets/terminal/nav-more.svg';
import { DEFAULT_PATH, MORE_PATH, PRIMARY_NAV } from '../routes';
import { AddressSwitcher } from './AddressSwitcher';
import { AntiPhishingMarkButton } from './AntiPhishingMark';
import { PageContainer } from './PageContainer';

const ADD_WALLET_PATH = `${MORE_PATH}/add-wallet`;

export const TerminalHeader = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  // More pages belong to no section, so they show no tools.
  const section = PRIMARY_NAV.find((item) =>
    matchPath({ path: item.path, end: false }, pathname)
  );
  const tools = section?.headerTools ?? [];
  const fullWidth = Boolean(section?.fullWidth);

  return (
    <header className="shrink-0 font-term">
      <PageContainer
        fullWidth={fullWidth}
        className="grid h-[60px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-12"
      >
        <div className="flex max-w-full min-w-0 items-center gap-12 justify-self-start">
          <Link
            to={DEFAULT_PATH}
            className="flex min-w-0 items-center gap-6 hover:opacity-80"
          >
            <span className="grid h-[36px] w-[36px] shrink-0 place-items-center">
              <img
                src={IconLogo}
                alt=""
                className="h-[25.0541px] w-[28.8581px] translate-x-[0.43px] -translate-y-[0.47px]"
              />
            </span>
            <span className="truncate text-term-body-16 font-bold text-term-brand-default">
              {t('page.terminal.brand')}
            </span>
          </Link>
          {/* Shrinks last: the brand name truncates before the mark does. */}
          <AntiPhishingMarkButton />
        </div>

        <div className="flex items-center gap-8">
          <nav
            aria-label={t('page.terminal.nav.label')}
            className="flex items-center gap-8 rounded-[22px] border border-solid border-term-line-card-lg bg-term-card-bg-medium p-4"
          >
            {PRIMARY_NAV.map((item) => (
              // Every tab keeps the active tab's border, transparent, and the
              // width of its bold label, so selecting one never resizes the bar.
              <NavLink
                key={item.path}
                to={item.path}
                className="grid justify-items-center rounded-[20px] border border-solid border-transparent px-[9px] py-[5px] text-term-body-16 font-medium whitespace-nowrap text-term-text-foot hover:text-term-text-body aria-[current=page]:border-term-brand-disable aria-[current=page]:bg-term-brand-2 aria-[current=page]:font-bold aria-[current=page]:text-term-text-body"
              >
                <span className="col-start-1 row-start-1">
                  {t(item.labelKey)}
                </span>
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1 font-bold"
                >
                  {t(item.labelKey)}
                </span>
              </NavLink>
            ))}
          </nav>
          <NavLink
            to={MORE_PATH}
            aria-label={t('page.terminal.nav.more')}
            title={t('page.terminal.nav.more')}
            className="group grid h-[32px] w-[32px] place-items-center rounded-term-element hover:bg-term-card-bg-small aria-[current=page]:border aria-[current=page]:border-solid aria-[current=page]:border-term-brand-disable aria-[current=page]:bg-term-brand-2"
          >
            <img
              src={IconMore}
              alt=""
              className="h-[17.5996px] w-[17.5996px] translate-x-[0.5px] group-aria-[current=page]:hidden"
            />
            <img
              src={IconMoreActive}
              alt=""
              className="hidden h-[17.5996px] w-[17.5996px] group-aria-[current=page]:block"
            />
          </NavLink>
        </div>

        {tools.length ? (
          <div className="flex max-w-full min-w-0 items-center gap-8 justify-self-end">
            {tools.includes('addWallet') ? (
              <Link
                to={ADD_WALLET_PATH}
                aria-label={t('page.terminal.nav.addAddress')}
                title={t('page.terminal.nav.addAddress')}
                className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small hover:border-term-line-card-sm"
              >
                <img src={IconAdd} alt="" className="h-20 w-20" />
              </Link>
            ) : null}
            {tools.includes('perpsDeposit') ? (
              // As tall as the address switcher beside it. It will open the
              // Perps page's deposit dialog, which is not built yet; until
              // then it is disabled.
              <button
                type="button"
                disabled
                className="h-[36px] shrink-0 cursor-pointer rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small px-14 font-term text-term-body-14 font-bold whitespace-nowrap text-term-text-body enabled:hover:border-term-line-card-sm disabled:cursor-not-allowed disabled:text-term-text-sec"
              >
                {t('page.terminal.nav.deposit')}
              </button>
            ) : null}
            {tools.includes('addressSwitcher') ? <AddressSwitcher /> : null}
          </div>
        ) : null}
      </PageContainer>
    </header>
  );
};
