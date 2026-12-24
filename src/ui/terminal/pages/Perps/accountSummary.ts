import BigNumber from 'bignumber.js';
import type {
  ClearinghouseState,
  FFastAssetCtx,
  SpotMeta,
} from '@rabby-wallet/hyperliquid-sdk';
import { COLLATERAL_TOKEN_TO_QUOTE } from '@/utils/perps/quoteAsset';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { getSpotBalanceKey } from './fundingConstants';
import type { MarketDataMap, SpotBalance, SpotState } from './types';

const USDC_TOKEN_ID = 0;

const PERPS_USD_FORMAT: BigNumber.Format = {
  prefix: '',
  decimalSeparator: '.',
  groupSeparator: ',',
  groupSize: 3,
  secondaryGroupSize: 0,
  fractionGroupSeparator: ' ',
  fractionGroupSize: 0,
  suffix: '',
};

export function formatPerpsUsd(
  value: number | string,
  roundingMode: BigNumber.RoundingMode = BigNumber.ROUND_DOWN
): string {
  const bn = new BigNumber(value || 0);
  if (bn.isNaN()) return '$0.00';
  const sign = bn.isNegative() ? '-' : '';
  return `${sign}$${bn.abs().toFormat(2, roundingMode, PERPS_USD_FORMAT)}`;
}

export function formatPerpsPct(ratio: number): string {
  const safe = Number.isFinite(ratio) ? ratio : 0;
  return `${(safe * 100).toFixed(2)}%`;
}

/**
 * Hyperliquid Unified Account Ratio (1:1 with Desktop & HL docs):
 *   for each collateral token T:
 *     crossMargin[T]    = sum across perp DEXs whose collateral is T of
 *                         that dex's `crossMaintenanceMarginUsed`
 *     isolatedMargin[T] = sum of `position.marginUsed` for isolated positions
 *                         in those DEXs
 *     available[T]      = spotTotal[T] - isolatedMargin[T]
 *     ratio[T]          = crossMargin[T] / available[T]  (skip if available <= 0)
 *   maxRatio = min(1, max(ratio across tokens))
 */
export function computeUnifiedAccountRatio({
  clearinghouseStateByDex,
  clearinghouseState,
  marketDataMap,
  spotBalancesMap,
}: {
  clearinghouseStateByDex: Record<string, ClearinghouseState>;
  clearinghouseState?: ClearinghouseState;
  marketDataMap: MarketDataMap;
  spotBalancesMap: Record<string, Pick<SpotBalance, 'total' | 'available'>>;
}): number {
  if (!clearinghouseState) return 0;

  const crossByQuote: Record<string, BigNumber> = {};
  const isolatedByQuote: Record<string, BigNumber> = {};

  const dexQuoteCache: Record<string, PerpsQuoteAsset | undefined> = {};
  const lookupDexQuote = (dexName: string) => {
    if (dexName in dexQuoteCache) return dexQuoteCache[dexName];
    const sample = Object.values(marketDataMap).find(
      (m) => (m.dexId || '') === (dexName || '')
    );
    dexQuoteCache[dexName] = sample?.quoteAsset;
    return dexQuoteCache[dexName];
  };

  const dexEntries = Object.entries(clearinghouseStateByDex);
  if (dexEntries.length > 0) {
    for (const [dexName, dexState] of dexEntries) {
      const quoteAsset = lookupDexQuote(dexName);
      if (!quoteAsset) continue;
      const prev = crossByQuote[quoteAsset] || new BigNumber(0);
      crossByQuote[quoteAsset] = prev.plus(
        new BigNumber(dexState?.crossMaintenanceMarginUsed || 0)
      );
    }
  } else if (Number(clearinghouseState.crossMaintenanceMarginUsed || 0) > 0) {
    crossByQuote.USDC = new BigNumber(
      clearinghouseState.crossMaintenanceMarginUsed || 0
    );
  }

  for (const ap of clearinghouseState.assetPositions || []) {
    if (ap.position.leverage?.type !== 'isolated') continue;
    const quoteAsset = marketDataMap[ap.position.coin]?.quoteAsset;
    if (!quoteAsset) continue;
    const prev = isolatedByQuote[quoteAsset] || new BigNumber(0);
    isolatedByQuote[quoteAsset] = prev.plus(
      new BigNumber(ap.position.marginUsed || 0)
    );
  }

  let maxRatio = new BigNumber(0);
  for (const [quoteAsset, crossMargin] of Object.entries(crossByQuote)) {
    const spotKey = getSpotBalanceKey(quoteAsset as PerpsQuoteAsset);
    const spotTotal = new BigNumber(spotBalancesMap[spotKey]?.total || 0);
    const isolatedMargin = isolatedByQuote[quoteAsset] || new BigNumber(0);
    const available = spotTotal.minus(isolatedMargin);
    if (available.gt(0)) {
      const ratio = crossMargin.dividedBy(available);
      if (ratio.gt(maxRatio)) maxRatio = ratio;
    }
  }

  return BigNumber.min(maxRatio, 1).toNumber();
}

export function computeCrossMarginRatio(
  clearinghouseState?: ClearinghouseState
): number {
  const denom = new BigNumber(
    clearinghouseState?.crossMarginSummary?.accountValue || 0
  ).plus(1e-8);
  return new BigNumber(clearinghouseState?.crossMaintenanceMarginUsed || 0)
    .dividedBy(denom)
    .toNumber();
}

export type SpotAssetCtxs = Record<string, FFastAssetCtx>;

const SETTLEMENT_TOKEN_IDS = new Set(
  Object.keys(COLLATERAL_TOKEN_TO_QUOTE).map(Number)
);

type SpotUniversePair = SpotMeta['universe'][number];

interface SpotPriceIndex {
  tokenIndexByName: Map<string, number>;
  tokenNameByIndex: Map<number, string>;
  usdcPairByBase: Map<number, SpotUniversePair>;
  anyPairByBase: Map<number, SpotUniversePair>;
}

const spotPriceIndexCache = new WeakMap<SpotMeta, SpotPriceIndex>();

function getSpotPriceIndex(spotMeta: SpotMeta): SpotPriceIndex {
  const cached = spotPriceIndexCache.get(spotMeta);
  if (cached) return cached;

  const tokenIndexByName = new Map<string, number>();
  const tokenNameByIndex = new Map<number, string>();
  for (const tk of spotMeta.tokens) {
    tokenIndexByName.set(tk.name, tk.index);
    tokenNameByIndex.set(tk.index, tk.name);
  }
  const usdcIndex = tokenIndexByName.get('USDC') ?? USDC_TOKEN_ID;

  const usdcPairByBase = new Map<number, SpotUniversePair>();
  const anyPairByBase = new Map<number, SpotUniversePair>();
  for (const u of spotMeta.universe) {
    const base = u.tokens[0];
    if (!anyPairByBase.has(base)) anyPairByBase.set(base, u);
    if (u.tokens[1] === usdcIndex && !usdcPairByBase.has(base)) {
      usdcPairByBase.set(base, u);
    }
  }

  const index: SpotPriceIndex = {
    tokenIndexByName,
    tokenNameByIndex,
    usdcPairByBase,
    anyPairByBase,
  };
  spotPriceIndexCache.set(spotMeta, index);
  return index;
}

const pairMarkPx = (
  pair: SpotUniversePair,
  spotAssetCtxs: SpotAssetCtxs
): string | undefined =>
  spotAssetCtxs['@' + pair.index]?.markPx ?? spotAssetCtxs[pair.name]?.markPx;

function usdcMarkPxInner(
  tokenName: string,
  spotAssetCtxs: SpotAssetCtxs,
  spotMeta: SpotMeta | null | undefined,
  visited: Set<string>
): number {
  if (!tokenName) return 0;
  if (tokenName === 'USDC') return 1;

  if (tokenName.startsWith('+')) {
    const px = spotAssetCtxs['#' + tokenName.slice(1)]?.markPx;
    return px ? Number(px) || 0 : 0;
  }

  if (!spotMeta) {
    // Fallback to $1 for known USD settlement stablecoins before spotMeta arrives.
    if (tokenName === 'USDT0' || tokenName === 'USDE' || tokenName === 'USDH') {
      return 1;
    }
    return 0;
  }

  const index = getSpotPriceIndex(spotMeta);
  const tokenIndex = index.tokenIndexByName.get(tokenName);
  if (tokenIndex == null) return 0;

  if (visited.has(tokenName)) return 0;
  visited.add(tokenName);

  const usdcPair = index.usdcPairByBase.get(tokenIndex);
  if (usdcPair) {
    const px = pairMarkPx(usdcPair, spotAssetCtxs);
    return px ? Number(px) || 0 : 0;
  }

  const anyPair = index.anyPairByBase.get(tokenIndex);
  if (!anyPair) return 0;
  const pairPx = pairMarkPx(anyPair, spotAssetCtxs);
  if (!pairPx) return 0;
  const quoteName = index.tokenNameByIndex.get(anyPair.tokens[1]);
  if (!quoteName || quoteName === tokenName) return 0;
  return (
    (Number(pairPx) || 0) *
    usdcMarkPxInner(quoteName, spotAssetCtxs, spotMeta, visited)
  );
}

export function usdcMarkPx(
  tokenName: string,
  spotAssetCtxs: SpotAssetCtxs,
  spotMeta: SpotMeta | null | undefined
): number {
  return usdcMarkPxInner(tokenName, spotAssetCtxs, spotMeta, new Set());
}

export function computeSpotPortfolioValue(
  balances: SpotBalance[],
  spotAssetCtxs: SpotAssetCtxs,
  spotMeta: SpotMeta | null | undefined
): number {
  let total = new BigNumber(0);
  for (const b of balances || []) {
    const px = usdcMarkPx(b.coin, spotAssetCtxs, spotMeta);
    total = total.plus(new BigNumber(b.total || 0).times(px));
  }
  return total.toNumber();
}

export function computeTotalCollateralBalance(
  balances: SpotBalance[],
  spotAssetCtxs: SpotAssetCtxs,
  spotMeta: SpotMeta | null | undefined
): number {
  let total = new BigNumber(0);
  for (const b of balances || []) {
    if (!SETTLEMENT_TOKEN_IDS.has(b.token)) continue;
    const px = usdcMarkPx(b.coin, spotAssetCtxs, spotMeta);
    total = total.plus(new BigNumber(b.total || 0).times(px));
  }
  return total.toNumber();
}

export function computeLtvAdjustedPortfolioValue(
  balances: SpotBalance[],
  spotAssetCtxs: SpotAssetCtxs,
  spotMeta: SpotMeta | null | undefined
): number {
  let total = new BigNumber(0);
  for (const b of balances || []) {
    let weight = 0;
    if (SETTLEMENT_TOKEN_IDS.has(b.token)) {
      weight = 1;
    } else {
      const ltv = Number((b as SpotBalance & { ltv?: string }).ltv || 0);
      weight = ltv > 0 ? ltv : 0;
    }
    if (weight === 0) continue;
    const px = usdcMarkPx(b.coin, spotAssetCtxs, spotMeta);
    total = total.plus(new BigNumber(b.total || 0).times(px).times(weight));
  }
  return total.toNumber();
}

export function computePortfolioMarginRatio(
  spotState?: Pick<SpotState, 'portfolioMarginRatio'> | null
): number {
  return Number(spotState?.portfolioMarginRatio || 0);
}

export function computeBorrowCapUsed(
  spotState?: { tokenToPortfolioBorrowRatio?: [number, string][] } | null
): number {
  const entry = (spotState?.tokenToPortfolioBorrowRatio || []).find(
    ([tokenId]) => tokenId === USDC_TOKEN_ID
  );
  const ratio = entry ? Number(entry[1]) || 0 : 0;
  return Math.min(1, ratio);
}
