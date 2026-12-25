import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { useDebouncedValue } from '@/ui/hooks/useDebounceValue';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import { getAddressScanLink } from '@/utils';
import { getTokenSymbol } from '@/ui/utils/token';
import {
  SelectorDialog,
  SelectorStatus,
} from '@/ui/terminal/components/SelectorDialog';
import { TokenSecurity } from './TokenSecurity';
import { Skeleton } from './Skeleton';
import { balanceOf, formatSwapAmount } from './quotes';
import type { SwapForm } from './useSwapForm';

export function TokenSelector({
  form,
  side,
  onSelect,
  close,
}: {
  form: SwapForm;
  side: 'pay' | 'receive';
  onSelect: (id: string) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('popularity');
  const q = useDebouncedValue(search.trim(), 300);
  const {
    address,
    chain: { serverId: chainId, name: chainName, scanLink },
  } = form;
  const scope = { address, chainId };
  const list = useQuery({
    ...openapiQueryOptions('getSwapTokenList', [address, chainId], scope),
    staleTime: 10000,
  });
  const results = useQuery({
    ...openapiQueryOptions('searchToken', [address, q, chainId, true], scope),
    enabled: !!q,
    staleTime: 10000,
  });
  const query = q ? results : list;
  const rows = (query.data || []).filter((token) => token.chain === chainId);
  const shortcuts = q ? [] : rows.slice(0, 5);
  if (sort === 'balance')
    rows.sort((a, b) => b.price * b.amount - a.price * a.amount);
  const loading = query.isPending || search.trim() !== q;
  const selected = (token: TokenItem) => form[side]?.id === token.id;
  return (
    <SelectorDialog<TokenItem>
      title={t('page.swap.select-token')}
      className="h-[574px] overflow-visible rounded-term-card [&>div:first-child]:rounded-[inherit]"
      header={
        <>
          <div
            role="group"
            aria-label={t('page.terminal.network.order')}
            className="flex min-w-0 gap-16 self-stretch"
          >
            {(['popularity', 'balance'] as const).map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => setSort(item)}
                aria-pressed={item === sort}
                className="border-0 border-b-2 border-solid border-transparent py-12 text-term-caption-2 text-term-text-body aria-pressed:border-term-brand-default aria-pressed:text-term-title-1"
              >
                {t(`page.terminal.network.${item}`)}
              </button>
            ))}
          </div>
          <span className="ml-auto max-w-[28%] truncate rounded-[6px] border border-solid border-term-line-card-sm px-8 py-4 text-term-caption-1 text-term-text-body">
            {chainName || chainId}
          </span>
        </>
      }
      placeholder={t('page.swap.search-by-token-name-address')}
      search={search}
      onSearch={setSearch}
      onClose={close}
      onSelect={(token) => onSelect(token.id)}
    >
      {(choose) =>
        loading ? (
          <div aria-busy="true" className="flex flex-col gap-2 px-8 pt-10">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} className="h-[52px] w-full" />
            ))}
          </div>
        ) : query.isError ? (
          <SelectorStatus>
            <button type="button" onClick={() => query.refetch()}>
              {t('global.tryAgain')}
            </button>
          </SelectorStatus>
        ) : !rows.length ? (
          <SelectorStatus>
            {t('component.TokenSelector.noMatch')}
          </SelectorStatus>
        ) : (
          <div className="px-8 pt-10">
            {!!shortcuts.length && (
              <div className="mb-12 flex gap-6">
                {shortcuts.map((token) => (
                  <button
                    key={token.id}
                    type="button"
                    aria-pressed={selected(token)}
                    onClick={() => choose(token)}
                    className="flex h-[42px] w-[52px] min-w-0 flex-col items-center justify-center gap-2 rounded-term-element border border-solid border-transparent bg-term-card-bg-small text-term-caption-1 font-medium hover:bg-term-brand-1 aria-pressed:border-term-brand-4 aria-pressed:bg-term-brand-1"
                  >
                    {token.logo_url && (
                      <img
                        src={token.logo_url}
                        className="size-18 rounded-full"
                        alt=""
                      />
                    )}
                    <span className="max-w-full truncate">
                      {getTokenSymbol(token)}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <ul className="m-0 flex list-none flex-col gap-4 p-0">
              {rows.map((token) => {
                const balance = balanceOf(token);
                const link =
                  /^0x[\da-f]{40}$/i.test(token.id) &&
                  getAddressScanLink(scanLink, token.id);
                return (
                  <li key={token.id} className="group flex items-center gap-4">
                    <div
                      aria-current={selected(token)}
                      className="relative flex min-h-[60px] min-w-0 flex-1 items-center gap-8 rounded-term-element border border-solid border-transparent px-10 py-8 group-hover:bg-term-card-bg-small aria-[current=true]:border-term-brand-4 aria-[current=true]:bg-term-brand-1"
                    >
                      {token.logo_url && (
                        <img
                          src={token.logo_url}
                          alt=""
                          className="size-32 shrink-0 rounded-full"
                        />
                      )}
                      <button
                        type="button"
                        data-option
                        aria-current={selected(token)}
                        onClick={() => choose(token)}
                        className="flex min-w-0 flex-1 flex-col gap-4 text-left after:absolute after:inset-0 after:rounded-term-element focus-visible:after:outline-2 focus-visible:after:outline-term-brand-default"
                      >
                        <span className="w-full truncate text-term-body-14 font-medium">
                          {getTokenSymbol(token)}
                        </span>
                        <span className="w-full truncate text-term-caption-1 text-term-text-body">
                          {token.name}
                        </span>
                      </button>
                      <div className="flex max-w-[48%] flex-col items-end gap-4 text-term-caption-2">
                        <span className="max-w-full truncate">
                          {t('global.Balance')}:{' '}
                          {balance.isFinite() ? formatSwapAmount(balance) : '—'}
                        </span>
                        {link && (
                          <a
                            href={link}
                            target="_blank"
                            rel="noreferrer"
                            title={token.id}
                            className="relative text-term-caption-1 text-term-brand-default underline"
                          >
                            {token.id.slice(0, 6)}…{token.id.slice(-4)}
                          </a>
                        )}
                      </div>
                    </div>
                    <TokenSecurity token={token} />
                  </li>
                );
              })}
            </ul>
          </div>
        )
      }
    </SelectorDialog>
  );
}
