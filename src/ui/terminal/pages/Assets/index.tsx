import React from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The Assets page: four modules on the design's 2:1 grid (864px and 432px in
 * the 1316px column). The top row is 191px high. The bottom row takes the
 * rest of the window, at least 360px (the token list's header and five
 * rows); below that the page scrolls. Each module is a placeholder for now.
 */
const AssetsPage = () => {
  const { t } = useTranslation();

  return (
    <div className="grid flex-1 grid-cols-[minmax(0,2fr)_minmax(0,1fr)] grid-rows-[191px_minmax(360px,1fr)] gap-20">
      <ModulePlaceholder title={t('page.terminal.assets.balance')} />
      <ModulePlaceholder title={t('page.terminal.assets.shortcuts')} />
      <ModulePlaceholder title={t('page.terminal.assets.tokens')} />
      <ModulePlaceholder title={t('page.terminal.assets.history')} />
    </div>
  );
};

/** A module's card, with only its title until the module is built. */
const ModulePlaceholder = ({ title }: { title: string }) => (
  <section className="rounded-term-card border border-solid border-term-line-card-lg bg-term-card-bg-large p-16">
    <h2 className="m-0 flex h-[36px] items-center px-12 text-term-body-14 font-bold text-term-title-1">
      {title}
    </h2>
  </section>
);

export default AssetsPage;
