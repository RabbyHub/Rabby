import { ReactComponent as RcIconCloseCC } from '@/ui/assets/component/close-cc.svg';
import React, { useCallback, useMemo, useState } from 'react';
import { Popover } from 'antd';
import { useTranslation } from 'react-i18next';
import { ReactComponent as Star } from '@/ui/assets/perps/IconFavoriteStarCC.svg';
import { splitNumberByStep, useWallet } from '@/ui/utils';
import { cn } from '@/ui/utils/cn';
import { useTerminalPerpsStore as store } from '../../store';
import type { MarketData } from '../../types';
import { field, Pair, SortIcon, surface, tabClass } from '../common';
import { terminalPerpsToast as toast } from '../PerpsToast';

type SortField =
  | 'name'
  | 'markPx'
  | 'change'
  | 'funding'
  | 'dayNtlVlm'
  | 'openInterest';
type SortOrder = 'asc' | 'desc';

const CATEGORY_ALL_ID = '__all__';

const DROPDOWN_COLUMNS =
  'grid grid-cols-[24px_1.6fr_0.9fr_1.4fr_0.8fr_0.9fr_0.9fr] items-center gap-8 text-right tabular-nums';

function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '$0.00';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

function calcChangePct(m: MarketData): number {
  const mark = Number(m.markPx || 0);
  const prev = Number(m.prevDayPx || 0);
  if (!mark || !prev) return 0;
  return ((mark - prev) / prev) * 100;
}

// Mounted ONLY while the dropdown is open so sorting and rendering 200+ market
// rows never runs on every marketData WS update while closed.
function CoinSelectorContent({
  onSelect,
  toggleFavorite,
}: {
  onSelect: (coin: string) => void;
  toggleFavorite: (targetCoin: string, e: React.MouseEvent) => void;
}) {
  const { t, i18n } = useTranslation();
  const markets = store((s) => s.marketData);
  const categoriesMeta = store((s) => s.marketDataCategories);
  const stars = store((s) => s.favoritedCoins);

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    CATEGORY_ALL_ID
  );
  const [sortField, setSortField] = useState<SortField>('dayNtlVlm');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const handleSort = useCallback((fieldKey: SortField) => {
    setSortField((prevField) => {
      if (prevField === fieldKey) {
        setSortOrder((prevOrder) => (prevOrder === 'asc' ? 'desc' : 'asc'));
        return prevField;
      }
      setSortOrder('desc');
      return fieldKey;
    });
  }, []);

  const visibleCategories = useMemo(() => {
    const present = new Set<string>();
    markets.forEach((m) => {
      if (m.categoryId) present.add(m.categoryId);
    });
    const lang = i18n?.language || 'en';
    const backendTabs =
      categoriesMeta.length > 0
        ? categoriesMeta
            .filter((c) => !c.is_disable && present.has(c.id))
            .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
            .map((c) => ({
              id: c.id,
              label: c.translations?.[lang] || c.name,
            }))
        : Array.from(present).map((id) => ({ id, label: id }));
    return [
      {
        id: CATEGORY_ALL_ID,
        label: t('page.perpsPro.chatArea.categoryAll'),
      },
      ...backendTabs,
    ];
  }, [categoriesMeta, markets, i18n?.language, t]);

  const effectiveCategoryId =
    selectedCategoryId !== CATEGORY_ALL_ID &&
    !visibleCategories.some((c) => c.id === selectedCategoryId)
      ? CATEGORY_ALL_ID
      : selectedCategoryId;

  const starSet = useMemo(() => new Set(stars), [stars]);

  const sortedAndFiltered = useMemo(() => {
    const byCategory =
      effectiveCategoryId === CATEGORY_ALL_ID
        ? markets
        : markets.filter((m) => m.categoryId === effectiveCategoryId);
    const q = search.trim().toLowerCase();
    const filtered = q
      ? byCategory.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            (m.displayName || '').toLowerCase().includes(q) ||
            (m.quoteAsset || '').toLowerCase().includes(q)
        )
      : [...byCategory];

    filtered.sort((a, b) => {
      let av: number | string = 0;
      let bv: number | string = 0;
      switch (sortField) {
        case 'name':
          av = a.name;
          bv = b.name;
          break;
        case 'markPx':
          av = Number(a.markPx || 0);
          bv = Number(b.markPx || 0);
          break;
        case 'change':
          av = calcChangePct(a);
          bv = calcChangePct(b);
          break;
        case 'funding':
          av = Number(a.funding || 0);
          bv = Number(b.funding || 0);
          break;
        case 'dayNtlVlm':
          av = Number(a.dayNtlVlm || 0);
          bv = Number(b.dayNtlVlm || 0);
          break;
        case 'openInterest':
          av = Number(a.openInterest || 0) * Number(a.markPx || 0);
          bv = Number(b.openInterest || 0) * Number(b.markPx || 0);
          break;
      }
      if (typeof av === 'string' && typeof bv === 'string') {
        return sortOrder === 'asc'
          ? av.localeCompare(bv)
          : bv.localeCompare(av);
      }
      return sortOrder === 'asc'
        ? Number(av) - Number(bv)
        : Number(bv) - Number(av);
    });

    const favorited: MarketData[] = [];
    const others: MarketData[] = [];
    for (const m of filtered) {
      if (starSet.has(m.name)) favorited.push(m);
      else others.push(m);
    }
    return [...favorited, ...others];
  }, [markets, effectiveCategoryId, search, sortField, sortOrder, starSet]);

  const lastFavIndex = useMemo(() => {
    let favCount = 0;
    for (const m of sortedAndFiltered) {
      if (starSet.has(m.name)) favCount += 1;
      else break;
    }
    const hasOthers = sortedAndFiltered.length > favCount;
    return favCount > 0 && hasOthers ? favCount - 1 : -1;
  }, [sortedAndFiltered, starSet]);

  const headerCell = (
    fieldKey: SortField,
    label: string,
    alignLeft = false
  ) => {
    const active = sortField === fieldKey;
    return (
      <button
        type="button"
        onClick={() => handleSort(fieldKey)}
        className={cn(
          'group inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-term-caption-1 font-medium transition-colors',
          alignLeft ? 'justify-start text-left' : 'justify-end text-right',
          active
            ? 'text-term-title-1'
            : 'text-term-text-sec hover:text-term-title-1'
        )}
      >
        {label}
        <span
          className={cn(
            'ml-4 inline-flex h-12 w-12 items-center justify-center transition-opacity',
            active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          )}
        >
          <SortIcon
            order={active ? (sortOrder === 'asc' ? 'ascend' : 'descend') : null}
          />
        </span>
      </button>
    );
  };

  return (
    <div className="w-[820px] max-w-[90vw]">
      <div className="relative">
        <input
          autoFocus
          className={cn(field, 'h-32 w-full pr-28')}
          placeholder={t('page.perpsPro.chatArea.searchMarkets')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearch('')}
            className="absolute right-8 top-1/2 -translate-y-1/2 cursor-pointer border-0 bg-transparent px-4 text-term-text-foot hover:text-term-title-1"
          >
            <RcIconCloseCC
              viewBox="0 0 20 20"
              className="block h-16 w-16 shrink-0"
            />
          </button>
        )}
      </div>

      {visibleCategories.length > 1 && (
        <div className="flex h-36 gap-16 overflow-x-auto pt-4">
          {visibleCategories.map((c) => (
            <button
              type="button"
              key={c.id}
              className={tabClass(effectiveCategoryId === c.id)}
              onClick={() => setSelectedCategoryId(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      <div className={cn(DROPDOWN_COLUMNS, 'py-8')}>
        <span />
        {headerCell('name', t('page.perpsPro.chatArea.symbol'), true)}
        {headerCell('markPx', t('page.perpsPro.chatArea.lastPrice'))}
        {headerCell('change', t('page.perpsPro.chatArea.24hChange'))}
        {headerCell('funding', t('page.perpsPro.chatArea.8hrFunding'))}
        {headerCell('dayNtlVlm', t('page.perpsPro.chatArea.volume'))}
        {headerCell('openInterest', t('page.perpsPro.chatArea.openInterest'))}
      </div>

      <div className="max-h-[360px] overflow-y-auto">
        {sortedAndFiltered.map((m, idx) => {
          const pct = calcChangePct(m);
          const diff = Number(m.markPx || 0) - Number(m.prevDayPx || 0);
          const isUp = diff >= 0;
          const isFav = starSet.has(m.name);
          return (
            <div
              key={m.name}
              className={cn(
                DROPDOWN_COLUMNS,
                'h-[38px] rounded-[6px] px-4 hover:bg-term-card-bg-small',
                idx === lastFavIndex &&
                  'mb-4 border-b border-solid border-term-line pb-4'
              )}
            >
              <button
                type="button"
                aria-label={'Favorite ' + m.name}
                aria-pressed={isFav}
                onClick={(e) => toggleFavorite(m.name, e)}
                className={cn(
                  'inline-flex items-center justify-center cursor-pointer border-0 bg-transparent p-0',
                  isFav ? 'text-term-orange-default' : 'text-term-text-sec'
                )}
              >
                <Star viewBox="0 0 18 18" className="shrink-0 h-14 w-14" />
              </button>
              <button
                type="button"
                className="contents cursor-pointer text-inherit"
                onClick={() => onSelect(m.name)}
              >
                <span className="flex items-center gap-4 text-left">
                  <Pair coin={m.name} market={m} />
                  <span className="rounded-[4px] bg-term-brand-1 px-4 text-term-tag-label text-term-brand-default">
                    {m.maxLeverage}x
                  </span>
                </span>
                <span className="text-term-text-body">
                  ${splitNumberByStep(Number(m.markPx || 0))}
                </span>
                <span
                  className={
                    isUp ? 'text-term-green-default' : 'text-term-red-default'
                  }
                >
                  {isUp ? '+' : '-'}$
                  {splitNumberByStep(Math.abs(diff).toFixed(m.pxDecimals ?? 2))}{' '}
                  / {isUp ? '+' : ''}
                  {pct.toFixed(2)}%
                </span>
                <span className="text-term-text-body">
                  {(Number(m.funding || 0) * 100).toFixed(4)}%
                </span>
                <span className="text-term-text-body">
                  {formatCompactUsd(Number(m.dayNtlVlm || 0))}
                </span>
                <span className="text-term-text-body">
                  {formatCompactUsd(
                    Number(m.openInterest || 0) * Number(m.markPx || 0)
                  )}
                </span>
              </button>
            </div>
          );
        })}
        {!sortedAndFiltered.length && (
          <div className="p-20 text-center text-term-text-foot">—</div>
        )}
      </div>
    </div>
  );
}

export const CoinSelector = React.memo(function CoinSelector() {
  const wallet = useWallet();
  const coin = store((s) => s.selectedCoin);
  const logoUrl = store((s) => s.marketDataMap[coin]?.logoUrl);
  const displayName = store((s) => s.marketDataMap[coin]?.displayName);
  const quoteAsset = store((s) => s.marketDataMap[coin]?.quoteAsset);
  const dexId = store((s) => s.marketDataMap[coin]?.dexId);
  const isCurrentFav = store((s) => s.favoritedCoins.includes(coin));

  const [open, setOpen] = useState(false);

  const triggerMarket = useMemo(
    () =>
      ({
        logoUrl,
        displayName,
        quoteAsset,
        dexId,
      } as MarketData),
    [logoUrl, displayName, quoteAsset, dexId]
  );

  // Optimistic favorite toggle (D.4)
  const toggleFavorite = useCallback(
    (targetCoin: string, e: React.MouseEvent) => {
      e.stopPropagation();
      const prev = store.getState().favoritedCoins;
      const next = prev.includes(targetCoin)
        ? prev.filter((c) => c !== targetCoin)
        : [...prev, targetCoin];
      store.setState({ favoritedCoins: next });
      void wallet.setPerpsFavoritedCoins(next).catch((err) => {
        if (store.getState().favoritedCoins === next) {
          store.setState({ favoritedCoins: prev });
        }
        toast.error(err);
      });
    },
    [wallet]
  );

  const handleSelect = useCallback((name: string) => {
    store.getState().selectCoin(name);
    setOpen(false);
  }, []);

  return (
    <div className="flex shrink-0 items-center gap-10">
      <button
        type="button"
        aria-label={'Favorite ' + coin}
        aria-pressed={isCurrentFav}
        onClick={(e) => toggleFavorite(coin, e)}
        className={cn(
          'flex h-24 w-24 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-solid border-term-line bg-transparent p-0 hover:border-term-brand-default',
          isCurrentFav ? 'text-term-orange-default' : 'text-term-text-sec'
        )}
      >
        <Star viewBox="0 0 18 18" className="shrink-0 h-14 w-14" />
      </button>

      <Popover
        open={open}
        onOpenChange={setOpen}
        trigger="click"
        arrow={false}
        placement="bottomLeft"
        destroyOnHidden
        classNames={{ container: surface }}
        content={
          <CoinSelectorContent
            onSelect={handleSelect}
            toggleFavorite={toggleFavorite}
          />
        }
      >
        <button
          type="button"
          aria-expanded={open}
          className="flex shrink-0 cursor-pointer items-center gap-6 border-0 bg-transparent p-0 text-term-subtitle-18 font-bold text-term-title-1 hover:text-term-brand-default"
        >
          <Pair coin={coin} market={triggerMarket} />
          <svg
            width="12"
            height="8"
            viewBox="0 0 12 8"
            fill="none"
            className="text-term-text-foot"
          >
            <path d="m1 1 5 5 5-5" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </Popover>
    </div>
  );
});
