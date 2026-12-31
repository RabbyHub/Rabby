import React from 'react';
import type { Account } from '@/background/service/preference';
import { KEYRING_TYPE } from '@/constant';
import { useBrandIcon } from '@/ui/hooks/useBrandIcon';
import { cn } from '@/ui/utils/cn';
import IconPrivateKey from 'ui/assets/terminal/address-type-private-key.svg';
import IconSafe from 'ui/assets/terminal/address-type-safe.svg';
import IconSeedPhrase from 'ui/assets/terminal/address-type-seed-phrase.svg';
import IconWatch from 'ui/assets/terminal/address-type-watch.svg';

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

export const AccountIcon = ({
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

export function AccountLabel({
  account,
  iconClassName,
  className,
}: {
  account: Account;
  iconClassName: string;
  className?: string;
}) {
  return (
    <span className={cn('flex min-w-0 items-center gap-6', className)}>
      <AccountIcon account={account} className={iconClassName} />
      <span className="truncate">
        {account.alianName ||
          account.displayBrandName ||
          account.brandName ||
          '—'}
      </span>
    </span>
  );
}
