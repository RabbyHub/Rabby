import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
import { RcIconCopyCC } from '@/ui/assets/desktop/common';
import { CopyChecked } from '@/ui/component/CopyChecked';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { useRabbyDispatch } from '@/ui/store';
import { isSameAddress, splitNumberByStep } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { isSameAccount } from '@/utils/account';
import { RcIconPinCC, RcIconPinFillCC } from 'ui/assets/terminal';
import { AccountIcon } from './AccountLabel';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';

type AddressMenuProps = {
  onSelect: (account: Account) => void;
  disabled?: boolean;
} & (
  | { account: Account; menu?: undefined }
  | {
      account?: Account;
      /** A separately managed list, with its own balances and no wallet pins. */
      menu: {
        label: string;
        balanceLabel: string;
        triggerFallback: string;
        rows: { account: Account; balance: string }[];
        onOpen: () => void;
      };
    }
);

/**
 * A button that shows an address and opens the list of the wallet's
 * addresses to pick another. The caller decides what picking one does: the
 * header switches the wallet's address, Websites a site's, Gas Account a session.
 */
export const AddressMenu = ({
  account,
  onSelect,
  menu,
  disabled,
}: AddressMenuProps) => {
  const { t } = useTranslation();
  const {
    allSortedAccountList,
    highlightedAddresses,
    fetchAllAccounts,
  } = useAccounts();
  const [expanded, setOpen] = useState(false);
  const canSwitch = !menu || !!menu.rows.length;
  const open = expanded && canSwitch && !disabled;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const menuId = useId();
  const openedByKeyboardRef = useRef(false);

  // On mount for the name on the button; on opening because names, balances
  // and the address list may have changed since the last look.
  useEffect(() => {
    fetchAllAccounts();
  }, [fetchAllAccounts]);
  useEffect(() => {
    if (open) fetchAllAccounts();
  }, [open, fetchAllAccounts]);

  // Opened from the keyboard, the list starts focused on the chosen address,
  // so Tab moves on from there. Opened with the pointer, focus stays on the
  // trigger, so the list opens without a focus ring.
  useEffect(() => {
    if (!open || !openedByKeyboardRef.current) return;
    const list = listRef.current;
    const selected = list?.querySelector<HTMLButtonElement>(
      '[data-account-option][aria-pressed="true"]'
    );
    (
      selected ??
      list?.querySelector<HTMLButtonElement>('[data-account-option]')
    )?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    // A click into a framed site reaches no listener on this page, but it
    // takes the focus away from it.
    const onBlur = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [open]);

  const pick = useMemoizedFn((picked: Account) => {
    setOpen(false);
    triggerRef.current?.focus();
    onSelect(picked);
  });

  // A site's address is stored without its name; the list has it.
  const shown =
    account &&
    (allSortedAccountList.find((item) => isSameAccount(item, account)) ??
      account);
  const name = menu
    ? shown?.alianName || shown?.brandName || menu.triggerFallback
    : shown && (shown.alianName || ellipsis(shown.address));
  const label = menu?.label ?? t('page.terminal.addressSwitcher.label');

  return (
    <div ref={rootRef} className="relative flex min-w-0">
      <button
        ref={triggerRef}
        disabled={disabled || !canSwitch}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={
          menu
            ? name === label
              ? label
              : [label, name].join(', ')
            : t('page.terminal.addressSwitcher.trigger', { name })
        }
        onClick={(event) => {
          // Enter and Space click with no pointer, which leaves detail at 0.
          openedByKeyboardRef.current = event.detail === 0;
          if (!open) menu?.onOpen();
          setOpen(!open);
        }}
        className="group flex max-w-full min-w-0 items-center gap-4 rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small p-8 hover:border-term-line-card-sm aria-expanded:border-term-line-card-sm"
      >
        {shown && <AccountIcon account={shown} className="h-16 w-16" />}
        <span className="min-w-0 truncate text-term-body-14 font-bold text-term-text-body">
          {name}
        </span>
        {shown && !menu && (
          <span className="shrink-0 text-term-body-14 font-medium text-term-text-foot max-[1280px]:hidden">
            {ellipsis(shown.address)}
          </span>
        )}
        {/* The file is a right-pointing chevron; the design turns it down. */}
        {canSwitch && (
          <img
            src={IconChevron}
            alt=""
            className="h-[14px] w-[14px] shrink-0 rotate-90 transition-transform group-aria-expanded:-rotate-90"
          />
        )}
      </button>

      {open ? (
        <div
          id={menuId}
          role="group"
          aria-label={label}
          className="absolute top-[calc(100%+8px)] right-0 z-[80] w-[368px] max-w-[calc(100vw-16px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1"
        >
          {/* The spec's card colors are translucent: the panel's opaque
              base keeps the page underneath from showing through. */}
          <div className="flex flex-col gap-2 bg-term-card-bg-medium p-8">
            <div className="flex justify-between gap-8 px-12 py-4 text-term-caption-1 font-medium text-term-text-sec">
              {label}
              {menu && <span>{menu.balanceLabel}</span>}
            </div>
            <ul
              ref={listRef}
              className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto"
            >
              {(
                menu?.rows ??
                allSortedAccountList.map((item) => ({
                  account: item,
                  balance:
                    '$' + splitNumberByStep(item.balance?.toFixed(2) ?? '0'),
                }))
              ).map(({ account: item, balance }) => (
                <AccountRow
                  key={`${item.type}-${item.brandName}-${item.address}`}
                  account={item}
                  balance={balance}
                  selected={!!account && isSameAccount(item, account)}
                  pinned={
                    menu
                      ? undefined
                      : highlightedAddresses.some(
                          (highlighted) =>
                            isSameAddress(highlighted.address, item.address) &&
                            highlighted.brandName === item.brandName
                        )
                  }
                  onSelect={pick}
                />
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const AccountRow = ({
  account,
  balance,
  selected,
  pinned,
  onSelect,
}: {
  account: Account;
  balance: string;
  selected: boolean;
  pinned?: boolean;
  onSelect: (account: Account) => void;
}) => {
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const name = account.alianName || ellipsis(account.address);
  const pinLabel = t(
    pinned
      ? 'page.terminal.addressSwitcher.unpin'
      : 'page.terminal.addressSwitcher.pin',
    { name }
  );

  return (
    // The spec's list row: 52px high, 12px in from each side (border
    // included), a 32px icon. The border is always there, so selecting or
    // hovering a row only recolors it. The type is a step down from the
    // spec's full-width list (16px bold): in a narrow menu, the name stands
    // out by its brighter color, not by weight.
    <li
      className={cn(
        'group relative flex h-[52px] shrink-0 items-center gap-12 rounded-term-element border border-solid px-[11px]',
        selected
          ? 'border-term-brand-disable bg-term-brand-1'
          : 'border-transparent hover:border-term-card-bg-large hover:bg-term-card-bg-large'
      )}
    >
      <AccountIcon account={account} className="h-32 w-32" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-4">
          {/* Its ::after covers the row, so a click anywhere on it switches;
              the focus ring is drawn inside the row, which the list's
              scrolling would otherwise clip. */}
          <button
            type="button"
            data-account-option
            aria-pressed={selected}
            onClick={() => onSelect(account)}
            className="min-w-0 truncate text-left text-term-body-14 font-medium text-term-title-1 outline-none after:absolute after:-inset-px after:rounded-term-element focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-term-brand-default"
          >
            {name}
          </button>
          {pinned !== undefined && (
            <button
              type="button"
              aria-pressed={pinned}
              aria-label={pinLabel}
              title={pinLabel}
              onClick={() =>
                dispatch.addressManagement.toggleHighlightedAddressAsync({
                  address: account.address,
                  brandName: account.brandName,
                })
              }
              className={cn(
                'relative z-10 grid h-20 w-20 shrink-0 place-items-center rounded-[4px] hover:bg-term-card-bg-small',
                pinned
                  ? 'text-term-brand-default'
                  : 'text-term-text-foot opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
              )}
            >
              {pinned ? (
                <RcIconPinFillCC className="h-16 w-16" />
              ) : (
                <RcIconPinCC className="h-16 w-16" />
              )}
            </button>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-4 text-term-caption-1 font-medium text-term-text-foot">
          <span className="shrink-0">{ellipsis(account.address)}</span>
          <CopyChecked
            addr={account.address}
            copyIcon={RcIconCopyCC}
            className="relative z-10 shrink-0 cursor-pointer"
            copyClassName="text-term-text-foot hover:text-term-text-body"
            checkedClassName="text-term-green-default"
          />
        </div>
      </div>
      <span className="shrink-0 text-term-body-14 font-medium text-term-text-body tabular-nums">
        {balance}
      </span>
    </li>
  );
};
