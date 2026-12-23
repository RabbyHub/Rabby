import type {
  NFTApproval,
  NFTApprovalContract,
  NFTApprovalResponse,
  Spender,
  TokenApproval,
  UsedChain,
} from '@rabby-wallet/rabby-api/dist/types';

export type ApprovalsFixture = {
  address: string;
  usedChains: UsedChain[];
  tokensByChain: Record<string, TokenApproval[]>;
  nftsByChain: Record<string, NFTApprovalResponse>;
};

const CHAIN_IDS = [
  'eth',
  'bsc',
  'matic',
  'arb',
  'op',
  'base',
  'avax',
  'ftm',
  'xdai',
  'linea',
  'era',
  'scrl',
  'blast',
  'mnt',
  'celo',
  'cro',
  'aurora',
  'metis',
  'mobm',
  'klay',
];

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (rand: () => number, n = 40) => {
  let out = '0x';
  for (let i = 0; i < n; i++) out += Math.floor(rand() * 16).toString(16);
  return out;
};

/**
 * A deterministic account. `scale` 1 gives about 50 spenders per chain on 4
 * chains; `scale` 10 about 3,000 approvals over 20 chains.
 */
export function makeApprovalsFixture(scale = 1, seed = 7): ApprovalsFixture {
  const rand = mulberry32(seed);
  const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const chainCount = Math.min(CHAIN_IDS.length, 2 + scale * 2);
  const chains = CHAIN_IDS.slice(0, chainCount);

  const usedChains = chains.map((id, i) => ({
    id,
    community_id: i + 1,
    name: id.toUpperCase(),
    native_token_id: id,
    logo_url: '',
    wrapped_token_id: '',
  }));

  const tokensByChain: Record<string, TokenApproval[]> = {};
  const nftsByChain: Record<string, NFTApprovalResponse> = {};

  for (const chain of chains) {
    const spenderPool: Spender[] = Array.from(
      { length: 6 + scale * 6 },
      (_, i) => {
        const r = rand();
        const risk_level = r < 0.08 ? 'danger' : r < 0.2 ? 'warning' : 'safe';
        return {
          id: hex(rand),
          value: 0,
          exposure_usd: Math.floor(rand() * 1e6),
          protocol:
            rand() < 0.85
              ? {
                  id: `${chain}_proto_${i}`,
                  name: `Protocol ${chain} ${i}`,
                  logo_url: `https://static/${chain}/${i}.png`,
                  chain,
                }
              : (null as any),
          risk_alert: risk_level === 'safe' ? '' : `Risk alert ${i}`,
          risk_level,
          exposure_nft_usd_value: Math.floor(rand() * 1e5),
          exposure_usd_value: Math.floor(rand() * 1e6),
          spend_usd_value: Math.floor(rand() * 1e6),
          approve_user_count: Math.floor(rand() * 5000),
          revoke_user_count: Math.floor(rand() * 5000),
          last_approve_at: 1.6e9 + Math.floor(rand() * 1e8),
        };
      }
    );

    const withPermit2 = (s: Spender): Spender =>
      rand() < 0.1 ? { ...s, permit2_id: hex(rand) } : { ...s };

    tokensByChain[chain] = Array.from({ length: 4 + scale * 10 }, (_, i) => {
      const spenderCount = 1 + Math.floor(rand() * 5);
      const used = new Set<string>();
      const spenders: Spender[] = [];
      for (let k = 0; k < spenderCount; k++) {
        const s = pick(spenderPool);
        if (used.has(s.id)) continue;
        used.add(s.id);
        spenders.push({
          ...withPermit2(s),
          value: rand() < 0.5 ? 1e30 : Math.floor(rand() * 1e6),
        });
      }
      return {
        id: hex(rand),
        name: `Token ${chain} ${i}`,
        symbol: `T${i}`,
        logo_url: rand() < 0.9 ? `https://static/${chain}/t${i}.png` : '',
        chain,
        price: rand() * 10,
        balance: rand() * 1000,
        spenders,
        sum_exposure_usd: rand() * 1e5,
      };
    });

    const contracts: NFTApprovalContract[] = Array.from(
      { length: 1 + scale * 2 },
      (_, i) => ({
        chain,
        contract_name: `Collection ${chain} ${i}`,
        contract_id: hex(rand),
        amount: String(1 + Math.floor(rand() * 9)),
        spender: { ...pick(spenderPool) },
        is_erc721: rand() < 0.7,
        is_erc1155: false,
      })
    );
    contracts.forEach((c) => {
      c.is_erc1155 = !c.is_erc721;
    });

    const tokens: NFTApproval[] = Array.from(
      { length: 1 + scale * 2 },
      (_, i) => {
        const is721 = rand() < 0.6;
        return {
          id: hex(rand),
          contract_id: hex(rand),
          inner_id: String(Math.floor(rand() * 10000)),
          chain,
          name: null,
          symbol: `N${i}`,
          description: null,
          content_type: 'image',
          content: `https://static/${chain}/nft${i}.png`,
          total_supply: 1,
          detail_url: '',
          contract_name: `NFT ${chain} ${i}`,
          is_erc721: is721,
          is_erc1155: !is721,
          amount: '1',
          spender: { ...pick(spenderPool) },
        };
      }
    );

    nftsByChain[chain] = {
      tokens,
      contracts,
      total: String(tokens.length + contracts.length),
    };
  }

  return {
    address: '0x1111111111111111111111111111111111111111',
    usedChains,
    tokensByChain,
    nftsByChain,
  };
}

/**
 * The pages decorate API objects in place (`$assetParent` getters), so every
 * render gets its own deep copy, as a real network response would be.
 */
export function makeFakeOpenapi(fixture: ApprovalsFixture) {
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  return {
    usedChainList: async () => clone(fixture.usedChains),
    tokenAuthorizedList: async (_addr: string, chain: string) =>
      clone(fixture.tokensByChain[chain] || []),
    userNFTAuthorizedList: async (_addr: string, chain: string) =>
      clone(
        fixture.nftsByChain[chain] || { tokens: [], contracts: [], total: '0' }
      ),
  };
}
