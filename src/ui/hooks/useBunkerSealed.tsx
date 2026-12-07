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

/**
 * True when bunker mode would refuse a signature from this account. It only
 * tells the user early. The check that counts runs in the background, before
 * the key is used.
 */
export const useBunkerSealed = (account?: {
  address: string;
  type: string;
}) => {
  const wallet = useWallet();
  const address = account?.address || '';
  const covered = !!account && !NO_OWN_KEY.includes(account.type);
  const { data } = useQuery({
    queryKey: createQueryKey('bunkerStatus', { address }),
    queryFn: () => wallet.getBunkerStatus(address),
    enabled: covered,
    // The owner may unseal the address in another window while this one waits.
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (query.state.data?.sealed ? 2000 : false),
  });
  return covered && !!data?.sealed;
};

/** The refusal text is the same in every language (`__skip_translation`). */
export const useIsBunkerRefusal = () => {
  const { t } = useTranslation();
  return React.useCallback(
    (message?: string) => !!message && message === t('page.bunker.refused'),
    [t]
  );
};

export const BunkerSealedTip = ({ className }: { className?: string }) => {
  const { t } = useTranslation();
  return (
    <div
      className={
        className ||
        'mt-[12px] rounded-[6px] bg-r-neutral-card-2 px-[12px] py-[8px] text-[13px] leading-[18px] text-r-neutral-body'
      }
    >
      {t('page.bunker.sealedCantSign')}
    </div>
  );
};
