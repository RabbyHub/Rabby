import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/ui/utils/cn';
import {
  RcIconPinCC,
  RcIconPinFillCC,
  RcIconSearchCC,
  RcIconSidebarCollapseCC,
} from 'ui/assets/terminal';
import { DAPP_CATEGORIES, DAPPS, Dapp, dappHost, findDapp } from './catalog';
import { DappLogo } from './DappLogo';
import { usePinnedDapps } from './usePinnedDapps';

export const DAPPS_PATH = '/dapps';
const DIRECTORY_ID = 'terminal-dapp-directory';

const categoryKey = (category: string) =>
  `page.terminal.dapps.categories.${category}`;

/**
 * The list of websites, by category, with search and pins. Collapsed, it
 * keeps only the button that opens it again, and the site takes the width.
 */
export const DappDirectory = ({
  open,
  onToggle,
  activeId,
  logos,
}: {
  open: boolean;
  onToggle: () => void;
  activeId?: string;
  logos: Map<string, string>;
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const { pinned, togglePin } = usePinnedDapps();

  const groups = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const matches = (dapp: Dapp) =>
      !needle ||
      [dapp.name, t(categoryKey(dapp.category)), dappHost(dapp)].some((value) =>
        value.toLocaleLowerCase().includes(needle)
      );
    const pinnedDapps = pinned
      .map(findDapp)
      .filter((dapp): dapp is Dapp => !!dapp && matches(dapp));
    return [
      {
        key: 'pinned',
        title: t('page.terminal.dapps.pinned'),
        dapps: pinnedDapps,
      },
      ...DAPP_CATEGORIES.map((category) => ({
        key: category,
        title: t(categoryKey(category)),
        // A pinned site is listed under Pinned only.
        dapps: DAPPS.filter(
          (dapp) =>
            dapp.category === category &&
            !pinned.includes(dapp.id) &&
            matches(dapp)
        ),
      })),
    ].filter((group) => group.dapps.length);
  }, [pinned, query, t]);

  const toggleLabel = t(
    open ? 'page.terminal.dapps.collapse' : 'page.terminal.dapps.expand'
  );

  return (
    <nav
      id={DIRECTORY_ID}
      aria-label={t('page.terminal.dapps.directory')}
      className="flex min-h-0 flex-col gap-12 rounded-term-card border border-solid border-term-card-bg-small bg-term-card-bg-large p-12"
    >
      <div className="flex shrink-0 gap-8">
        {open ? (
          <label className="flex h-40 min-w-0 flex-1 items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-[11px] text-term-text-foot focus-within:border-term-brand-default">
            <RcIconSearchCC className="h-16 w-16 shrink-0" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('page.terminal.dapps.search')}
              placeholder={t('page.terminal.dapps.search')}
              autoComplete="off"
              spellCheck={false}
              className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-term-body-14 text-term-title-1 outline-none placeholder:text-term-text-info"
            />
          </label>
        ) : null}
        <button
          type="button"
          onClick={onToggle}
          aria-controls={DIRECTORY_ID}
          aria-expanded={open}
          aria-label={toggleLabel}
          title={toggleLabel}
          className="grid h-40 w-40 shrink-0 place-items-center rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-large text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
        >
          <RcIconSidebarCollapseCC
            className={cn('h-24 w-24', !open && 'rotate-180')}
          />
        </button>
      </div>

      {open ? (
        // Reaches the card's edges, so rows scroll under them and the 4px
        // scrollbar sits in the card's padding.
        <div className="-mr-12 -mb-12 flex min-h-0 flex-1 flex-col gap-12 overflow-y-auto pr-8 pb-12 [scrollbar-gutter:stable]">
          {groups.length ? (
            groups.map((group) => (
              <section key={group.key}>
                <h2 className="m-0 px-12 py-4 text-term-caption-1 font-medium text-term-text-sec">
                  {group.title}
                </h2>
                <ul className="flex flex-col">
                  {group.dapps.map((dapp) => (
                    <DappRow
                      key={dapp.id}
                      dapp={dapp}
                      logos={logos}
                      active={dapp.id === activeId}
                      pinned={pinned.includes(dapp.id)}
                      onTogglePin={togglePin}
                    />
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <p className="m-0 px-12 py-8 text-term-body-14 text-term-text-foot">
              {t('page.terminal.dapps.noResults')}
            </p>
          )}
        </div>
      ) : null}
    </nav>
  );
};

const DappRow = ({
  dapp,
  logos,
  active,
  pinned,
  onTogglePin,
}: {
  dapp: Dapp;
  logos: Map<string, string>;
  active: boolean;
  pinned: boolean;
  onTogglePin: (id: string) => void;
}) => {
  const { t } = useTranslation();
  const pinLabel = t(
    pinned ? 'page.terminal.dapps.unpin' : 'page.terminal.dapps.pin',
    { name: dapp.name }
  );

  return (
    // The border is always there, so selecting a row only recolors it.
    <li
      className={cn(
        'group relative flex h-[52px] shrink-0 items-center gap-10 rounded-term-element border border-solid px-[11px]',
        active
          ? 'border-term-brand-disable bg-term-brand-1'
          : 'border-transparent hover:bg-term-card-bg-large'
      )}
    >
      <DappLogo dapp={dapp} logos={logos} size={28} className="rounded-[7px]" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-4">
          {/* Its ::after covers the row, so a click anywhere on it opens the
              site; a click on the open site closes it. */}
          <Link
            to={active ? DAPPS_PATH : `${DAPPS_PATH}/${dapp.id}`}
            aria-current={active ? 'page' : undefined}
            className="min-w-0 truncate text-term-body-16 font-medium text-term-text-body outline-none after:absolute after:-inset-px after:rounded-term-element hover:text-term-text-body focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-term-brand-default"
          >
            {dapp.name}
          </Link>
          <button
            type="button"
            aria-pressed={pinned}
            aria-label={pinLabel}
            title={pinLabel}
            onClick={() => onTogglePin(dapp.id)}
            className={cn(
              'relative z-10 grid h-20 w-20 shrink-0 place-items-center rounded-[4px] hover:bg-term-card-bg-small',
              pinned
                ? 'text-term-brand-default'
                : 'text-term-text-foot opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
            )}
          >
            {pinned ? (
              <RcIconPinFillCC className="h-16 w-16" />
            ) : (
              <RcIconPinCC className="h-16 w-16" />
            )}
          </button>
        </div>
        <span className="truncate text-term-caption-1 font-normal text-term-text-foot">
          {dappHost(dapp)}
        </span>
      </div>
    </li>
  );
};
