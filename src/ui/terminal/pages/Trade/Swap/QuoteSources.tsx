import React from 'react';
import { useTranslation } from 'react-i18next';
import { DEX } from '@/constant';
import { Skeleton } from './Skeleton';
import type { useSwapSources } from './useSwapSources';

export function QuoteSources({
  sources,
}: {
  sources: ReturnType<typeof useSwapSources>;
}) {
  const { t } = useTranslation();
  if (sources.query.isPending)
    return (
      <div aria-busy="true" className="flex flex-col gap-2">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-[50px] w-full" />
        ))}
      </div>
    );
  if (sources.query.isError)
    return (
      <button
        type="button"
        className="text-term-brand-default hover:underline"
        onClick={() => sources.query.refetch()}
      >
        {t('global.tryAgain')}
      </button>
    );
  return (
    <>
      {(['enabled', 'disabled'] as const).map((group) => (
        <section key={group} className="[&+section]:mt-40">
          <h3 className="mb-12 mt-0 text-term-body-16 font-bold text-term-text-foot">
            {t(`page.terminal.trade.${group}`)}
          </h3>
          <div className="grid min-h-[50px] grid-cols-3 gap-12 max-[540px]:grid-cols-2">
            {sources[group].map((id) => {
              const dex = DEX[id];
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={group === 'enabled'}
                  onClick={() => sources.toggle(id)}
                  className="flex h-[50px] min-w-0 items-center gap-8 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 text-term-body-16 text-term-text-body opacity-40 hover:border-term-brand-disable hover:bg-term-brand-1 hover:font-bold hover:text-term-title-1 hover:opacity-100 focus-visible:border-term-brand-disable focus-visible:bg-term-brand-1 focus-visible:font-bold focus-visible:text-term-title-1 focus-visible:opacity-100 aria-pressed:opacity-100"
                >
                  <img
                    src={dex.logo}
                    alt=""
                    className="size-24 shrink-0 rounded-full"
                  />
                  <span className="truncate" title={dex.name}>
                    {dex.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
