import React, { useState } from 'react';
import { Input } from 'antd';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import { Popup } from '@/ui/component';
import { findChainByServerID } from '@/utils/chain';

import { PoolTags, ProtocolLogo, TokenLogos } from './PoolVisuals';
import {
  CloseIcon,
  DownIcon,
  EmptyPoolsIcon,
  NoHoldingIcon,
  SearchIcon,
} from '../icons';
import type { StakingFilterItem, StakingPool, StakingProtocol } from '../types';
import { formatStakingPercent, formatStakingTVL } from '../utils/format';

export { ProtocolLogo };

export const getDisplayProtocol = (
  pool: StakingPool,
  protocolInfo?: StakingProtocol
): StakingProtocol => ({
  ...protocolInfo,
  ...pool.protocol,
  logo_url: pool.protocol.logo_url || protocolInfo?.logo_url,
});

export const getDisplayChain = (filterChain: StakingFilterItem) => {
  const chain = findChainByServerID(filterChain.id);

  return {
    id: filterChain.id,
    name: filterChain.name || chain?.name || filterChain.id,
    logo: filterChain.logo_url || chain?.logo,
  };
};

export const ChainLogo = ({
  chain,
  size = 20,
}: {
  chain: ReturnType<typeof getDisplayChain>;
  size?: number;
}) => {
  const style = { width: size, height: size };

  if (!chain.logo) {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-full bg-r-blue-light1 text-[10px] font-medium text-r-blue-default"
        style={style}
      >
        {(chain.name || chain.id).slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={chain.logo}
      alt={chain.name}
      className="block shrink-0 rounded-full object-cover"
      style={style}
    />
  );
};

export const StakingFilterTrigger = ({
  placeholder,
  label,
  icon,
  variant,
  active,
  disabled,
  onClick,
  onClear,
}: {
  placeholder: string;
  label?: string;
  icon?: React.ReactNode;
  variant: 'protocol' | 'chain';
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  onClear: () => void;
}) => {
  const { t } = useTranslation();
  const selected = !!label;

  return (
    <span
      className={clsx(
        'group box-border inline-flex h-32 flex-initial items-center justify-center overflow-hidden rounded-[8px] border text-12 font-medium whitespace-nowrap',
        active && !selected
          ? 'border-r-blue-default bg-r-blue-light1 text-r-blue-default'
          : 'border-transparent bg-r-neutral-card1 text-r-neutral-body',
        disabled
          ? 'opacity-60'
          : 'hover:border-r-blue-default hover:text-r-blue-default',
        !selected &&
          !disabled &&
          'active:border-r-blue-default active:bg-r-blue-light1 active:text-r-blue-default',
        selected && (variant === 'protocol' ? 'max-w-[106px]' : 'max-w-[114px]')
      )}
    >
      <button
        type="button"
        className={clsx(
          'inline-flex h-32 min-w-0 flex-auto items-center justify-center gap-2 border-0 bg-transparent pl-12 text-inherit [font:inherit] disabled:cursor-default',
          selected ? 'pr-4' : 'pr-12'
        )}
        disabled={disabled}
        onClick={selected ? onClear : onClick}
      >
        {selected ? icon : null}
        <span
          className={clsx(
            'block truncate',
            selected ? 'max-w-none min-w-0' : 'max-w-[136px]'
          )}
        >
          {selected ? label : placeholder}
        </span>
        {!selected ? (
          <span className="flex h-[14px] w-[14px] flex-[0_0_14px] items-center justify-center leading-[0] text-current">
            <DownIcon className="h-[13px] w-[13px] -translate-y-px" />
          </span>
        ) : null}
      </button>
      {selected ? (
        <button
          type="button"
          className="flex h-32 w-24 flex-[0_0_24px] items-center justify-center border-0 bg-transparent p-0 text-r-neutral-foot group-hover:text-r-blue-default"
          aria-label={t('page.staking.filter.clearFilter', {
            filter: placeholder,
          })}
          onClick={(event) => {
            event.stopPropagation();
            onClear();
          }}
        >
          <CloseIcon />
        </button>
      ) : null}
    </span>
  );
};

const HoldingRibbon = () => {
  const { t } = useTranslation();
  return (
    <span className="absolute top-0 right-0 inline-flex h-14 items-center justify-center rounded-[0_8px_0_8px] bg-r-blue-light1 px-8 pb-2 text-[10px] leading-[12px] font-semibold text-r-blue-default">
      {t('page.staking.holding')}
    </span>
  );
};

export const STAKING_LIST = 'mx-auto mt-12 w-[360px]';

// Virtuoso renders every mounted row again as the list scrolls. The props are
// stable, so memo leaves only the new rows to draw.
export const StakingPoolCard = React.memo(function StakingPoolCard({
  pool,
  protocolInfo,
}: {
  pool: StakingPool;
  /** The protocol's entry in the filter list, which can fill in its logo. */
  protocolInfo?: StakingProtocol;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <button
      type="button"
      className="staking-pool-card group relative box-border flex h-[64px] w-full items-center justify-between rounded-[8px] border border-transparent bg-r-neutral-card1 px-[11px] py-[13px] text-left hover:border-r-blue-default"
      onClick={() =>
        navigate(`/staking/detail?pool_id=${encodeURIComponent(pool.id)}`)
      }
    >
      <div className="flex min-w-0 items-center gap-[8px]">
        <TokenLogos
          tokens={pool.tokens.supplies}
          chainServerId={pool.chain_id}
          size="list"
        />
        <div className="min-w-0">
          <div className="truncate text-[15px] leading-[18px] font-medium text-r-neutral-title1">
            {pool.display_name || pool.name || pool.id}
          </div>
          <PoolTags
            pool={pool}
            protocol={getDisplayProtocol(pool, protocolInfo)}
          />
        </div>
      </div>

      <div className="shrink-0 text-right">
        <div className="text-[15px] leading-[18px] font-medium text-r-neutral-title1">
          {formatStakingTVL(pool.tvl)} {t('page.staking.metrics.tvl')}
        </div>
        <div className="mt-[2px] text-[13px] leading-[16px] text-r-neutral-foot">
          {formatStakingPercent(pool.apr)} {pool.metricLabel}
        </div>
      </div>

      {pool.is_holding ? <HoldingRibbon /> : null}
    </button>
  );
});

const SKELETON = 'rounded-full bg-(--staking-skeleton-bg)';

export const StakingSkeleton = () => (
  <div className={clsx(STAKING_LIST, 'flex flex-col gap-[6px]')}>
    {Array.from({ length: 7 }).map((_, index) => (
      <div
        key={index}
        className="staking-skeleton-row flex h-[64px] items-center rounded-[8px] bg-r-neutral-card1 px-12 py-14"
      >
        <div className={clsx(SKELETON, 'h-[34px] w-[34px]')} />
        <div className="ml-8 flex min-w-0 flex-auto flex-col gap-6">
          <div className={clsx(SKELETON, 'h-16 w-[78px]')} />
          <div className="flex gap-4">
            {[0, 1, 2].map((tag) => (
              <span key={tag} className={clsx(SKELETON, 'h-14 w-[32px]')} />
            ))}
          </div>
        </div>
        <div className="flex flex-[0_0_100px] flex-col items-end gap-6">
          <div className={clsx(SKELETON, 'h-16 w-[92px]')} />
          <span className={clsx(SKELETON, 'h-14 w-[72px]')} />
        </div>
      </div>
    ))}
  </div>
);

export const StakingEmpty = ({
  search,
  myHoldingOnly,
  hasActiveFilter,
  description,
  compact,
}: {
  search: string;
  myHoldingOnly: boolean;
  hasActiveFilter?: boolean;
  description?: string;
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const hasSearch = !!search.trim();
  const text =
    description ||
    (myHoldingOnly
      ? t('page.staking.empty.noHoldingsFound')
      : hasSearch || hasActiveFilter
        ? t('page.staking.empty.noPoolsFound')
        : t('page.staking.empty.noStakingPoolsFound'));

  return (
    <div
      className={clsx(
        'mx-auto flex w-[362px] flex-col items-center justify-center text-r-neutral-foot',
        compact ? 'h-[220px]' : 'mt-12 h-[416px]'
      )}
    >
      <NoHoldingIcon />
      <div className="mt-16 text-14 leading-[17px] font-normal text-r-neutral-foot">
        {text}
      </div>
    </div>
  );
};

export interface StakingSelectorItem {
  id: string;
  name: string;
  logo: React.ReactNode;
  holding?: boolean;
}

export const StakingSelectorPopup = ({
  visible,
  placeholder,
  emptyText,
  items,
  selectedId,
  onClose,
  onSelect,
}: {
  visible: boolean;
  placeholder: string;
  emptyText: string;
  items: StakingSelectorItem[];
  selectedId?: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}) => {
  const [search, setSearch] = useState('');
  const keyword = search.trim().toLowerCase();
  const filtered = keyword
    ? items.filter(
        (item) =>
          item.name.toLowerCase().includes(keyword) ||
          item.id.toLowerCase().includes(keyword)
      )
    : items;
  const close = (id?: string) => {
    setSearch('');
    if (id) onSelect(id);
    else onClose();
  };

  return (
    <Popup
      open={visible}
      size={540}
      isNew
      isSupportDarkMode
      className="staking-selector-popup"
      classNames={{
        section: 'staking-selector-popup-section',
        body: 'staking-selector-popup-drawer-body',
      }}
      onCancel={() => close()}
    >
      <div className="flex h-full flex-col gap-12">
        <Input
          className="staking-selector-search h-[44px]"
          classNames={{
            root: 'staking-selector-search-root',
            input: 'staking-selector-search-input',
            prefix: 'text-r-neutral-foot',
          }}
          prefix={
            <span className="flex text-r-neutral-foot">
              <SearchIcon />
            </span>
          }
          placeholder={placeholder}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        <div className="flex min-h-0 flex-auto flex-col gap-8 overflow-y-auto">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              className={clsx(
                'relative box-border flex min-h-[60px] w-full items-center gap-8 rounded-[8px] border px-[11px] py-[13px] text-left',
                selectedId === item.id
                  ? 'border-r-blue-default bg-r-blue-light1'
                  : 'border-transparent bg-r-neutral-card1 hover:border-r-blue-default active:border-r-blue-default active:bg-r-blue-light1'
              )}
              onClick={() => close(item.id)}
            >
              {item.logo}
              <span className="min-w-0 truncate text-[15px] leading-[18px] font-medium text-r-neutral-title1">
                {item.name}
              </span>
              {item.holding ? <HoldingRibbon /> : null}
            </button>
          ))}

          {!filtered.length ? (
            <div className="flex min-h-[220px] flex-auto flex-col items-center justify-center gap-12 text-15 font-medium text-r-neutral-foot">
              <EmptyPoolsIcon />
              <div>{emptyText}</div>
            </div>
          ) : null}
        </div>
      </div>
    </Popup>
  );
};
