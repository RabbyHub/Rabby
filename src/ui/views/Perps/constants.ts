import {
  ARB_USDC_TOKEN_ID,
  ARB_USDC_TOKEN_SERVER_CHAIN,
  HYPE_USDC_TOKEN_ID,
  HYPE_USDC_TOKEN_SERVER_CHAIN,
  PERPS_REFERENCE_CODE,
} from '@/constant/perps';
export * from '@/constant/perps';
import {
  PerpTopTokenV3,
  TokenItem,
  PerpTopTokenCategory,
} from '@rabby-wallet/rabby-api/dist/types';

export const ARB_USDC_TOKEN_ITEM = {
  id: ARB_USDC_TOKEN_ID,
  chain: ARB_USDC_TOKEN_SERVER_CHAIN,
  name: 'USD Coin',
  optimized_symbol: 'USDC',
  symbol: 'USDC',
  logo_url:
    'https://static.debank.com/image/arb_token/logo_url/0xaf88d065e77c8cc2239327c5edb3a432268e5831/fffcd27b9efff5a86ab942084c05924d.png',
  amount: 0,
  price: 1,
  decimals: 6,
  display_symbol: 'USDC',
  is_core: false,
  is_verified: false,
  is_wallet: false,
  is_scam: false,
  is_infinity: false,
  is_suspicious: false,
  time_at: 0,
} as TokenItem;
export const HYPE_USDC_TOKEN_ITEM = {
  id: HYPE_USDC_TOKEN_ID,
  chain: HYPE_USDC_TOKEN_SERVER_CHAIN,
  name: 'USD Coin',
  optimized_symbol: 'USDC',
  symbol: 'USDC',
  logo_url:
    'https://static.debank.com/image/arb_token/logo_url/0xaf88d065e77c8cc2239327c5edb3a432268e5831/fffcd27b9efff5a86ab942084c05924d.png',
  amount: 0,
  price: 1,
  decimals: 6,
  display_symbol: 'USDC',
  is_core: false,
  is_verified: false,
  is_wallet: false,
  is_scam: false,
  is_infinity: false,
  is_suspicious: false,
  time_at: 0,
} as TokenItem;

export const HYPE_USDT_TOKEN_ITEM = {
  ...HYPE_USDC_TOKEN_ITEM,
  id: 'hype-usdt',
  name: 'Tether USD',
  optimized_symbol: 'USDT',
  symbol: 'USDT',
  display_symbol: 'USDT',
  logo_url:
    'https://static.debank.com/image/ink_token/logo_url/0x0200c29006150606b650577bbe7b6248f58470c1/8bba37fddc2774e06a94b8952e3e3ad7.png',
} as TokenItem;

export const HYPE_USDE_TOKEN_ITEM = {
  ...HYPE_USDC_TOKEN_ITEM,
  id: 'hype-usde',
  name: 'USDe',
  optimized_symbol: 'USDE',
  symbol: 'USDE',
  display_symbol: 'USDE',
  logo_url:
    'https://static.debank.com/image/hyper_token/logo_url/0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34/2b2f84856552421d8305bbc71db49979.png',
} as TokenItem;

export const HYPE_USDH_TOKEN_ITEM = {
  ...HYPE_USDC_TOKEN_ITEM,
  id: 'hype-usdh',
  name: 'USDH',
  optimized_symbol: 'USDH',
  symbol: 'USDH',
  display_symbol: 'USDH',
  logo_url:
    'https://static.debank.com/image/hyper_token/logo_url/0x111111a1a0667d36bd57c0a9f569b98057111111/45fe2106ae3488029ae9fbf922f1678a.png',
} as TokenItem;

// Tokens grouped by chain for withdraw chain/token selection
export const WITHDRAW_CHAIN_TOKENS: Record<string, TokenItem[]> = {
  [ARB_USDC_TOKEN_SERVER_CHAIN]: [ARB_USDC_TOKEN_ITEM],
  [HYPE_USDC_TOKEN_SERVER_CHAIN]: [
    HYPE_USDC_TOKEN_ITEM,
    HYPE_USDT_TOKEN_ITEM,
    HYPE_USDE_TOKEN_ITEM,
    HYPE_USDH_TOKEN_ITEM,
  ],
};

export const WITHDRAW_CHAINS = [
  { chainEnum: 'ARBITRUM' as const, serverChain: ARB_USDC_TOKEN_SERVER_CHAIN },
  { chainEnum: 'HYPER' as const, serverChain: HYPE_USDC_TOKEN_SERVER_CHAIN },
];

export function isDirectDepositToken(token: TokenItem): boolean {
  return (
    (token.id === ARB_USDC_TOKEN_ID &&
      token.chain === ARB_USDC_TOKEN_SERVER_CHAIN) ||
    (token.id === HYPE_USDC_TOKEN_ID &&
      token.chain === HYPE_USDC_TOKEN_SERVER_CHAIN)
  );
}

export function isHypeWithdrawToken(token?: TokenItem | null): boolean {
  return (
    token?.id === HYPE_USDC_TOKEN_ID &&
    token?.chain === HYPE_USDC_TOKEN_SERVER_CHAIN
  );
}

export enum CANDLE_MENU_KEY {
  ONE_HOUR = '1H',
  ONE_DAY = '1D',
  ONE_WEEK = '1W',
  ONE_MONTH = '1M',
  YTD = 'YTD',
  ALL = 'ALL',
}

export enum CANDLE_MENU_KEY_V2 {
  FIVE_MINUTES = '5M',
  FIFTEEN_MINUTES = '15M',
  ONE_HOUR = '1H',
  FOUR_HOURS = '4H',
  ONE_DAY = '1D',
  ONE_WEEK = '1W',
}

export enum CandlePeriod {
  ONE_MINUTE = '1m',
  THREE_MINUTES = '3m',
  FIVE_MINUTES = '5m',
  FIFTEEN_MINUTES = '15m',
  THIRTY_MINUTES = '30m',
  ONE_HOUR = '1h',
  TWO_HOURS = '2h',
  FOUR_HOURS = '4h',
  EIGHT_HOURS = '8h',
  TWELVE_HOURS = '12h',
  ONE_DAY = '1d',
  THREE_DAYS = '3d',
  ONE_WEEK = '1w',
  ONE_MONTH = '1M',
}

/**
 * Baked-in market lists, reached only when the API errors or returns empty.
 *
 * Loaded on demand rather than imported: PerpsTopAsset.json is ~110KB, this
 * module is pulled into the background bundle too (via sdkManager), and the
 * project doesn't set `sideEffects: false`, so a static import parks that
 * payload in both bundles for a path that almost never runs.
 */
export const loadDefaultTopAsset = async (): Promise<PerpTopTokenV3[]> =>
  ((await import('./constants/PerpsTopAsset.json'))
    .default as unknown) as PerpTopTokenV3[];

export const loadDefaultAssetCategory = async (): Promise<
  PerpTopTokenCategory[]
> =>
  ((await import('./constants/PerpsAssetCategory.json'))
    .default as unknown) as PerpTopTokenCategory[];

export enum PERPS_POSITION_RISK_LEVEL {
  SAFE = 'safe',
  WARNING = 'warning',
  DANGER = 'danger',
}

export const PERPS_MARGIN_SIGNIFICANT_DIGITS = 6;

export const PERPS_INVITE_URL = `https://app.hyperliquid.xyz/join/${PERPS_REFERENCE_CODE}`;

// =============== Multi-stablecoin / HIP-3 ===============
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import {
  ALL_PERPS_QUOTE_ASSETS,
  COLLATERAL_TOKEN_TO_QUOTE,
} from '@/utils/perps/quoteAsset';
export type { PerpsQuoteAsset };
export { ALL_PERPS_QUOTE_ASSETS, COLLATERAL_TOKEN_TO_QUOTE };

// Hyperliquid spot balance keys: USDT is keyed as 'USDT0' on the spot side.
export const getSpotBalanceKey = (asset: PerpsQuoteAsset): string =>
  asset === 'USDT' ? 'USDT0' : asset;

export const PERPS_LOW_BALANCE_THRESHOLD = 0.1;

// =============== Limit order open ===============

export type PerpsOpenOrderType = 'market' | 'limit';
