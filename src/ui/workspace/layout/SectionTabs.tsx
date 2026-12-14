import React from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import type { WorkspacePage } from '../routes';

/** The row of tabs of a section that has them (Trade, Security). */
export const SectionTabs = ({
  labelKey,
  pages,
}: {
  labelKey: string;
  pages: WorkspacePage[];
}) => {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t(labelKey)}
      className="mb-20 flex gap-[clamp(8px,2.3vw,34px)] overflow-x-auto border-b border-solid border-r-neutral-line"
    >
      {pages.map(({ path, labelKey: pageLabelKey, Icon }) => (
        <NavLink
          key={path}
          to={path}
          className="inline-flex shrink-0 items-center gap-8 border-b-2 border-solid border-transparent px-2 pt-8 pb-[11px] text-14 leading-[20px] font-semibold whitespace-nowrap text-r-neutral-foot hover:text-r-neutral-title-1 aria-[current=page]:border-rb-brand-default aria-[current=page]:text-rb-brand-default"
        >
          {Icon ? <Icon className="shrink-0" /> : null}
          {t(pageLabelKey)}
        </NavLink>
      ))}
    </nav>
  );
};
