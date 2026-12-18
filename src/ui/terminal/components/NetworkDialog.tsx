import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  RcIconCloseCC,
  RcIconPinCC,
  RcIconPinFillCC,
} from 'ui/assets/terminal';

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
  onSelect,
  onClose,
}: {
  /** The chosen network's enum. */
  value?: string;
  /** Whose balances the second order uses. */
  address?: string;
  /** Called once the dialog has closed, so focus can move outside it. */
  onSelect: (chain: Chain) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<SortMode>('popularity');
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

  // Before paint, so the window never shows unopened. The search is focused
  // as in the prototype, so typing filters at once.
  useLayoutEffect(() => {
    dialogRef.current?.showModal();
    searchRef.current?.focus();
  }, []);

  const { data: balances } = useRequest(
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
    { refreshDeps: [address] }
  );

  const list = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const matches = (chain: Chain) =>
      !keyword ||
      chain.name.toLowerCase().includes(keyword) ||
      chain.nativeTokenSymbol.toLowerCase().includes(keyword) ||
      String(chain.id).startsWith(keyword);
    const popular = chains.filter(matches).sort(byPopularity);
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
  }, [chains, search, mode, pinned, balances]);

  // While the dialog is modal, the rest of the page cannot take focus.
  const choose = (chain: Chain) => {
    dialogRef.current?.close();
    onSelect(chain);
  };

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
    // Escape and the close button end in the dialog's close event. A click
    // on the backdrop reaches the dialog itself: its content fills it.
    <dialog
      ref={dialogRef}
      aria-label={t('page.terminal.network.title')}
      onClose={onClose}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close();
      }}
      className="m-auto h-[540px] max-h-[calc(100vh-32px)] w-[410px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[16px] border border-solid border-term-line-card-sm bg-term-bg-1 p-0 font-term text-term-title-1 backdrop:bg-term-mask"
    >
      {/* The spec's card colors are translucent: the dialog's opaque base
          keeps the page underneath from showing through. */}
      <div className="flex h-full flex-col bg-term-card-bg-medium">
        <div className="flex shrink-0 items-center justify-between gap-12 border-b border-solid border-term-line pr-12 pl-18">
          <div
            role="group"
            aria-label={t('page.terminal.network.order')}
            className="flex gap-18 self-stretch"
          >
            {SORT_MODES.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={mode === item}
                onClick={() => setMode(item)}
                className="border-0 border-b-2 border-solid border-transparent bg-transparent px-1 pt-14 pb-12 text-term-body-14 font-medium whitespace-nowrap text-term-text-foot hover:text-term-title-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-term-brand-default aria-pressed:border-term-brand-default aria-pressed:text-term-title-1"
              >
                {t(`page.terminal.network.${item}`)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t('page.terminal.network.close')}
            title={t('page.terminal.network.close')}
            className="grid h-32 w-32 shrink-0 place-items-center rounded-term-element text-term-text-foot hover:bg-term-card-bg-small hover:text-term-title-1"
          >
            <RcIconCloseCC className="h-18 w-18" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 py-6">
          {list.length ? (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {list.map((chain) => (
                <NetworkRow
                  key={chain.enum}
                  chain={chain}
                  selected={chain.enum === value}
                  detail={
                    mode === 'balance'
                      ? balances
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
            <p className="m-12 text-term-body-14 text-term-text-foot">
              {t('page.terminal.network.noResults')}
            </p>
          )}
        </div>

        <div className="shrink-0 border-t border-solid border-term-line px-14 py-10">
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('page.terminal.network.search')}
            aria-label={t('page.terminal.network.search')}
            className="block h-[42px] w-full rounded-term-element border border-solid border-term-line-card-sm bg-term-card-bg-input px-12 text-term-body-14 text-term-title-1 outline-none placeholder:text-term-text-info focus:border-term-brand-default"
          />
        </div>
      </div>
    </dialog>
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
