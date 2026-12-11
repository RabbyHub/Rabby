import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { KEYRING_TYPE } from '@/constant';
import { createQueryKey } from '@/ui/query/queryKey';
import { useWallet } from '@/ui/utils';

// Contract accounts hold no key. The keyring guard skips the same two.
const NO_OWN_KEY: string[] = [
  KEYRING_TYPE.GnosisKeyring,
  KEYRING_TYPE.CoboArgusKeyring,
];

type SigningAccount = { address: string; type: string };

const firstCheckKey = (address: string) =>
  createQueryKey('bunkerFirstCheck', { address });

/**
 * True when bunker mode would refuse a signature from this account. It only
 * tells the user early. The check that counts runs in the background, before
 * the key is used.
 */
export const useBunkerSealed = (account?: SigningAccount) => {
  const wallet = useWallet();
  const address = account?.address || '';
  const covered = !!account && !NO_OWN_KEY.includes(account.type);
  const { data, refetch } = useQuery({
    queryKey: createQueryKey('bunkerStatus', { address }),
    queryFn: () => wallet.getBunkerStatus(address),
    enabled: covered,
    // The owner may unseal the address in another window while this one waits.
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (query.state.data?.sealed ? 2000 : false),
  });
  const sealed = covered && !!data?.sealed;

  // An address added after the mode went on, or one whose check could not
  // finish, may already be in use. Ask the networks once before refusing it.
  const unchecked =
    sealed && !data?.damaged && (!data?.checked || data.checked.failed > 0);
  useQuery({
    queryKey: firstCheckKey(address),
    queryFn: async () => {
      await wallet.scanBunkerExposure(address);
      await refetch();
      return true;
    },
    enabled: unchecked,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });

  return sealed;
};

/** The refusal text is the same in every language (`__skip_translation`). */
export const useIsBunkerRefusal = () => {
  const { t } = useTranslation();
  return React.useCallback(
    (text?: string) => !!text && text === t('page.bunker.refused'),
    [t]
  );
};

export const BunkerSealedTip = ({
  account,
  className,
}: {
  account?: SigningAccount;
  className?: string;
}) => {
  const { t } = useTranslation();
  // Reads the first check that `useBunkerSealed` started. Starts nothing.
  const { isFetching: checking } = useQuery({
    queryKey: firstCheckKey(account?.address || ''),
    queryFn: () => true,
    enabled: false,
  });
  return (
    <div
      className={
        className ||
        'mt-[12px] rounded-[6px] bg-r-neutral-card-2 px-[12px] py-[8px] text-[13px] leading-[18px] text-r-neutral-body'
      }
    >
      {checking ? t('page.bunker.checkingFirst') : t('page.bunker.refused')}
    </div>
  );
};
