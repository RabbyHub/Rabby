import React from 'react';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { CHAINS_ENUM } from '@/constant';
import {
  ARB_USDC_TOKEN_ID,
  ARB_USDC_TOKEN_SERVER_CHAIN,
  HYPE_USDC_TOKEN_ID,
  HYPE_USDC_TOKEN_SERVER_CHAIN,
} from '@/constant/perps';
import { findChainByServerID } from '@/utils/chain';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { isSameAddress } from '@/ui/utils';
import { ReactComponent as RcIconUSDC } from '@/ui/assets/perps/IconUSDC.svg';
import { ReactComponent as RcIconUSDT } from '@/ui/assets/perps/IconUSDT.svg';
import { ReactComponent as RcIconUSDE } from '@/ui/assets/perps/IconUSDE.svg';
import { ReactComponent as RcIconUSDH } from '@/ui/assets/perps/IconUSDH.svg';

export const ALL_PERPS_QUOTE_ASSETS: PerpsQuoteAsset[] = [
  'USDC',
  'USDT',
  'USDE',
  'USDH',
];

export const QUOTE_ASSET_ICON_MAP: Record<
  PerpsQuoteAsset,
  React.FC<React.SVGProps<SVGSVGElement>>
> = {
  USDC: RcIconUSDC,
  USDT: RcIconUSDT,
  USDE: RcIconUSDE,
  USDH: RcIconUSDH,
};

export function getSpotBalanceKey(asset: PerpsQuoteAsset): string {
  return asset === 'USDT' ? 'USDT0' : asset;
}

export const ARB_USDC_TOKEN_ITEM: TokenItem = {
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

export const HYPE_USDC_TOKEN_ITEM: TokenItem = {
  ...ARB_USDC_TOKEN_ITEM,
  id: HYPE_USDC_TOKEN_ID,
  chain: HYPE_USDC_TOKEN_SERVER_CHAIN,
} as TokenItem;

export const HYPE_USDT_TOKEN_ITEM: TokenItem = {
  ...HYPE_USDC_TOKEN_ITEM,
  id: 'hype-usdt',
  name: 'Tether USD',
  optimized_symbol: 'USDT',
  symbol: 'USDT',
  display_symbol: 'USDT',
  logo_url:
    'https://static.debank.com/image/ink_token/logo_url/0x0200c29006150606b650577bbe7b6248f58470c1/8bba37fddc2774e06a94b8952e3e3ad7.png',
} as TokenItem;

export const HYPE_USDE_TOKEN_ITEM: TokenItem = {
  ...HYPE_USDC_TOKEN_ITEM,
  id: 'hype-usde',
  name: 'USDe',
  optimized_symbol: 'USDE',
  symbol: 'USDE',
  display_symbol: 'USDE',
  logo_url:
    'https://static.debank.com/image/hyper_token/logo_url/0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34/2b2f84856552421d8305bbc71db49979.png',
} as TokenItem;

export const HYPE_USDH_TOKEN_ITEM: TokenItem = {
  ...HYPE_USDC_TOKEN_ITEM,
  id: 'hype-usdh',
  name: 'USDH',
  optimized_symbol: 'USDH',
  symbol: 'USDH',
  display_symbol: 'USDH',
  logo_url:
    'https://static.debank.com/image/hyper_token/logo_url/0x111111a1a0667d36bd57c0a9f569b98057111111/45fe2106ae3488029ae9fbf922f1678a.png',
} as TokenItem;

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

export function isHypeDepositToken(
  token?: Pick<TokenItem, 'id' | 'chain'> | null
): boolean {
  return (
    !!token &&
    token.chain === HYPE_USDC_TOKEN_SERVER_CHAIN &&
    isSameAddress(token.id, HYPE_USDC_TOKEN_ID)
  );
}

export function isArbDirectDepositToken(
  token?: Pick<TokenItem, 'id' | 'chain'> | null
): boolean {
  return (
    !!token &&
    token.chain === ARB_USDC_TOKEN_SERVER_CHAIN &&
    isSameAddress(token.id, ARB_USDC_TOKEN_ID)
  );
}

export function isDirectDepositToken(
  token?: Pick<TokenItem, 'id' | 'chain'> | null
): boolean {
  return isArbDirectDepositToken(token) || isHypeDepositToken(token);
}

export function depositTokenKey(
  token: Pick<TokenItem, 'id' | 'chain'>
): string {
  return `${token.chain}/${token.id.toLowerCase()}`;
}

/**
 * Matches Desktop `sortTokenList`: always includes ARB USDC and HYPE USDC,
 * filters invalid/scam rows defensively, sorts supported chains first, then
 * USD value descending.
 */
export function sortDepositTokenList(
  tokenList: TokenItem[],
  supportedChains: CHAINS_ENUM[]
): TokenItem[] {
  const seen = new Set<string>();
  const items: TokenItem[] = [];
  for (const token of tokenList || []) {
    if (
      token.is_scam ||
      token.is_suspicious ||
      !Number.isFinite(token.amount) ||
      !Number.isFinite(token.price) ||
      !Number.isInteger(token.decimals) ||
      token.decimals < 0 ||
      token.decimals > 255
    ) {
      continue;
    }
    const key = depositTokenKey(token);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(token);
  }

  if (!items.some((t) => isArbDirectDepositToken(t))) {
    items.push({ ...ARB_USDC_TOKEN_ITEM, amount: 0 });
  }
  if (!items.some((t) => isHypeDepositToken(t))) {
    items.push({ ...HYPE_USDC_TOKEN_ITEM, amount: 0 });
  }

  items.sort((a, b) => {
    const aChain = findChainByServerID(a.chain)?.enum || CHAINS_ENUM.ETH;
    const bChain = findChainByServerID(b.chain)?.enum || CHAINS_ENUM.ETH;
    const aSupported =
      isDirectDepositToken(a) || supportedChains.includes(aChain);
    const bSupported =
      isDirectDepositToken(b) || supportedChains.includes(bChain);
    if (aSupported && !bSupported) return -1;
    if (!aSupported && bSupported) return 1;
    return b.amount * b.price - a.amount * a.price;
  });

  return items;
}
