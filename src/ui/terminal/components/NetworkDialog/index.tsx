import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRequest } from 'ahooks';
import type { Chain } from '@/types/chain';
import { usePreferenceStore } from '@/ui/state/preference';
import { cn } from '@/ui/utils/cn';
import { formatUsdValue } from '@/ui/utils/number';
import { wallet } from '@/ui/wallet';
import { getChainList, waitForLocalMainnetList } from '@/utils/chain';
import {
  RcIconCheckCC,
  RcIconPinCC,
  RcIconPinFillCC,
} from 'ui/assets/terminal';

import { SelectorDialog, SelectorStatus } from '../SelectorDialog';

type SortMode = 'popularity' | 'balance';
const SORT_MODES: SortMode[] = ['popularity', 'balance'];

/**
 * Rabby's order of networks, as in the popup's network list: by the rank the
 * server gives each (`severity`, which the Chain type does not declare),
 * then by name.
 */
const rank = (chain: Chain) =>
  (chain as Chain & { severity?: number }).severity ?? 0;
const byPopularity = (a: Chain, b: Chain) =>
  rank(a) - rank(b) || a.name.localeCompare(b.name);

/**
 * The network window, as in the prototype: a modal dialog listing the
 * mainnets by popularity, with Rabby's pinned networks first, or by the
 * address's balance on each, and a search by name, symbol or chain ID.
 * Render it only while it is open: it opens on mount and calls `onClose`
 * when Escape or a click outside closes it.
 */
export const NetworkDialog = ({
  value,
  address,
  allowAll = false,
  defaultSortMode = 'popularity',
  balancesMap,
  hiddenBalance = false,
  allowedChains,
  onSelect,
  onSelectAll,
  onClose,
}: {
  /** The chosen network's enum (`undefined` means All Networks when `allowAll` is set). */
  value?: string;
  /** Whose balances the second order uses. */
  address?: string;
  /** Show an "All Networks" option at the top of the list. */
  allowAll?: boolean;
  /** Initial sort order tab. */
  defaultSortMode?: SortMode;
  /** Optional pre-loaded balance map keyed by `chain.serverId`; skips internal RPC fetch when provided. */
  balancesMap?: Map<string, number>;
  /** Mask per-chain balances in privacy mode while preserving sort order. */
  hiddenBalance?: boolean;
  allowedChains?: readonly Chain['enum'][];
  /** Called once the dialog has closed, so focus can move outside it. */
  onSelect: (chain: Chain) => void;
  /** Called once the dialog has closed after selecting "All Networks". */
  onSelectAll?: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<SortMode>(defaultSortMode);
  const [search, setSearch] = useState('');
  const pinned = usePreferenceStore((state) => state.pinnedChain);
  const [chains, setChains] = useState(() => getChainList('mainnet'));

  // The background keeps the latest list of networks; the bundled one is
  // shown until it has been read.
  useEffect(() => {
    let live = true;
    waitForLocalMainnetList().then(() => {
      if (live) setChains(getChainList('mainnet'));
    });
    return () => {
      live = false;
    };
  }, []);

  const { data: fetchedBalances } = useRequest(
    async () => {
      if (!address) return new Map<string, number>();
      const result =
        (await wallet.getAddressCacheBalance(address)) ??
        (await wallet.getInMemoryAddressBalance(address));
      return new Map(
        (result?.chain_list ?? []).map((chain) => [
          chain.id,
          Number(chain.usd_value) || 0,
        ])
      );
    },
    { ready: !balancesMap && Boolean(address), refreshDeps: [address] }
  );
  const balances = balancesMap ?? fetchedBalances;

  const list = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const matches = (chain: Chain) =>
      !keyword ||
      chain.name.toLowerCase().includes(keyword) ||
      chain.nativeTokenSymbol.toLowerCase().includes(keyword) ||
      String(chain.id).startsWith(keyword);
    const popular = chains
      .filter((chain) => !allowedChains || allowedChains.includes(chain.enum))
      .filter(matches)
      .sort(byPopularity);
    if (mode === 'balance') {
      return popular.sort(
        (a, b) =>
          (balances?.get(b.serverId) ?? 0) - (balances?.get(a.serverId) ?? 0)
      );
    }
    const pinnedFirst = pinned
      .map((item) => popular.find((chain) => chain.enum === item))
      .filter((chain): chain is Chain => !!chain);
    return pinnedFirst.concat(
      popular.filter((chain) => !pinned.includes(chain.enum))
    );
  }, [chains, search, mode, pinned, balances, allowedChains]);

  const showAllRow =
    allowAll &&
    (!search.trim() ||
      t('page.terminal.network.allNetworks')
        .toLowerCase()
        .includes(search.trim().toLowerCase()));
  const togglePin = (chain: Chain) => {
    const { addPinnedChain, removePinnedChain } = usePreferenceStore.getState();
    const toggle = pinned.includes(chain.enum)
      ? removePinnedChain
      : addPinnedChain;
    toggle(chain.enum).catch((error) => {
      console.error('[terminal] failed to pin network', error);
    });
  };

  return (
    <SelectorDialog<Chain | null>
      title={t('page.terminal.network.title')}
      closeLabel={t('page.terminal.network.close')}
      placeholder={t('page.terminal.network.search')}
      search={search}
      onSearch={setSearch}
      onSelect={(picked) => {
        if (picked) {
          onSelect(picked);
        } else {
          onSelectAll?.();
        }
      }}
      onClose={onClose}
      header={
        <div
          role="group"
          aria-label={t('page.terminal.network.order')}
          className="flex min-w-0 gap-18 self-stretch"
        >
          {SORT_MODES.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={mode === item}
              onClick={() => setMode(item)}
              className="border-0 border-b-2 border-solid border-transparent bg-transparent px-1 pt-14 pb-12 text-term-body-14 font-medium text-term-text-foot hover:text-term-title-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default aria-pressed:border-term-brand-default aria-pressed:text-term-title-1"
            >
              {t(`page.terminal.network.${item}`)}
            </button>
          ))}
        </div>
      }
    >
      {(choose) =>
        showAllRow || list.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {showAllRow ? (
              <li
                className={cn(
                  'group flex items-center rounded-term-element',
                  !value ? 'bg-term-brand-1' : 'hover:bg-term-card-bg-small'
                )}
              >
                <button
                  type="button"
                  data-option
                  aria-current={!value}
                  onClick={() => choose(null)}
                  className="flex h-[44px] min-w-0 flex-1 items-center gap-10 rounded-term-element bg-transparent px-10 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default"
                >
                  <span className="grid h-24 w-24 shrink-0 grid-cols-2 gap-[2px] rounded-[7px] bg-term-card-bg-small p-[5px]">
                    <span className="rounded-[2px] bg-term-brand-default" />
                    <span className="rounded-[2px] bg-term-blue-default" />
                    <span className="rounded-[2px] bg-term-green-default" />
                    <span className="rounded-[2px] bg-term-orange-default" />
                  </span>
                  <span className="min-w-0 truncate text-term-body-14 text-term-title-1">
                    {t('page.terminal.network.allNetworks')}
                  </span>
                  <span className="ml-auto grid w-16 shrink-0 place-items-center text-term-brand-default">
                    {!value ? <RcIconCheckCC className="h-16 w-16" /> : null}
                  </span>
                </button>
              </li>
            ) : null}
            {list.map((chain) => (
              <NetworkRow
                key={chain.enum}
                chain={chain}
                selected={chain.enum === value}
                detail={
                  mode === 'balance'
                    ? hiddenBalance
                      ? '••••'
                      : balances
                      ? formatUsdValue(balances.get(chain.serverId) ?? 0)
                      : ''
                    : chain.nativeTokenSymbol
                }
                pinned={
                  mode === 'popularity'
                    ? pinned.includes(chain.enum)
                    : undefined
                }
                onSelect={choose}
                onTogglePin={togglePin}
              />
            ))}
          </ul>
        ) : (
          <SelectorStatus>
            {t('page.terminal.network.noResults')}
          </SelectorStatus>
        )
      }
    </SelectorDialog>
  );
};

const NetworkRow = ({
  chain,
  selected,
  detail,
  pinned,
  onSelect,
  onTogglePin,
}: {
  chain: Chain;
  selected: boolean;
  /** The native token's symbol, or the address's balance on the network. */
  detail: string;
  /** Undefined: the row has no pin (the balance order). */
  pinned?: boolean;
  onSelect: (chain: Chain) => void;
  onTogglePin: (chain: Chain) => void;
}) => {
  const { t } = useTranslation();
  const pinLabel = t(
    pinned ? 'page.terminal.network.unpin' : 'page.terminal.network.pin',
    { name: chain.name }
  );

  return (
    // The fill runs the whole row, pin included (the prototype's 2026-12-12
    // change: a pin outside the fill looked detached).
    <li
      className={cn(
        'group flex items-center rounded-term-element',
        selected ? 'bg-term-brand-1' : 'hover:bg-term-card-bg-small'
      )}
    >
      <button
        type="button"
        data-option
        aria-current={selected}
        onClick={() => onSelect(chain)}
        className="flex h-[44px] min-w-0 flex-1 items-center gap-10 rounded-term-element bg-transparent px-10 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default"
      >
        <img
          src={chain.logo}
          alt=""
          className="h-24 w-24 shrink-0 rounded-[7px] object-contain"
        />
        <span className="min-w-0 truncate text-term-body-14 text-term-title-1">
          {chain.name}
        </span>
        <span className="ml-auto shrink-0 text-term-caption-1 text-term-text-foot tabular-nums">
          {detail}
        </span>
        <span className="grid w-16 shrink-0 place-items-center text-term-brand-default">
          {selected ? <RcIconCheckCC className="h-16 w-16" /> : null}
        </span>
      </button>
      {pinned === undefined ? null : (
        <button
          type="button"
          aria-pressed={pinned}
          aria-label={pinLabel}
          title={pinLabel}
          onClick={() => onTogglePin(chain)}
          className={cn(
            'mr-6 grid h-28 w-28 shrink-0 place-items-center rounded-[6px] bg-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default',
            pinned
              ? 'text-term-brand-default'
              : 'text-term-text-foot opacity-0 group-hover:opacity-100 hover:text-term-title-1 focus-visible:opacity-100'
          )}
        >
          {pinned ? (
            <RcIconPinFillCC className="h-16 w-16" />
          ) : (
            <RcIconPinCC className="h-16 w-16" />
          )}
        </button>
      )}
    </li>
  );
};
