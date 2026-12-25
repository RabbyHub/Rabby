import { createPublicClient, custom } from 'viem';
import { mainnet } from 'viem/chains';
import { normalize } from 'viem/ens';
import { findChainByID } from '@/utils/chain';
import type { WalletControllerType } from '@/ui/utils';
import { isPossibleEnsName } from './ensName';

/**
 * `.asi` names live in their own ENS v1-compatible registry on Ethereum mainnet, not in the ENS
 * registry, so the default ENS UniversalResolver never finds them. Their UniversalResolver
 * implements the ENS UniversalResolver interface viem calls, so only the resolver address differs.
 * Contracts are verified on Etherscan; source: https://github.com/RWA-ID/asi-names
 */
export const ASI_UNIVERSAL_RESOLVER = '0x862F5eca96515B9F53768800f03509987bf0caCA' as const;

const isAsiName = (normalizedName: string) => normalizedName.endsWith('.asi');

export const resolveEnsAddressByName = async (
  name: string,
  wallet: WalletControllerType
): Promise<{ addr: string; name: string } | null> => {
  const input = name?.trim();
  if (!input || !isPossibleEnsName(input)) return null;

  const ethServerId = findChainByID(1)?.serverId || 'eth';
  const ensClient = createPublicClient({
    chain: mainnet,
    transport: custom({
      request: async ({ method, params }) =>
        wallet.requestETHRpc(
          {
            method,
            params: (params || []) as any[],
          },
          ethServerId
        ),
    }),
  });

  try {
    const normalizedName = normalize(input);
    const addr = await ensClient.getEnsAddress({
      name: normalizedName,
      ...(isAsiName(normalizedName)
        ? { universalResolverAddress: ASI_UNIVERSAL_RESOLVER }
        : {}),
    });
    if (!addr) return null;
    return {
      addr,
      name: normalizedName,
    };
  } catch {
    return null;
  }
};
