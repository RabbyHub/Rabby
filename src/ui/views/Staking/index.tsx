import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Switch, message } from 'antd';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { Virtuoso } from 'react-virtuoso';

import { PageHeader } from '@/ui/component';
import { useDebouncedValue } from '@/ui/hooks/useDebounceValue';
import { useRabbySelector } from '@/ui/store';

import { SearchIcon } from './icons';
import {
  ChainLogo,
  ProtocolLogo,
  STAKING_LIST,
  StakingEmpty,
  StakingFilterTrigger,
  StakingPoolCard,
  StakingSelectorPopup,
  StakingSkeleton,
  getDisplayChain,
} from './components/ListSections';
import { useRefreshListAfterTx } from './hooks/useRefreshListAfterTx';
import {
  stakingFiltersQueryOptions,
  stakingPoolsQueryOptions,
} from './queries';
import type { StakingListFilters } from './queries';
import './style.css';

const QUERY_KEYS = {
  q: 'q',
  chainId: 'chain_id',
  protocolId: 'protocol_id',
  holdingOnly: 'holding_only',
} as const;

const parseFilters = (search: string): StakingListFilters => {
  const params = new URLSearchParams(search);
  const holding = params.get(QUERY_KEYS.holdingOnly);
  return {
    q: params.get(QUERY_KEYS.q) || '',
    chainId: params.get(QUERY_KEYS.chainId) || undefined,
    protocolId: params.get(QUERY_KEYS.protocolId) || undefined,
    holdingOnly: holding === '1' || holding === 'true',
  };
};

const toSearch = (filters: StakingListFilters) => {
  const params = new URLSearchParams();
  if (filters.q) params.set(QUERY_KEYS.q, filters.q);
  if (filters.chainId) params.set(QUERY_KEYS.chainId, filters.chainId);
  if (filters.protocolId) params.set(QUERY_KEYS.protocolId, filters.protocolId);
  if (filters.holdingOnly) params.set(QUERY_KEYS.holdingOnly, '1');
  const search = params.toString();
  return search ? `?${search}` : '';
};

const Staking = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const address = useRabbySelector(
    (state) => state.account.currentAccount?.address
  );
  const filters = useMemo(() => parseFilters(location.search), [
    location.search,
  ]);
  const [search, setSearch] = useState(filters.q);
  const q = useDebouncedValue(search, 300);
  const [selector, setSelector] = useState<'protocol' | 'chain'>();

  const setFilters = (patch: Partial<StakingListFilters>) =>
    navigate(
      {
        pathname: location.pathname,
        search: toSearch({ ...filters, ...patch }),
        hash: location.hash,
      },
      { replace: true, state: location.state }
    );

  const listFilters = { ...filters, q };
  const filtersQuery = useQuery(stakingFiltersQueryOptions(address));
  const poolsQuery = useQuery({
    ...stakingPoolsQueryOptions(address, listFilters),
    placeholderData: keepPreviousData,
  });
  useRefreshListAfterTx(address, poolsQuery, filters.holdingOnly);
  const protocols = filtersQuery.data?.protocols || [];
  const chains = filtersQuery.data?.chains || [];
  const pools = poolsQuery.data || [];

  const protocolMap = Object.fromEntries(protocols.map((p) => [p.id, p]));
  const selectedProtocol = filters.protocolId
    ? protocolMap[filters.protocolId] || { id: filters.protocolId }
    : undefined;
  const selectedChain = filters.chainId
    ? getDisplayChain(
        chains.find((chain) => chain.id === filters.chainId) || {
          id: filters.chainId,
        }
      )
    : undefined;
  const holdingProtocolIds = new Set(
    pools.filter((pool) => pool.is_holding).map((pool) => pool.protocol.id)
  );

  useEffect(() => {
    if (filtersQuery.isError || poolsQuery.isError) {
      message.error(t('page.staking.error.failedLoadData'));
    }
  }, [filtersQuery.isError, poolsQuery.isError, t]);

  return (
    <div className="staking-list-page min-h-screen bg-r-neutral-bg2 text-r-neutral-title1">
      <PageHeader
        fixed
        contentClassName="h-[60px] mb-0"
        wrapperClassName="bg-r-neutral-bg2"
        forceShowBack
        isShowAccount
      >
        {t('page.staking.title')}
      </PageHeader>

      <div className="px-[20px]">
        <Input
          className="staking-search h-[44px]"
          prefix={
            <span className="flex text-r-neutral-foot">
              <SearchIcon />
            </span>
          }
          placeholder={t('page.staking.searchToken')}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setFilters({ q: event.target.value.trim() });
          }}
          allowClear
          classNames={{
            root: 'staking-search-root',
            input: 'staking-search-input',
            prefix: 'text-r-neutral-foot',
            clear: 'text-r-neutral-foot',
          }}
        />

        <div className="mt-[12px] flex h-[32px] items-center justify-between">
          <div className="flex max-w-[228px] min-w-0 flex-[0_1_228px] items-center gap-8 overflow-hidden">
            <StakingFilterTrigger
              placeholder={t('page.staking.filter.allProtocol')}
              variant="protocol"
              active={selector === 'protocol'}
              label={selectedProtocol?.name || selectedProtocol?.id}
              icon={
                selectedProtocol ? (
                  <ProtocolLogo protocol={selectedProtocol} size={14} />
                ) : null
              }
              disabled={filtersQuery.isPending}
              onClick={() => setSelector('protocol')}
              onClear={() => setFilters({ protocolId: undefined })}
            />
            <StakingFilterTrigger
              placeholder={t('page.staking.filter.allChains')}
              variant="chain"
              active={selector === 'chain'}
              label={selectedChain?.name}
              icon={
                selectedChain ? (
                  <ChainLogo chain={selectedChain} size={14} />
                ) : null
              }
              disabled={filtersQuery.isPending}
              onClick={() => setSelector('chain')}
              onClear={() => setFilters({ chainId: undefined })}
            />
          </div>
          <div className="flex w-[100px] shrink-0 items-center gap-4">
            <span className="flex-none whitespace-nowrap text-[12px] leading-[14px] font-medium text-r-neutral-body">
              {t('page.staking.myHolding')}
            </span>
            <Switch
              size="small"
              className="staking-holding-switch"
              classNames={{ indicator: 'staking-holding-switch-handle' }}
              checked={filters.holdingOnly}
              disabled={!address}
              onChange={(holdingOnly) => setFilters({ holdingOnly })}
            />
          </div>
        </div>
      </div>

      <StakingSelectorPopup
        visible={selector === 'protocol'}
        placeholder={t('page.staking.filter.searchProtocol')}
        emptyText={t('page.staking.empty.noProtocols')}
        selectedId={filters.protocolId}
        items={protocols.map((protocol) => ({
          id: protocol.id,
          name: protocol.name || protocol.id,
          logo: <ProtocolLogo protocol={protocol} size={32} />,
          holding: protocol.is_holding || holdingProtocolIds.has(protocol.id),
        }))}
        onClose={() => setSelector(undefined)}
        onSelect={(protocolId) => {
          setFilters({ protocolId });
          setSelector(undefined);
        }}
      />
      <StakingSelectorPopup
        visible={selector === 'chain'}
        placeholder={t('page.staking.filter.searchChain')}
        emptyText={t('page.staking.empty.noChains')}
        selectedId={filters.chainId}
        items={chains.map((filterChain) => {
          const chain = getDisplayChain(filterChain);
          return {
            id: chain.id,
            name: chain.name,
            logo: <ChainLogo chain={chain} size={32} />,
          };
        })}
        onClose={() => setSelector(undefined)}
        onSelect={(chainId) => {
          setFilters({ chainId });
          setSelector(undefined);
        }}
      />

      <div className="pb-[10px]">
        {poolsQuery.isPending ? (
          <StakingSkeleton />
        ) : poolsQuery.isError ? (
          <div className="mx-[20px] mt-[48px] flex flex-col items-center">
            <StakingEmpty
              search=""
              myHoldingOnly={false}
              description={t('page.staking.error.failedLoadPools')}
              compact
            />
            <Button className="mt-[12px]" onClick={() => poolsQuery.refetch()}>
              {t('page.staking.actions.retry')}
            </Button>
          </div>
        ) : pools.length ? (
          <Virtuoso
            className={STAKING_LIST}
            // #root, not the window, scrolls in the popup and tab pages.
            customScrollParent={document.getElementById('root') ?? undefined}
            data={pools}
            initialItemCount={Math.min(pools.length, 10)}
            // Rows render a frame behind the scroll. Without rows past the
            // edge, a fast scroll shows the background there.
            increaseViewportBy={1000}
            computeItemKey={(_, pool) => pool.id}
            itemContent={(_, pool) => (
              // The gap is padding inside the row Virtuoso measures; a margin
              // would collapse out of it. Every row has it, because Virtuoso
              // estimates the list's height from the first one.
              <div className="pb-[6px]">
                <StakingPoolCard
                  pool={pool}
                  protocolInfo={protocolMap[pool.protocol.id]}
                />
              </div>
            )}
          />
        ) : (
          <StakingEmpty
            search={q}
            myHoldingOnly={filters.holdingOnly}
            hasActiveFilter={!!filters.chainId || !!filters.protocolId}
          />
        )}
      </div>
    </div>
  );
};

export default Staking;
