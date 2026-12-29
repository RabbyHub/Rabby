import type { SupportedChain } from '@/background/service/openapi';
import type { Chain } from '@/types/chain';

const chainToSupportedChain = (chain: Chain): SupportedChain => ({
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

export default {
  version: 14,
  async migrator(data: {
    rabbyMainnetChainList?: Chain[];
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
