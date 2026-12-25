import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '@/background/service/preference';
import { RcIconCopyCC } from '@/ui/assets/desktop/common';
import { CopyChecked } from '@/ui/component/CopyChecked';
import { useRabbyDispatch } from '@/ui/store';
import { isSameAddress, splitNumberByStep } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import { cn } from '@/ui/utils/cn';
import { RcIconPinCC, RcIconPinFillCC } from 'ui/assets/terminal';
import { AccountIcon } from '../AccountLabel';
import type { useAccounts } from '@/ui/hooks/useAccounts';

export const walletBalance = (account: Account) =>
  '$' + splitNumberByStep(account.balance?.toFixed(2) ?? '0');

export const isPinned = (
  account: Account,
  highlightedAddresses: ReturnType<typeof useAccounts>['highlightedAddresses']
) =>
  highlightedAddresses.some(
    (highlighted) =>
      isSameAddress(highlighted.address, account.address) &&
      highlighted.brandName === account.brandName
  );

export const AddressRow = ({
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
            data-option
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
