import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { formatAmount, formatPrice, formatUsdValue } from '@/ui/utils/number';
import { defaultTokenFilter } from '@/ui/utils/portfolio/lpToken';
import type { AbstractPortfolioToken } from '@/ui/utils/portfolio/types';
import {
  computeCoreDisplayTokensUsdTotal,
  computeCoreTokenUsdTotal,
  sortDisplayTokensByCoreTier,
} from '../../../assets-engine/state/balanceDiagnostics';
import type {
  JoinedUserTokenRow,
  StorageReadStore,
  TokenPriceRow,
} from '../../storage/schema';
import type {
  GetTokenDetailParams,
  GetTokenDetailResult,
  GetTokenListParams,
  GetTokenListResult,
  GetTokenTotalBalanceParams,
  GetTokenTotalBalanceResult,
  QueryComputeContext,
} from '../types';

/**
 * Token 域纯计算接口（零 React / 零 Redux / 零 i18n / 零 @/utils/chain 直接依赖）。
 * 执行 3 表 JOIN（user_token_balance + token_profile + token_price）并输出 UI 所需展示模型。
 */

/** 计算 24h 涨跌幅小数比率（如 0.052 表示 +5.20%，不可乘 100） */
export const computePrice24hChangeRatio = (
  priceRow?: TokenPriceRow
): number | null => {
  if (!priceRow) {
    return null;
  }
  const current = priceRow.price;
  const ago = priceRow.price_24h_ago;
  if (
    typeof current !== 'number' ||
    typeof ago !== 'number' ||
    !Number.isFinite(current) ||
    !Number.isFinite(ago) ||
    ago <= 0
  ) {
    return null;
  }
  return (current - ago) / ago;
};

const safeRawAmountHex = (rawAmount?: string): string | undefined => {
  if (!rawAmount || !/^\d+$/.test(rawAmount)) {
    return undefined;
  }
  try {
    return `0x${BigInt(rawAmount).toString(16)}`;
  } catch {
    return undefined;
  }
};

const joinedRowToTokenItem = (row: JoinedUserTokenRow): TokenItem => {
  const { balance, profile, price } = row;
  const fallbackSymbol =
    balance.token_id === balance.chain_id
      ? balance.chain_id.toUpperCase()
      : `${balance.token_id.slice(0, 6)}...`;

  return {
    id: balance.token_id,
    chain: balance.chain_id,
    name: profile?.name ?? fallbackSymbol,
    symbol: profile?.symbol ?? fallbackSymbol,
    display_symbol: profile?.symbol ?? fallbackSymbol,
    optimized_symbol: profile?.symbol ?? fallbackSymbol,
    decimals: profile?.decimals ?? 18,
    logo_url: profile?.logo ?? '',
    protocol_id: profile?.protocol_id ?? '',
    price: price?.price ?? 0,
    price_24h_change: computePrice24hChangeRatio(price),
    is_verified: profile?.is_verified ?? false,
    is_core: profile?.is_core ?? false,
    is_suspicious: profile?.is_suspicious ?? false,
    is_wallet: true,
    time_at: balance.block_timestamp,
    amount: balance.amount,
    raw_amount: balance.raw_amount,
    raw_amount_hex_str: safeRawAmountHex(balance.raw_amount),
  };
};

/** 将 TokenItem 转为 UI 组件直接消费的 AbstractPortfolioToken（纯函数） */
const toDisplayPortfolioToken = (token: TokenItem): AbstractPortfolioToken => {
  const formattedPrice = token.price || 0;
  const formattedAmount = token.amount || 0;
  const realUsdValue = formattedPrice * formattedAmount;
  const usdValue = Math.abs(realUsdValue);
  const symbol =
    token.display_symbol || token.optimized_symbol || token.symbol || '';

  return {
    id: `${token.id}${token.chain}`,
    _tokenId: token.id,
    chain: token.chain,
    symbol,
    logo_url: token.logo_url,
    amount: formattedAmount,
    price: formattedPrice,
    _realUsdValue: realUsdValue,
    _usdValue: usdValue,
    _amountStr: formatAmount(Math.abs(formattedAmount)),
    _priceStr: formatPrice(formattedPrice),
    _usdValueStr: formatUsdValue(usdValue),
    decimals: token.decimals,
    display_symbol: token.display_symbol,
    name: token.name,
    optimized_symbol: token.optimized_symbol,
    is_core: token.is_core,
    is_wallet: token.is_wallet,
    is_verified: token.is_verified,
    is_suspicious: token.is_suspicious,
    time_at: token.time_at,
    price_24h_change: token.price_24h_change,
    low_credit_score: token.low_credit_score,
    raw_amount_hex_str: token.raw_amount_hex_str,
    cex_ids: token.cex_ids || [],
    protocol_id: token.protocol_id,
    _amountChangeStr: '',
    _usdValueChangeStr: '-',
    _amountChangeUsdValueStr: '',
  };
};

/** 业务接口：getTokenList（3 表 JOIN + 过滤 amount>0 + 3 段排序 + 按链汇总） */
export const computeTokenList = async (
  store: StorageReadStore,
  params: GetTokenListParams,
  ctx: QueryComputeContext = {}
): Promise<GetTokenListResult> => {
  const address = params.address.toLowerCase();
  const chainId = params.chainId?.toLowerCase();

  // 仅查 amount > 0 的有效持仓，不把清零墓碑行透给 UI
  const joined = await store.queryJoinedUserTokens(address, {
    includeZero: false,
  });

  if (!joined.length) {
    return {
      tokens: [],
      allDisplayTokens: [],
      coreDisplayTokensUsdTotal: 0,
      totalTokenUsdValue: 0,
      chainUsdTotals: {},
    };
  }

  const rawTokens = joined.map(joinedRowToTokenItem);
  const filteredDisplay = rawTokens
    .filter(defaultTokenFilter)
    .map(toDisplayPortfolioToken)
    .filter((token) =>
      ctx.isValidChain ? ctx.isValidChain(token.chain) : true
    );

  const allDisplayTokens = sortDisplayTokensByCoreTier(filteredDisplay);
  const tokens = chainId
    ? allDisplayTokens.filter((token) => token.chain === chainId)
    : allDisplayTokens;

  const coreDisplayTokensUsdTotal = computeCoreDisplayTokensUsdTotal(tokens);
  const totalTokenUsdValue = computeCoreTokenUsdTotal(rawTokens);

  const chainUsdTotals: Record<string, number> = {};
  for (const token of rawTokens) {
    if (token.is_core !== true || token.is_verified === false) {
      continue;
    }
    const usd = (Number(token.price) || 0) * (Number(token.amount) || 0);
    if (Number.isFinite(usd) && usd > 0) {
      chainUsdTotals[token.chain] = (chainUsdTotals[token.chain] || 0) + usd;
    }
  }

  return {
    tokens,
    allDisplayTokens,
    coreDisplayTokensUsdTotal,
    totalTokenUsdValue,
    chainUsdTotals,
  };
};

/** 业务接口：getTokenDetail */
export const computeTokenDetail = async (
  store: StorageReadStore,
  params: GetTokenDetailParams,
  ctx: QueryComputeContext = {}
): Promise<GetTokenDetailResult> => {
  const list = await computeTokenList(store, { address: params.address }, ctx);
  const targetChain = params.chainId.toLowerCase();
  const targetToken = params.tokenId.toLowerCase();
  const found =
    list.allDisplayTokens.find(
      (item) =>
        item.chain.toLowerCase() === targetChain &&
        item._tokenId.toLowerCase() === targetToken
    ) ?? null;

  return { token: found };
};

/** 业务接口：getTokenTotalBalance */
export const computeTokenTotalBalance = async (
  store: StorageReadStore,
  params: GetTokenTotalBalanceParams,
  ctx: QueryComputeContext = {}
): Promise<GetTokenTotalBalanceResult> => {
  const list = await computeTokenList(store, { address: params.address }, ctx);
  return {
    totalCoreUsdValue: list.totalTokenUsdValue,
    chainUsdTotals: list.chainUsdTotals,
    tokenCount: list.allDisplayTokens.length,
  };
};
