import type { SupportedChain } from '@/background/service/openapi';
import type { Chain } from '@/types/chain';

type MappedChain = Chain & { severity?: number };

/** The inverse of `supportedChainToChain`. */
const chainToSupportedChain = (chain: MappedChain): SupportedChain => ({
  id: chain.serverId,
  community_id: chain.id,
  name: chain.name,
  native_token: {
    id: chain.nativeTokenAddress,
    symbol: chain.nativeTokenSymbol,
    logo: chain.nativeTokenLogo,
    decimals: chain.nativeTokenDecimals,
  },
  logo_url: chain.logo,
  white_logo_url: chain.whiteLogo,
  need_estimate_gas: chain.needEstimateGas,
  eip_1559: chain.eip['1559'],
  is_disabled: false,
  explorer_host: chain.scanLink.replace(/\/(tx|transaction)\/_s_$/, ''),
  block_interval: chain.blockInterval!,
  severity: chain.severity,
});

/**
 * Moves the cached chain list, which was stored as mapped `Chain`s under its
 * own key, into the `supported_chains` store. Without it a user would be back
 * on the bundled list until the next sync, which disconnects the dapps on
 * every chain that list lacks.
 */
export default {
  version: 14,
  async migrator(data: {
    rabbyMainnetChainList?: MappedChain[];
    supported_chains?: { updatedAt?: number };
  }) {
    if (!data.rabbyMainnetChainList?.length) return undefined;

    return {
      supported_chains: {
        ...data.supported_chains,
        list: data.rabbyMainnetChainList.map(chainToSupportedChain),
      },
    };
  },
};
