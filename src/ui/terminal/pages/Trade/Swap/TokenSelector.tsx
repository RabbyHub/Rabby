import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@/ui/hooks/useDebounceValue';
import { openapiQueryOptions } from '@/ui/query/openapiQuery';
import {
  SelectorDialog,
  SelectorLoading,
  SelectorOption,
  SelectorStatus,
} from '@/ui/terminal/components/SelectorDialog';
import { TokenRow } from '@/ui/terminal/components/TokenPicker';
import { getTokenSymbol } from '@/ui/utils/token';
import { TokenSecurity } from './TokenSecurity';
import type { SwapForm } from './useSwapForm';

export function TokenSelector({
  form,
  side,
  close,
}: {
  form: SwapForm;
  side: 'pay' | 'receive';
  close: () => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState(side === 'pay' ? 'balance' : 'popularity');
  const q = useDebouncedValue(search.trim(), 300);
  const {
    address,
    chain: { serverId: chainId },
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
  const tokens = (query.data || []).filter((token) => token.chain === chainId);
  const popular = tokens.slice(0, 5);
  if (sort === 'balance')
    tokens.sort((a, b) => b.price * b.amount - a.price * a.amount);
  return (
    <SelectorDialog<string>
      title={t('page.swap.select-token')}
      placeholder={t('page.swap.search-by-token-name-address')}
      search={search}
      onSearch={setSearch}
      onClose={close}
      onSelect={(id) => form.select(side, id)}
    >
      {(select) => (
        <>
          <div className="flex gap-12 px-12 py-8">
            {['popularity', 'balance'].map((mode) => (
              <button
                key={mode}
                aria-pressed={sort === mode}
                onClick={() => setSort(mode)}
                className="text-term-text-foot aria-pressed:text-term-title-1"
              >
                {t(`page.terminal.network.${mode}`)}
              </button>
            ))}
          </div>
          {query.isPending || search.trim() !== q ? (
            <SelectorLoading />
          ) : query.isError ? (
            <SelectorStatus>
              <button onClick={() => query.refetch()}>
                {t('global.tryAgain')}
              </button>
            </SelectorStatus>
          ) : !tokens.length ? (
            <SelectorStatus>{t('page.swap.no-quote-found')}</SelectorStatus>
          ) : (
            <>
              {!q && (
                <div className="flex gap-8 p-8">
                  {popular.map((token) => (
                    <button
                      className="truncate rounded-term-element bg-term-card-bg-small p-8"
                      key={token.id}
                      onClick={() => select(token.id)}
                    >
                      {getTokenSymbol(token)}
                    </button>
                  ))}
                </div>
              )}
              <ul>
                {tokens.map((token) => (
                  <SelectorOption
                    key={token.id}
                    selected={form[side]?.id === token.id}
                    onClick={() => select(token.id)}
                  >
                    <TokenRow
                      token={token}
                      usdValue={token.price * token.amount}
                    />
                    <span
                      className="max-w-[90px] truncate text-term-caption-1 text-term-text-foot"
                      title={token.id}
                    >
                      {token.id}
                    </span>
                    <TokenSecurity token={token} />
                  </SelectorOption>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </SelectorDialog>
  );
}
