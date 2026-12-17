import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
import { KEYRING_TYPE } from '@/constant';
import { RcIconCopyCC } from '@/ui/assets/desktop/common';
import { CopyChecked } from '@/ui/component/CopyChecked';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useAccounts } from '@/ui/hooks/useAccounts';
import { useBrandIcon } from '@/ui/hooks/useBrandIcon';
import type { IDisplayedAccountWithBalance } from '@/ui/state/accountToDisplay';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useRabbyDispatch } from '@/ui/store';
import { isSameAddress, splitNumberByStep } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { isSameAccount } from '@/utils/account';
import { RcIconPinCC, RcIconPinFillCC } from 'ui/assets/terminal';
import IconPrivateKey from 'ui/assets/terminal/address-type-private-key.svg';
import IconSafe from 'ui/assets/terminal/address-type-safe.svg';
import IconSeedPhrase from 'ui/assets/terminal/address-type-seed-phrase.svg';
import IconWatch from 'ui/assets/terminal/address-type-watch.svg';
import IconChevron from 'ui/assets/terminal/nav-chevron.svg';

/**
 * The design's address-type icons. Other addresses (hardware and connected
 * wallets) keep their brand logo, which tells which device or app holds them.
 */
const ADDRESS_TYPE_ICONS: Partial<Record<string, string>> = {
  [KEYRING_TYPE.HdKeyring]: IconSeedPhrase,
  [KEYRING_TYPE.SimpleKeyring]: IconPrivateKey,
  [KEYRING_TYPE.GnosisKeyring]: IconSafe,
  [KEYRING_TYPE.WatchAddressKeyring]: IconWatch,
};

/**
 * The header's address switcher. It is shown only while the wallet is set up
 * and unlocked: locking unmounts it, which closes the list, and unlocking
 * mounts it again with the account read afresh.
 */
export const AddressSwitcher = () => {
  const unlocked = useWalletStatusStore(
    (state) => state.isInitialized && state.isBooted && state.isUnlocked
  );
  return unlocked ? <AddressSwitcherMenu /> : null;
};

const AddressSwitcherMenu = () => {
  const { t } = useTranslation();
  const dispatch = useRabbyDispatch();
  const currentAccount = useCurrentAccount();
  const {
    allSortedAccountList,
    highlightedAddresses,
    fetchAllAccounts,
  } = useAccounts();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const menuId = useId();
  const openedByKeyboardRef = useRef(false);

  // Follows switches made in the popup or another Rabby page.
  useSyncCurrentAccount();

  useEffect(() => {
    dispatch.account.getCurrentAccountAsync();
    fetchAllAccounts();
  }, [dispatch.account, fetchAllAccounts]);

  // Names, balances and the address list may have changed since the last look.
  useEffect(() => {
    if (open) fetchAllAccounts();
  }, [open, fetchAllAccounts]);

  // Opened from the keyboard, the list starts focused on the current address,
  // so Tab moves on from there. Opened with the pointer, focus stays on the
  // trigger, so the list opens without a focus ring.
  useEffect(() => {
    if (!open || !openedByKeyboardRef.current) return;
    listRef.current
      ?.querySelector<HTMLButtonElement>(
        '[data-account-option][aria-pressed="true"]'
      )
      ?.focus();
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
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const switchTo = useMemoizedFn((account: Account) => {
    setOpen(false);
    triggerRef.current?.focus();
    if (currentAccount && isSameAccount(account, currentAccount)) return;
    // The background rejects any pending approval when the account changes.
    dispatch.account.changeAccountAsync(account).catch((error) => {
      console.error('[terminal] failed to switch address', error);
    });
  });

  if (!currentAccount) return null;

  const name = currentAccount.alianName || ellipsis(currentAccount.address);

  return (
    <div ref={rootRef} className="relative flex min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t('page.terminal.addressSwitcher.trigger', { name })}
        onClick={(event) => {
          // Enter and Space click with no pointer, which leaves detail at 0.
          openedByKeyboardRef.current = event.detail === 0;
          setOpen((value) => !value);
        }}
        className="group flex max-w-full min-w-0 items-center gap-4 rounded-term-element border border-solid border-term-card-bg-small bg-term-card-bg-small p-8 hover:border-term-line-card-sm aria-expanded:border-term-line-card-sm"
      >
        <AccountIcon account={currentAccount} className="h-16 w-16" />
        <span className="min-w-0 truncate text-term-body-14 font-bold text-term-text-body">
          {name}
        </span>
        <span className="shrink-0 text-term-body-14 font-medium text-term-text-foot max-[1280px]:hidden">
          {ellipsis(currentAccount.address)}
        </span>
        {/* The file is a right-pointing chevron; the design turns it down. */}
        <img
          src={IconChevron}
          alt=""
          className="h-[14px] w-[14px] shrink-0 rotate-90 transition-transform group-aria-expanded:-rotate-90"
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="group"
          aria-label={t('page.terminal.addressSwitcher.label')}
          className="absolute top-[calc(100%+8px)] right-0 z-[80] w-[368px] max-w-[calc(100vw-16px)] overflow-hidden rounded-term-card border border-solid border-term-line-card-sm bg-term-bg-1"
        >
          {/* The spec's card colors are translucent: the panel's opaque
              base keeps the page underneath from showing through. */}
          <div className="flex flex-col gap-2 bg-term-card-bg-medium p-8">
            <div className="px-12 py-4 text-term-caption-1 font-medium text-term-text-sec">
              {t('page.terminal.addressSwitcher.label')}
            </div>
            <ul
              ref={listRef}
              className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto"
            >
              {allSortedAccountList.map((account) => (
                <AccountRow
                  key={`${account.type}-${account.brandName}-${account.address}`}
                  account={account}
                  selected={isSameAccount(account, currentAccount)}
                  pinned={highlightedAddresses.some(
                    (highlighted) =>
                      isSameAddress(highlighted.address, account.address) &&
                      highlighted.brandName === account.brandName
                  )}
                  onSelect={switchTo}
                />
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const AccountIcon = ({
  account,
  className,
}: {
  account: Account;
  className?: string;
}) => {
  // The terminal is always dark, whatever the theme setting.
  const brandIcon = useBrandIcon({ ...account, darkTheme: true });
  const icon = ADDRESS_TYPE_ICONS[account.type] ?? brandIcon;
  return (
    <img
      src={icon}
      alt=""
      className={cn('shrink-0 rounded-full object-contain', className)}
    />
  );
};

const AccountRow = ({
  account,
  selected,
  pinned,
  onSelect,
}: {
  account: IDisplayedAccountWithBalance;
  selected: boolean;
  pinned: boolean;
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
        ${splitNumberByStep(account.balance?.toFixed(2) ?? '0')}
      </span>
    </li>
  );
};
