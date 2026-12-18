import PQueue from 'p-queue';

import type { Account } from '@/background/service/preference';
import { KEYRING_TYPE } from '@/constant';
import { CHAINS_ENUM } from '@/types/chain';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import { findChainByEnum } from '@/utils/chain';

const EIP7702_SUPPORTED_ACCOUNT_TYPES: (string | undefined)[] = [
  KEYRING_TYPE.SimpleKeyring,
  KEYRING_TYPE.HdKeyring,
];

export function isEIP7702SupportedAccountType(type?: string) {
  return EIP7702_SUPPORTED_ACCOUNT_TYPES.includes(type);
}

export type EIP7702Delegated = {
  chain: CHAINS_ENUM;
  delegatedAddress: string;
  address: string;
  alias: string;
  list: EIP7702Delegated[];
};

type EIP7702Delegation = Pick<EIP7702Delegated, 'chain' | 'delegatedAddress'>;

export async function checkEIP7702Delegation(
  address: string,
  chains: CHAINS_ENUM[],
  requestETHRpc: WalletControllerType['requestETHRpc']
): Promise<(EIP7702Delegation | undefined)[]> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    throw new Error('Invalid Ethereum address');
  }

  const queue = new PQueue({ concurrency: 10 });

  const tasks = chains
    .filter((chain) => !!findChainByEnum(chain))
    .map((chain) => async () => {
      const chainInfo = findChainByEnum(chain)!;

      try {
        const code = await requestETHRpc<string>(
          {
            method: 'eth_getCode',
            params: [address, 'latest'],
          },
          chainInfo.serverId
        );

        if (!code || code === '0x') {
          console.log(
            `[${chainInfo.name}] No delegate code found for address ${address}. Likely a plain EOA.`
          );
          return;
        }

        if (code.startsWith('0xef0100')) {
          const delegatedAddress = '0x' + code.slice(8);
          console.log(
            `[${chainInfo.name}] EIP-7702 delegation detected! Delegate address: ${delegatedAddress}`
          );

          return {
            delegatedAddress,
            chain: chainInfo.enum,
          };
        }
        return;
      } catch (error) {
        console.error(
          `[${chainInfo.name}] Error querying address:`,
          (error as Error).message
        );
        return;
      }
    });

  return await queue.addAll(tasks);
}

export function toEIP7702DelegatedRows(
  delegations: (EIP7702Delegation | undefined)[],
  account: Pick<Account, 'address' | 'alianName'>
) {
  return delegations.map(
    (delegation, _, all) =>
      (({
        ...delegation,
        address: account.address,
        alias: account.alianName,
        list: all,
      } as any) as EIP7702Delegated)
  );
}
