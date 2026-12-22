import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { isSameAccount } from '@/utils/account';
import { AccountIcon } from '../AccountLabel';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';
import { AddressRow, isPinned, walletBalance } from './AddressRow';

type AddressMenuProps = {
  onSelect: (account: Account) => void;
  disabled?: boolean;
  /** `small` is the 28px button of a toolbar, such as a website's tab row. */
  size?: 'default' | 'small';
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
  size = 'default',
}: AddressMenuProps) => {
  const { t } = useTranslation();
  const small = size === 'small';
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
        className={cn(
          'group flex max-w-full min-w-0 items-center gap-4 border border-solid bg-term-card-bg-small',
          small
            ? 'h-28 rounded-[6px] border-term-line-card-sm px-[5px] hover:border-term-brand-disable aria-expanded:border-term-brand-disable'
            : 'rounded-term-element border-term-card-bg-small p-8 hover:border-term-line-card-sm aria-expanded:border-term-line-card-sm'
        )}
      >
        {shown && (
          <AccountIcon
            account={shown}
            className={small ? 'h-14 w-14' : 'h-16 w-16'}
          />
        )}
        <span
          className={cn(
            'min-w-0 truncate font-bold text-term-text-body',
            small ? 'text-term-caption-2' : 'text-term-body-14'
          )}
        >
          {name}
        </span>
        {shown && !menu && (
          <span
            className={cn(
              'shrink-0 font-medium text-term-text-foot max-[1280px]:hidden',
              small ? 'text-term-caption-1' : 'text-term-body-14'
            )}
          >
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
                allSortedAccountList.map((account) => ({
                  account,
                  balance: walletBalance(account),
                }))
              ).map(({ account: item, balance }) => (
                <AddressRow
                  key={`${item.type}-${item.brandName}-${item.address}`}
                  account={item}
                  balance={balance}
                  selected={!!account && isSameAccount(item, account)}
                  pinned={
                    menu ? undefined : isPinned(item, highlightedAddresses)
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
