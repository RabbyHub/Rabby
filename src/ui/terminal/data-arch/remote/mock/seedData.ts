import type { RemoteTokenProfile, RemoteUserBlockEvent } from '../types';

/**
 * 测试阶段 Mock 静态种子数据（上线前随 remote/mock/ 整目录删除）。
 * 包含多链核心币、小额折叠币、非核心长尾币、诈骗空投币以及典型交易事件。
 */

export const MOCK_BASE_HEIGHTS: Record<string, number> = {
  eth: 22_140_500,
  arb: 312_880_100,
  base: 28_440_200,
  op: 134_910_050,
  matic: 69_220_300,
};

export const MOCK_TOKEN_PROFILES: readonly RemoteTokenProfile[] = [
  {
    chain_id: 'eth',
    token_id: 'eth',
    name: 'Ethereum',
    symbol: 'ETH',
    logo:
      'https://static.debank.com/image/coin/logo_url/eth/6443cdccced33e204d90cb723c632917.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
    name: 'Wrapped BTC',
    symbol: 'WBTC',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0x2260fac5e5542a773aa44fbcfedf7c193bc2c599/d3c52e7c7449afa8bd4ad1c9b9ecf4cd.png',
    decimals: 8,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    name: 'USD Coin',
    symbol: 'USDC',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48/fffcd27b9efff5a86ab942084c057f4d.png',
    decimals: 6,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0x514910771af9ca656af840dff83e8264ecf986ca',
    name: 'Chainlink',
    symbol: 'LINK',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0x514910771af9ca656af840dff83e8264ecf986ca/69425617db0ef93a7c21c4f9b81c7ca5.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984',
    name: 'Uniswap',
    symbol: 'UNI',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0x1f9840a85d5af5bf1d1762f925bdaddc4201f984/940665283a23d4f894d2e7c33862f288.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'arb',
    token_id: '0x912ce59144191c1204e64559fe8253a0e49e6548',
    name: 'Arbitrum',
    symbol: 'ARB',
    logo:
      'https://static.debank.com/image/arb_token/logo_url/0x912ce59144191c1204e64559fe8253a0e49e6548/ff957e5082124f275c9c871e46936c98.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'base',
    token_id: '0x940181a94a35a4569e4529a3cdfb74e38fd98631',
    name: 'Aerodrome',
    symbol: 'AERO',
    logo:
      'https://static.debank.com/image/base_token/logo_url/0x940181a94a35a4569e4529a3cdfb74e38fd98631/5a5f0823d28070a3245050b9365445e3.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9',
    name: 'Aave Token',
    symbol: 'AAVE',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9/599b56a0e65b293f2081068d7f6f7f16.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'base',
    token_id: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
    name: 'Coinbase Wrapped BTC',
    symbol: 'cbBTC',
    logo:
      'https://static.debank.com/image/base_token/logo_url/0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf/938275a8e4a8f15b91a5d546d22e9d8d.png',
    decimals: 8,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0x6b175474e89094c44da98b954eedeac495271d0f',
    name: 'Dai Stablecoin',
    symbol: 'DAI',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0x6b175474e89094c44da98b954eedeac495271d0f/549c4205dbb199f1b8b03af783f35e71.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'op',
    token_id: '0x4200000000000000000000000000000000000042',
    name: 'Optimism',
    symbol: 'OP',
    logo:
      'https://static.debank.com/image/op_token/logo_url/0x4200000000000000000000000000000000000042/07058a403a18993b7b0e83440d9b8f38.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'matic',
    token_id: 'matic',
    name: 'POL',
    symbol: 'POL',
    logo:
      'https://static.debank.com/image/coin/logo_url/matic/52ca152c08831e4765506c9bd75767e8.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  {
    chain_id: 'eth',
    token_id: '0x5a98fcbea516cf06857215779fd812ca3bef1b32',
    name: 'Lido DAO Token',
    symbol: 'LDO',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0x5a98fcbea516cf06857215779fd812ca3bef1b32/711b0f47b8c049708e01f2b30544f0d8.png',
    decimals: 18,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
  // 非核心长尾币（不进入固定 Top-100 币价订阅）
  {
    chain_id: 'base',
    token_id: '0x000000000000000000000000000000000000c0de',
    name: 'Experimental Coin',
    symbol: 'EXP',
    logo: '',
    decimals: 18,
    is_core: false,
    is_verified: false,
    is_suspicious: false,
  },
  // 诈骗空投币（用于验证防诈骗过滤）
  {
    chain_id: 'eth',
    token_id: '0x000000000000000000000000000000000000bad0',
    name: 'Claim Free ETH',
    symbol: 'CLAIMETH',
    logo: '',
    decimals: 18,
    is_core: false,
    is_verified: false,
    is_suspicious: true,
  },
  // 模拟“新币入账”异步补查资料的 Arbitrum USDC
  {
    chain_id: 'arb',
    token_id: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    name: 'USD Coin (Arbitrum)',
    symbol: 'USDC',
    logo:
      'https://static.debank.com/image/eth_token/logo_url/0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48/fffcd27b9efff5a86ab942084c057f4d.png',
    decimals: 6,
    is_core: true,
    is_verified: true,
    is_suspicious: false,
  },
];

export const MOCK_TOKEN_PRICES: Record<
  string,
  { price: number; price_24h_ago: number }
> = {
  'eth:eth': { price: 3000, price_24h_ago: 2927.4 },
  'eth:0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': {
    price: 91000,
    price_24h_ago: 89390.96,
  },
  'eth:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': {
    price: 1.0,
    price_24h_ago: 1.0001,
  },
  'eth:0x514910771af9ca656af840dff83e8264ecf986ca': {
    price: 16.5,
    price_24h_ago: 16.32,
  },
  'eth:0x1f9840a85d5af5bf1d1762f925bdaddc4201f984': {
    price: 7.2,
    price_24h_ago: 7.258,
  },
  'arb:0x912ce59144191c1204e64559fe8253a0e49e6548': {
    price: 0.54,
    price_24h_ago: 0.5499,
  },
  'base:0x940181a94a35a4569e4529a3cdfb74e38fd98631': {
    price: 0.89,
    price_24h_ago: 0.864,
  },
  'eth:0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9': {
    price: 248,
    price_24h_ago: 242.9,
  },
  'base:0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': {
    price: 91000,
    price_24h_ago: 89390.96,
  },
  'eth:0x6b175474e89094c44da98b954eedeac495271d0f': {
    price: 1.0,
    price_24h_ago: 1.0,
  },
  'op:0x4200000000000000000000000000000000000042': {
    price: 1.4,
    price_24h_ago: 1.38,
  },
  'matic:matic': { price: 0.42, price_24h_ago: 0.43 },
  'eth:0x5a98fcbea516cf06857215779fd812ca3bef1b32': {
    price: 1.85,
    price_24h_ago: 1.8,
  },
  'base:0x000000000000000000000000000000000000c0de': {
    price: 0.02,
    price_24h_ago: 0.02,
  },
  'eth:0x000000000000000000000000000000000000bad0': {
    price: 0,
    price_24h_ago: 0,
  },
  'arb:0xaf88d065e77c8cc2239327c5edb3a432268e5831': {
    price: 1.0,
    price_24h_ago: 1.0,
  },
};

export const MOCK_INITIAL_BALANCES: readonly {
  chain_id: string;
  token_id: string;
  amount: number;
}[] = [
  { chain_id: 'eth', token_id: 'eth', amount: 1.8 },
  {
    chain_id: 'eth',
    token_id: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
    amount: 0.012,
  },
  {
    chain_id: 'eth',
    token_id: '0x514910771af9ca656af840dff83e8264ecf986ca',
    amount: 42,
  },
  {
    chain_id: 'eth',
    token_id: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984',
    amount: 85,
  },
  {
    chain_id: 'arb',
    token_id: '0x912ce59144191c1204e64559fe8253a0e49e6548',
    amount: 900,
  },
  {
    chain_id: 'base',
    token_id: '0x940181a94a35a4569e4529a3cdfb74e38fd98631',
    amount: 520,
  },
  {
    chain_id: 'eth',
    token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    amount: 450,
  },
  {
    chain_id: 'eth',
    token_id: '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9',
    amount: 1.6,
  },
  {
    chain_id: 'base',
    token_id: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
    amount: 0.004,
  },
  // 小额核心币（用于验证 1% 小额折叠）
  {
    chain_id: 'eth',
    token_id: '0x6b175474e89094c44da98b954eedeac495271d0f',
    amount: 24,
  },
  {
    chain_id: 'op',
    token_id: '0x4200000000000000000000000000000000000042',
    amount: 8,
  },
  { chain_id: 'matic', token_id: 'matic', amount: 15 },
  {
    chain_id: 'eth',
    token_id: '0x5a98fcbea516cf06857215779fd812ca3bef1b32',
    amount: 2.5,
  },
  {
    chain_id: 'base',
    token_id: '0x000000000000000000000000000000000000c0de',
    amount: 50,
  },
  {
    chain_id: 'eth',
    token_id: '0x000000000000000000000000000000000000bad0',
    amount: 10000,
  },
];

export const makeMockBlockId = (chainId: string, height: number): string =>
  `0x${chainId.replace(/[^a-z0-9]/gi, '').padEnd(6, '0')}${height
    .toString(16)
    .padStart(58, '0')}`;

export const toMockRawAmount = (amount: number, decimals: number): string => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return '0';
  }
  const scaled = Math.round(amount * 1e6);
  if (decimals >= 6) {
    return (BigInt(scaled) * BigInt(10) ** BigInt(decimals - 6)).toString();
  }
  return Math.round(amount * 10 ** decimals).toString();
};

/** 构造单地址初始区块事件（含 tx.eth + token_transfer.eth 同 tx_id 场景与独立 transfer 场景） */
export const buildSeedBlockEvents = (
  userId: string,
  nowSec: number,
  heights: Record<string, number>
): RemoteUserBlockEvent[] => {
  const ethHeight = heights.eth;
  const baseHeight = heights.base;
  const arbHeight = heights.arb;

  const swapTxId =
    '0x9c4e1a0f8b2d7e5c3a1f0b9d8e7c6a5b4d3e2f1a0b9c8d7e6f5a4b3c2d1e0001';
  const recvTxId =
    '0x8a3d1f2e4c5b6a7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0002';
  const approveTxId =
    '0x7b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a0003';
  const sendTxId =
    '0x5d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c0005';
  const supplyTxId =
    '0x6c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0004';
  const scamTxId =
    '0x4e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d0006';

  return [
    // 同 tx_id 同时存在完整 tx.eth 与 token_transfer.eth，验证不双算
    {
      user_id: userId,
      chain_id: 'eth',
      table_id: 'tx.eth',
      event_id: `${swapTxId}:tx`,
      block_id: makeMockBlockId('eth', ethHeight - 4),
      block_height: ethHeight - 4,
      block_timestamp: nowSec - 1_800,
      event_data: {
        id: `${swapTxId}:tx`,
        tx_id: swapTxId,
        tx_index: 42,
        from: userId,
        to: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        cate_id: 'swap',
        project_id: 'uniswap3',
        project_name: 'Uniswap V3',
        other_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        is_scam: false,
        tx: {
          from_addr: userId,
          to_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
          name: 'exactInputSingle',
          status: 1,
          eth_gas_fee: 0.0014,
          usd_gas_fee: 4.2,
          value: 0.04,
          params: [],
        },
        sends: [
          {
            token_id: 'eth',
            amount: 0.04,
            price: 3000,
            to_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
          },
        ],
        receives: [
          {
            token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
            amount: 120,
            price: 1,
            from_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
          },
        ],
      },
    },
    {
      user_id: userId,
      chain_id: 'eth',
      table_id: 'token_transfer.eth',
      event_id: `${swapTxId}:transfer:1`,
      block_id: makeMockBlockId('eth', ethHeight - 4),
      block_height: ethHeight - 4,
      block_timestamp: nowSec - 1_800,
      event_data: {
        id: `${swapTxId}:transfer:1`,
        tx_id: swapTxId,
        tx_index: 42,
        from: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        to: userId,
        token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        amount: 120,
        price: 1,
      },
    },
    // 仅含 token_transfer.eth 的第三方转入场景，验证自动合成完整历史行
    {
      user_id: userId,
      chain_id: 'eth',
      table_id: 'token_transfer.eth',
      event_id: `${recvTxId}:transfer:0`,
      block_id: makeMockBlockId('eth', ethHeight - 40),
      block_height: ethHeight - 40,
      block_timestamp: nowSec - 14_400,
      event_data: {
        id: `${recvTxId}:transfer:0`,
        tx_id: recvTxId,
        tx_index: 18,
        from: '0x28c6c06298d514db089934071355e5743bf21d60',
        to: userId,
        token_id: 'eth',
        amount: 0.25,
        price: 3000,
      },
    },
    {
      user_id: userId,
      chain_id: 'eth',
      table_id: 'tx.eth',
      event_id: `${approveTxId}:tx`,
      block_id: makeMockBlockId('eth', ethHeight - 120),
      block_height: ethHeight - 120,
      block_timestamp: nowSec - 86_400 - 1_200,
      event_data: {
        id: `${approveTxId}:tx`,
        tx_id: approveTxId,
        tx_index: 12,
        from: userId,
        to: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        cate_id: 'approve',
        project_id: 'uniswap3',
        project_name: 'Uniswap V3',
        other_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        is_scam: false,
        tx: {
          from_addr: userId,
          to_addr: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          name: 'approve',
          status: 1,
          eth_gas_fee: 0.0004,
          usd_gas_fee: 1.2,
          value: 0,
          params: [],
        },
        token_approve: {
          spender: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
          token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          value: 500,
        },
        sends: [],
        receives: [],
      },
    },
    {
      user_id: userId,
      chain_id: 'base',
      table_id: 'tx.base',
      event_id: `${sendTxId}:tx`,
      block_id: makeMockBlockId('base', baseHeight - 80),
      block_height: baseHeight - 80,
      block_timestamp: nowSec - 86_400 - 7_200,
      event_data: {
        id: `${sendTxId}:tx`,
        tx_id: sendTxId,
        tx_index: 9,
        from: userId,
        to: '0x1111111111111111111111111111111111111111',
        cate_id: 'send',
        other_addr: '0x1111111111111111111111111111111111111111',
        is_scam: false,
        tx: {
          from_addr: userId,
          to_addr: '0x1111111111111111111111111111111111111111',
          name: 'transfer',
          status: 1,
          eth_gas_fee: 0.00001,
          usd_gas_fee: 0.03,
          value: 0,
          params: [],
        },
        sends: [
          {
            token_id: '0x940181a94a35a4569e4529a3cdfb74e38fd98631',
            amount: 80,
            price: 0.89,
            to_addr: '0x1111111111111111111111111111111111111111',
          },
        ],
        receives: [],
      },
    },
    {
      user_id: userId,
      chain_id: 'arb',
      table_id: 'tx.arb',
      event_id: `${supplyTxId}:tx`,
      block_id: makeMockBlockId('arb', arbHeight - 200),
      block_height: arbHeight - 200,
      block_timestamp: nowSec - 86_400 * 3,
      event_data: {
        id: `${supplyTxId}:tx`,
        tx_id: supplyTxId,
        tx_index: 5,
        from: userId,
        to: '0x794a61358d6845594f94dc1db02a252b5b4814ad',
        cate_id: null,
        project_id: 'arb_aave3',
        project_name: 'Aave V3',
        other_addr: '0x794a61358d6845594f94dc1db02a252b5b4814ad',
        is_scam: false,
        tx: {
          from_addr: userId,
          to_addr: '0x794a61358d6845594f94dc1db02a252b5b4814ad',
          name: 'supply',
          status: 1,
          eth_gas_fee: 0.00005,
          usd_gas_fee: 0.15,
          value: 0,
          params: [],
        },
        sends: [
          {
            token_id: '0x912ce59144191c1204e64559fe8253a0e49e6548',
            amount: 100,
            price: 0.54,
            to_addr: '0x794a61358d6845594f94dc1db02a252b5b4814ad',
          },
        ],
        receives: [],
      },
    },
    {
      user_id: userId,
      chain_id: 'eth',
      table_id: 'tx.eth',
      event_id: `${scamTxId}:tx`,
      block_id: makeMockBlockId('eth', ethHeight - 240),
      block_height: ethHeight - 240,
      block_timestamp: nowSec - 86_400 * 4,
      event_data: {
        id: `${scamTxId}:tx`,
        tx_id: scamTxId,
        tx_index: 3,
        from: '0xdead00000000000000000000000000000000beef',
        to: userId,
        cate_id: 'receive',
        other_addr: '0xdead00000000000000000000000000000000beef',
        is_scam: true,
        tx: {
          from_addr: '0xdead00000000000000000000000000000000beef',
          to_addr: userId,
          name: 'airdrop',
          status: 1,
          eth_gas_fee: 0,
          usd_gas_fee: 0,
          value: 0,
          params: [],
        },
        sends: [],
        receives: [
          {
            token_id: '0x000000000000000000000000000000000000bad0',
            amount: 10000,
            price: 0,
            from_addr: '0xdead00000000000000000000000000000000beef',
          },
        ],
      },
    },
  ];
};
