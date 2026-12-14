import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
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
import { ReactComponent as RcIconPinnedFill } from 'ui/assets/icon-pinned-fill.svg';
import { ReactComponent as RcIconPinned } from 'ui/assets/icon-pinned.svg';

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

  // Open on the current address, focused, so the arrow and Tab keys start there.
  useEffect(() => {
    if (!open) return;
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
      console.error('[workspace] failed to switch address', error);
    });
  });

  if (!currentAccount) return null;

  const name = currentAccount.alianName || ellipsis(currentAccount.address);

  return (
    <div ref={rootRef} className="relative flex min-w-0 justify-self-end">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t('page.workspace.addressSwitcher.trigger', { name })}
        onClick={() => setOpen((value) => !value)}
        className="group flex min-h-[36px] max-w-full min-w-0 items-center gap-[7px] rounded-[8px] bg-r-neutral-card-1 px-10 py-6 text-r-neutral-title-1 hover:bg-r-neutral-line aria-expanded:bg-r-neutral-line"
      >
        <AccountIcon account={currentAccount} className="h-20 w-20" />
        <span className="min-w-0 truncate text-14 leading-[20px] font-semibold">
          {name}
        </span>
        <span className="shrink-0 text-13 leading-[18px] text-r-neutral-foot max-[1100px]:hidden">
          {ellipsis(currentAccount.address)}
        </span>
        <svg
          viewBox="0 0 10 6"
          aria-hidden="true"
          className="h-[6px] w-[10px] shrink-0 text-r-neutral-foot transition-transform group-aria-expanded:rotate-180"
        >
          <path
            d="M1 1l4 4 4-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open ? (
        <div
          id={menuId}
          role="group"
          aria-label={t('page.workspace.addressSwitcher.label')}
          className="absolute top-[calc(100%+8px)] right-0 z-[80] flex w-[368px] max-w-[calc(100vw-16px)] flex-col rounded-[12px] border border-solid border-r-neutral-line bg-r-neutral-bg-2 p-10"
        >
          <div className="px-4 pb-8 text-12 leading-[16px] text-r-neutral-foot">
            {t('page.workspace.addressSwitcher.label')}
          </div>
          <ul
            ref={listRef}
            className="flex max-h-[55vh] flex-col gap-8 overflow-y-auto"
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
  // The workspace is always dark, whatever the theme setting.
  const icon = useBrandIcon({ ...account, darkTheme: true });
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
      ? 'page.workspace.addressSwitcher.unpin'
      : 'page.workspace.addressSwitcher.pin',
    { name }
  );

  return (
    <li
      className={cn(
        'group relative grid min-h-[58px] grid-cols-[28px_minmax(0,1fr)] items-center gap-12 rounded-[8px] px-14 py-[9px]',
        selected
          ? 'bg-rb-brand-light-1'
          : 'bg-r-neutral-card-1 hover:bg-r-neutral-line'
      )}
    >
      <AccountIcon account={account} className="h-28 w-28" />
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-center gap-4">
          {/* Its ::after covers the row, so a click anywhere on it switches. */}
          <button
            type="button"
            data-account-option
            aria-pressed={selected}
            onClick={() => onSelect(account)}
            className="min-w-0 truncate text-left text-14 leading-[20px] font-semibold text-r-neutral-title-1 outline-none after:absolute after:inset-0 after:rounded-[8px] focus-visible:after:outline-2 focus-visible:after:outline-rb-brand-default"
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
              'relative z-10 grid h-20 w-20 shrink-0 place-items-center rounded-[4px] hover:bg-r-neutral-card-2',
              !pinned &&
                'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
            )}
          >
            {pinned ? (
              <RcIconPinnedFill className="h-16 w-16" />
            ) : (
              <RcIconPinned className="h-16 w-16" />
            )}
          </button>
        </div>
        <div className="flex min-w-0 items-center gap-4 text-12 leading-[16px] text-r-neutral-foot">
          <span className="shrink-0">{ellipsis(account.address)}</span>
          <CopyChecked
            addr={account.address}
            copyIcon={RcIconCopyCC}
            className="relative z-10 shrink-0 cursor-pointer"
            copyClassName="text-r-neutral-foot hover:text-r-neutral-title-1"
            checkedClassName="text-rb-green-default"
          />
          <span className="ml-auto min-w-0 truncate">
            ${splitNumberByStep(account.balance?.toFixed(2) ?? '0')}
          </span>
        </div>
      </div>
    </li>
  );
};
