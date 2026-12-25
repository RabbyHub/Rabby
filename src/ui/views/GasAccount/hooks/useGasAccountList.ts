import { useMemo } from 'react';
import { KEYRING_CLASS } from '@/constant';
import { useRabbySelector } from '@/ui/store';
import type { IDisplayedAccountWithBalance } from '@/ui/state/accountToDisplay';
import { sortAccountsByBalance } from '@/ui/utils/account';
import { useGasAccountSign } from './index';

const getGasAccountListItemKey = (account: {
  address: string;
  type: string;
  brandName: string;
}) =>
  `${account.address.toLowerCase()}-${account.type}-${(
    account.brandName || ''
  ).toLowerCase()}`;

const getGasAccountListFallbackKey = (account: {
  address: string;
  type: string;
}) => `${account.address.toLowerCase()}-${account.type}`;

type GasAccountListRow = {
  account: IDisplayedAccountWithBalance;
  /** undefined outside gas account mode, where no balance column is shown */
  gasBalance?: number;
};

/** Share discovery order, keyring matching and Gas balances across both UIs. */
export function useGasAccountList(isGasAccount: boolean) {
  const { accountsWithGasAccountBalance } = useGasAccountSign();

  const accounts = useRabbySelector((s) => s.accountToDisplay.accountsList);

  const wallets = useMemo(
    () =>
      sortAccountsByBalance(
        [...accounts].filter(
          (a) =>
            a.type !== KEYRING_CLASS.WATCH && a.type !== KEYRING_CLASS.GNOSIS
        )
      ),
    [accounts]
  );

  const gasAccountListItemMap = useMemo(
    () =>
      new Map(wallets.map((item) => [getGasAccountListItemKey(item), item])),
    [wallets]
  );
  const gasAccountListFallbackMap = useMemo(() => {
    const map = new Map<string, IDisplayedAccountWithBalance>();

    wallets.forEach((item) => {
      const key = getGasAccountListFallbackKey(item);

      if (!map.has(key)) {
        map.set(key, item);
      }
    });

    return map;
  }, [wallets]);

  return useMemo<GasAccountListRow[]>(() => {
    if (!isGasAccount) {
      return wallets.map((account) => ({ account }));
    }
    return accountsWithGasAccountBalance
      .map((item): GasAccountListRow | undefined => {
        const account =
          gasAccountListItemMap.get(getGasAccountListItemKey(item)) ??
          gasAccountListFallbackMap.get(getGasAccountListFallbackKey(item));

        // discovery already fetched this balance; reusing it saves one request
        // per row every time the picker opens
        return account ? { account, gasBalance: item.balance } : undefined;
      })
      .filter((row): row is GasAccountListRow => !!row);
  }, [
    wallets,
    accountsWithGasAccountBalance,
    gasAccountListFallbackMap,
    gasAccountListItemMap,
    isGasAccount,
  ]);
}
