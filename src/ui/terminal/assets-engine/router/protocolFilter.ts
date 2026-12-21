import type { TxHistoryItemRow } from '@/db/schema/history';

const MAX_UNSUPPORTED_PROTOCOL_CACHE = 500;

/**
 * History `cate_id` values from DeBankCore (`main/apis/history.py`) that can
 * NEVER mutate a user's DeFi protocol positions, even when `project_id` is set
 * (e.g. approving Uniswap/Aave or sending a token to a protocol/CEX contract).
 * Note: `debt_liquidated` and `null`/`""` are intentionally NOT in this set.
 */
const NON_PORTFOLIO_CATE_IDS = new Set([
  'approve',
  'send',
  'receive',
  'cancel',
  'deploy',
]);

/**
 * Known project slugs (matched either as full `project_id` or after stripping a
 * `<chain>_` prefix) that never hold DeFi portfolio positions (`is_support_portfolio = false`):
 * pure swap routers/aggregators, bridge routers, NFT marketplaces, naming/infra contracts.
 * Kept intentionally conservative so protocols that also offer LP/staking/vaults
 * (e.g. uniswap, stargate, 1inch_staking, aerodrome) are never statically blocked.
 */
const KNOWN_NON_PORTFOLIO_SLUGS = new Set([
  'odos',
  'paraswap',
  '0x',
  'matcha',
  'cowswap',
  'openocean',
  'rabbyswap',
  'rabby',
  'metamask',
  'okx_dex',
  'lifi',
  'jumper',
  'socket',
  'bungee',
  'opensea',
  'blur',
  'magiceden',
  'looksrare',
  'ens',
  'safe',
  'gnosis_safe',
  'multicall',
  'disperse',
  'weth',
  'usdc',
  'usdt',
]);

/**
 * Matches contract method names that unambiguously represent a pure token swap.
 */
const PURE_SWAP_METHOD_RE = /(?:swap|exactinput|exactoutput|sellto|transformerc20|fillotcorder|unoswap)/i;

/**
 * Guard: if the method name also hints at liquidity/staking/lending/vault/zap
 * position mutation, NEVER classify it as a pure swap.
 */
const POSITION_MUTATION_METHOD_RE = /(?:liquidit|mint|burn|stake|unstake|deposit|withdraw|borrow|repay|claim|vault|position|farm|lend|supply|redeem|zap|migrate|compound|harvest|lock|unlock|gauge|pool|add|remove)/i;

/**
 * Session-scoped bounded LRU negative cache of `project_id`s that the backend
 * has already confirmed as unsupported/not-found for `/v1/user/protocol`.
 */
const unsupportedProtocolCache = new Set<string>();

const normalizeProjectId = (projectId: string) =>
  projectId.trim().toLowerCase();

const extractProjectSlug = (normalizedId: string): string => {
  const underscoreIdx = normalizedId.indexOf('_');
  if (underscoreIdx > 0 && underscoreIdx < normalizedId.length - 1) {
    return normalizedId.slice(underscoreIdx + 1);
  }
  return normalizedId;
};

export const isKnownNonPortfolioProject = (projectId: string): boolean => {
  const normalized = normalizeProjectId(projectId);
  if (!normalized) {
    return true;
  }
  if (KNOWN_NON_PORTFOLIO_SLUGS.has(normalized)) {
    return true;
  }
  const slug = extractProjectSlug(normalized);
  return KNOWN_NON_PORTFOLIO_SLUGS.has(slug);
};

export const isCachedUnsupportedProtocol = (projectId: string): boolean => {
  const normalized = normalizeProjectId(projectId);
  if (!normalized) {
    return true;
  }
  if (!unsupportedProtocolCache.has(normalized)) {
    return false;
  }
  // Refresh LRU recency.
  unsupportedProtocolCache.delete(normalized);
  unsupportedProtocolCache.add(normalized);
  return true;
};

export const markProtocolUnsupported = (projectId: string): void => {
  const normalized = normalizeProjectId(projectId);
  if (!normalized) {
    return;
  }
  if (unsupportedProtocolCache.has(normalized)) {
    unsupportedProtocolCache.delete(normalized);
  }
  unsupportedProtocolCache.add(normalized);
  while (unsupportedProtocolCache.size > MAX_UNSUPPORTED_PROTOCOL_CACHE) {
    const oldest = unsupportedProtocolCache.values().next().value;
    if (oldest === undefined) {
      break;
    }
    unsupportedProtocolCache.delete(oldest);
  }
};

export const clearUnsupportedProtocolCache = (): void => {
  unsupportedProtocolCache.clear();
};

/**
 * Returns true iff the transaction looks like a pure token-for-token swap
 * (both sends and receives present, method name clearly indicates a swap, and
 * no liquidity/staking/lending/vault/zap keywords are present).
 */
export const isPureSwapTx = (item: TxHistoryItemRow): boolean => {
  const hasSends = (item.sends?.length ?? 0) > 0;
  const hasReceives = (item.receives?.length ?? 0) > 0;
  if (!hasSends || !hasReceives) {
    return false;
  }
  const methodName = item.tx?.name?.trim();
  if (!methodName) {
    return false;
  }
  if (POSITION_MUTATION_METHOD_RE.test(methodName)) {
    return false;
  }
  return PURE_SWAP_METHOD_RE.test(methodName);
};

/**
 * Decides whether a successful transaction carrying `project_id` should
 * trigger an incremental `/v1/user/protocol` refresh.
 */
export const shouldRefreshProtocolForTx = (item: TxHistoryItemRow): boolean => {
  const projectId = item.project_id?.trim();
  if (!projectId) {
    return false;
  }
  if (item.tx?.status === 0) {
    return false;
  }
  const cateId = item.cate_id?.trim().toLowerCase();
  if (cateId && NON_PORTFOLIO_CATE_IDS.has(cateId)) {
    return false;
  }
  if (
    isKnownNonPortfolioProject(projectId) ||
    isCachedUnsupportedProtocol(projectId)
  ) {
    return false;
  }
  if (isPureSwapTx(item)) {
    return false;
  }
  return true;
};
