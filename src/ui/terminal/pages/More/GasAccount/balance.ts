import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createQueryKey } from '@/ui/query';
import { wallet } from '@/ui/wallet';
import {
  gasAccountActions,
  initializeGasAccountStore,
  useGasAccountStore,
} from '@/ui/state/gasAccount';
import { useWalletStatusStore } from '@/ui/state/walletStatus';
import { useGasAccountRefreshId } from '@/ui/views/GasAccount/hooks/context';

let initialized: Promise<void> | undefined;

// The More sidebar and the form share a public, address-scoped balance.
// Only the signed-in page requests private history and withdrawal limits.
export function useGasBalance(address?: string) {
  const revision = useGasAccountRefreshId();
  return useQuery({
    queryKey: createQueryKey('terminalGasBalance', { address }, { revision }),
    queryFn: () => wallet.openapi.getGasAccountInfoV2({ id: address! }),
    enabled: !!address,
    gcTime: 0,
    staleTime: 1500,
  });
}

export function useSidebarGasBalance() {
  const unlocked = useWalletStatusStore(
    (s) => s.isInitialized && s.isBooted && s.isUnlocked
  );
  const id = useGasAccountStore((s) =>
    s.sig && s.accountId
      ? s.accountId
      : s.pendingHardwareAccount?.address || s.autoLoginAccount?.address
  );
  useEffect(() => {
    if (!unlocked) return;
    // init registers lifetime listeners. Reopening More only needs a snapshot.
    const sync = initialized
      ? gasAccountActions.syncState()
      : (initialized = initializeGasAccountStore());
    sync.catch((error) =>
      console.error('[terminal] GasAccount sync failed', error)
    );
  }, [unlocked]);
  return useGasBalance(unlocked ? id : undefined).data?.account.balance;
}
