import React from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import type { TerminalPage } from '../routes';

/**
 * The row of tabs of a section that has them (Trade, Security): the spec's
 * second-level tab (Figma 284:6294), with no divider under the row.
 */
export const SectionTabs = ({
  labelKey,
  pages,
}: {
  labelKey: string;
  pages: TerminalPage[];
}) => {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t(labelKey)}
      className="mb-20 flex gap-8 overflow-x-auto font-term"
    >
      {pages.map(({ path, labelKey: pageLabelKey, Icon }) => (
        // Every tab keeps the width of its bold label, so selecting one never
        // moves the others.
        <NavLink
          key={path}
          to={path}
          className="relative flex shrink-0 items-center gap-4 rounded-[4px] px-6 py-8 text-term-caption-1 font-medium whitespace-nowrap text-term-text-sec after:absolute after:bottom-0 after:left-1/2 after:h-2 after:w-40 after:-translate-x-1/2 after:rounded-[2px] hover:text-term-text-body focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default aria-[current=page]:font-bold aria-[current=page]:text-term-text-body aria-[current=page]:after:bg-term-brand-default"
        >
          {Icon ? <Icon className="h-16 w-16 shrink-0" /> : null}
          <span className="grid">
            <span className="col-start-1 row-start-1">{t(pageLabelKey)}</span>
            <span
              aria-hidden="true"
              className="invisible col-start-1 row-start-1 font-bold"
            >
              {t(pageLabelKey)}
            </span>
          </span>
        </NavLink>
      ))}
    </nav>
  );
};
