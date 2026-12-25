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
  if (sources.query.isPending) return <Skeleton />;
  if (sources.query.isError)
    return (
      <button onClick={() => sources.query.refetch()}>
        {t('global.tryAgain')}
      </button>
    );
  return (
    <>
      {(['enabled', 'disabled'] as const).map((group) => (
        <section key={group} className="mt-24 mb-40">
          <h3 className="mb-12 text-term-body-16 font-medium text-term-text-foot">
            {t(`page.terminal.trade.${group}`)}
          </h3>
          <div className="grid grid-cols-3 gap-12">
            {sources[group].map((id) => (
              <button
                key={id}
                onClick={() => sources.toggle(id)}
                aria-pressed={group === 'enabled'}
                className="flex h-[50px] items-center gap-10 rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-small px-12 text-term-body-16 text-term-text-body hover:border-term-brand-4 hover:bg-term-brand-1 aria-[pressed=false]:opacity-40"
              >
                <img
                  className="h-24 w-24 rounded-full"
                  src={DEX[id].logo}
                  alt=""
                />
                {DEX[id].name}
              </button>
            ))}
            {!sources[group].length && (
              <span className="text-term-text-foot">—</span>
            )}
          </div>
        </section>
      ))}
    </>
  );
}
