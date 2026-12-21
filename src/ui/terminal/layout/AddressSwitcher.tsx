import React, { useEffect } from 'react';
import { useMemoizedFn } from 'ahooks';
import type { Account } from '@/background/service/preference';
import { useCurrentAccount } from '@/ui/hooks/backgroundState/useAccount';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useRabbyDispatch } from '@/ui/store';
import { useSyncCurrentAccount } from '@/ui/utils/withAccountChange';
import { isSameAccount } from '@/utils/account';
import { AddressMenu } from '../components/AddressPicker/AddressMenu';

/**
 * The header's address switcher. It is shown only while the wallet is set up
 * and unlocked: locking unmounts it, which closes the list, and unlocking
 * mounts it again with the account read afresh.
 */
export const AddressSwitcher = () => {
  const unlocked = useWalletStatusStore(
    (state) => state.isInitialized && state.isBooted && state.isUnlocked
  );
  return unlocked ? <CurrentAddressMenu /> : null;
};

const CurrentAddressMenu = () => {
  const dispatch = useRabbyDispatch();
  const currentAccount = useCurrentAccount();

  // Follows switches made in the popup or another Rabby page.
  useSyncCurrentAccount();

  useEffect(() => {
    dispatch.account.getCurrentAccountAsync();
  }, [dispatch.account]);

  const switchTo = useMemoizedFn((account: Account) => {
    if (currentAccount && isSameAccount(account, currentAccount)) return;
    // The background rejects any pending approval when the account changes.
    dispatch.account.changeAccountAsync(account).catch((error) => {
      console.error('[terminal] failed to switch address', error);
    });
  });

  if (!currentAccount) return null;

  return <AddressMenu account={currentAccount} onSelect={switchTo} />;
};
