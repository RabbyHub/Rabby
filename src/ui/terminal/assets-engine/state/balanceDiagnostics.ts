import type {
  ComplexProtocol,
  PortfolioItem,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { isPureSwapTx } from '../router/protocolFilter';

/**
 * Matches DeBankCore `/v1/user/total_balance` token formula (`is_all=False`):
 * only counts tokens with `is_core === true` and `is_verified !== false`.
 */
export const computeCoreTokenUsdTotal = (tokens: TokenItem[]): number => {
  let total = 0;
  for (const token of tokens) {
    if (token.is_core !== true || token.is_verified === false) {
      continue;
    }
    const usd = (Number(token.price) || 0) * (Number(token.amount) || 0);
    if (Number.isFinite(usd) && usd > 0) {
      total += usd;
    }
  }
  return total;
};

/**
 * Mirrors DesktopProfile (`useSortTokens`) 3-tier token ordering so `useExpandList`
 * folds low-value and non-core tokens identically:
 * 1) `is_core === true` with positive USD value, descending by USD value
 * 2) Remaining tokens with `amount > 0` (non-core / zero-price), descending by USD value
 * 3) Zero-balance tokens
 */
export const sortDisplayTokensByCoreTier = <
  T extends {
    is_core?: boolean | null;
    amount?: number;
    price?: number;
    _usdValue?: number;
  }
>(
  tokens: T[]
): T[] => {
  const coreValued: T[] = [];
  const otherPositiveAmount: T[] = [];
  const zeroAmount: T[] = [];

  const readUsd = (item: T) => {
    const val =
      typeof item._usdValue === 'number' && Number.isFinite(item._usdValue)
        ? item._usdValue
        : Math.abs((Number(item.price) || 0) * (Number(item.amount) || 0));
    return Number.isFinite(val) ? val : 0;
  };

  for (const item of tokens) {
    const usd = readUsd(item);
    const amount = Number(item.amount) || 0;
    if (usd > 0 && item.is_core === true) {
      coreValued.push(item);
    } else if (amount > 0) {
      otherPositiveAmount.push(item);
    } else {
      zeroAmount.push(item);
    }
  }

  coreValued.sort((a, b) => readUsd(b) - readUsd(a));
  otherPositiveAmount.sort((a, b) => readUsd(b) - readUsd(a));
  return [...coreValued, ...otherPositiveAmount, ...zeroAmount];
};

/**
 * Mirrors DesktopProfile `TokenTab` fold baseline:
 * sums `_usdValue` of `is_core` tokens in the currently visible (chain-filtered) list.
 */
export const computeCoreDisplayTokensUsdTotal = (
  tokens: Array<{ is_core?: boolean | null; _usdValue?: number }>
): number => {
  let total = 0;
  for (const item of tokens) {
    if (item.is_core) {
      const usd = Number(item._usdValue) || 0;
      if (Number.isFinite(usd) && usd > 0) {
        total += usd;
      }
    }
  }
  return total;
};

/**
 * Sums positive protocol net worth across currently displayed protocols
 * as the baseline for DesktopProfile's 0.1% DeFi fold threshold.
 */
export const computeDisplayProtocolsNetWorth = (
  protocols: Array<{ netWorth?: number }>
): number => {
  let total = 0;
  for (const project of protocols) {
    const net = Number(project.netWorth) || 0;
    if (Number.isFinite(net) && net > 0) {
      total += net;
    }
  }
  return total;
};

/**
 * Matches DeBankCore `/v1/user/total_balance` DeFi formula (`position.py`):
 * clamps negative net_usd_value to 0 per individual portfolio position (not per project).
 */
export const computePositionClampedProtocolUsdTotal = (
  protocols: ComplexProtocol[]
): number => {
  let total = 0;
  for (const protocol of protocols) {
    const items = protocol?.portfolio_item_list;
    if (!Array.isArray(items)) {
      continue;
    }
    for (const item of items) {
      const net = Number(item?.stats?.net_usd_value) || 0;
      if (Number.isFinite(net) && net > 0) {
        total += net;
      }
    }
  }
  return total;
};

/**
 * Matches a single token against a transaction row (sends, receives, or approve),
 * mirroring `historyDbService.queryRecent`'s `tokenId` filter for memory-backed accounts.
 */
export const matchesHistoryToken = (
  item: Pick<TxHistoryItemRow, 'sends' | 'receives' | 'token_approve'>,
  tokenId?: string
): boolean => {
  if (!tokenId) {
    return true;
  }
  const normalized = tokenId.toLowerCase();
  return (
    Boolean(
      item.sends?.some((t) => t.token_id?.toLowerCase() === normalized)
    ) ||
    Boolean(
      item.receives?.some((t) => t.token_id?.toLowerCase() === normalized)
    ) ||
    item.token_approve?.token_id?.toLowerCase() === normalized
  );
};

export type ProtocolPositionCategory =
  | 'lending'
  | 'reward'
  | 'locked'
  | 'other';

export interface ProtocolHistoryMatchTarget {
  projectId: string;
  poolProjectId?: string;
  chain?: string;
  /** All EVM addresses tied to this position (pool.id, pool.controller, proxy_contract_id). */
  positionAddresses: string[];
  /** EVM addresses unique to this position (not shared with sibling positions). */
  exclusivePositionAddresses: string[];
  /** EVM addresses belonging exclusively to sibling positions in the same protocol. */
  siblingOnlyAddresses: string[];
  /** Lowercased token IDs held/owed/rewarded in this position. */
  positionTokenIds: string[];
  /** Lowercased token IDs belonging to sibling positions in the same protocol. */
  siblingPositionTokenIds: string[];
  /** Total position count under this protocol. */
  siblingCount: number;
  positionCategory: ProtocolPositionCategory;
}

const NON_POSITION_CATE_IDS = new Set(['send', 'receive', 'cancel', 'deploy']);
const LENDING_ONLY_METHOD_RE = /(?:borrow|repay|supply|liquidat)/i;
const LOCK_ONLY_METHOD_RE = /(?:^lock|unlock|createlock|increaseamount|increaseunlocktime|relock)/i;
const EVM_ADDRESS_RE = /^0x[0-9a-f]{40}$/i;

const collectPortfolioAddresses = (portfolio: PortfolioItem): string[] => {
  const candidates = [
    portfolio.pool?.id,
    portfolio.pool?.controller,
    portfolio.proxy_detail?.proxy_contract_id,
  ];
  const out = new Set<string>();
  for (const raw of candidates) {
    const trimmed = raw?.trim().toLowerCase();
    if (trimmed && EVM_ADDRESS_RE.test(trimmed)) {
      out.add(trimmed);
    }
  }
  return Array.from(out);
};

const collectPortfolioTokenIds = (portfolio: PortfolioItem): string[] => {
  const out = new Set<string>();
  const addList = (list?: Array<{ id?: string }>) => {
    if (!Array.isArray(list)) return;
    for (const token of list) {
      const id = token?.id?.trim().toLowerCase();
      if (id) out.add(id);
    }
  };
  const addSingle = (token?: { id?: string }) => {
    const id = token?.id?.trim().toLowerCase();
    if (id) out.add(id);
  };

  addList(portfolio.asset_token_list);
  const d = portfolio.detail;
  if (d) {
    addList(d.supply_token_list);
    addList(d.borrow_token_list);
    addList(d.reward_token_list);
    addList(d.collateral_token_list);
    addList(d.token_list);
    addSingle(d.token);
    addSingle(d.position_token);
    addSingle(d.margin_token);
    addSingle(d.base_token);
    addSingle(d.quote_token);
    addSingle(d.underlying_token);
    addSingle(d.strike_token);
    addSingle(d.share_token);
  }
  return Array.from(out);
};

const inferPositionCategory = (
  portfolio: PortfolioItem
): ProtocolPositionCategory => {
  const types = (portfolio.detail_types || []).map((t) => t.toLowerCase());
  const name = (portfolio.name || '').toLowerCase();
  if (
    types.includes('lending') ||
    name.includes('lend') ||
    name.includes('borrow')
  ) {
    return 'lending';
  }
  if (types.includes('reward') || name.includes('reward')) {
    return 'reward';
  }
  if (types.includes('locked') || name.includes('lock')) {
    return 'locked';
  }
  return 'other';
};

/**
 * Builds a matcher descriptor for a selected DeFi position within a protocol,
 * separating position-exclusive vs sibling-shared contracts and tokens so
 * multi-position protocols disambiguate cleanly without hiding valid history.
 */
export const buildProtocolHistoryMatchTarget = ({
  projectId,
  chain,
  selectedPortfolio,
  allPortfolios,
  selectedIndex,
}: {
  projectId: string;
  chain?: string;
  selectedPortfolio: PortfolioItem;
  allPortfolios: PortfolioItem[];
  selectedIndex: number;
}): ProtocolHistoryMatchTarget => {
  const posAddrs = collectPortfolioAddresses(selectedPortfolio);
  const posAddrSet = new Set(posAddrs);
  const siblingAddrSet = new Set<string>();
  const siblingTokenSet = new Set<string>();

  allPortfolios.forEach((item, idx) => {
    if (idx === selectedIndex) {
      return;
    }
    for (const addr of collectPortfolioAddresses(item)) {
      siblingAddrSet.add(addr);
    }
    for (const tokenId of collectPortfolioTokenIds(item)) {
      siblingTokenSet.add(tokenId);
    }
  });

  const exclusivePositionAddresses = posAddrs.filter(
    (addr) => !siblingAddrSet.has(addr)
  );
  const siblingOnlyAddresses = Array.from(siblingAddrSet).filter(
    (addr) => !posAddrSet.has(addr)
  );

  return {
    projectId: projectId.trim().toLowerCase(),
    poolProjectId: selectedPortfolio.pool?.project_id?.trim().toLowerCase(),
    chain,
    positionAddresses: posAddrs,
    exclusivePositionAddresses,
    siblingOnlyAddresses,
    positionTokenIds: collectPortfolioTokenIds(selectedPortfolio),
    siblingPositionTokenIds: Array.from(siblingTokenSet),
    siblingCount: Math.max(1, allPortfolios.length),
    positionCategory: inferPositionCategory(selectedPortfolio),
  };
};

/**
 * Matches an on-chain history row against a selected DeFi protocol position:
 * 1. Same chain + protocol ownership (`project_id` or pool/controller/proxy contract fallback).
 * 2. Excludes non-position noise (pure swaps via `isPureSwapTx`, plain send/receive/cancel/deploy);
 *    keeps `approve`/`revoke` only when the approved token belongs to this position.
 * 3. For multi-position protocols, disambiguates via exclusive contracts -> token overlap ->
 *    semantic guard, falling back to inclusive display when ambiguous so real activity isn't dropped.
 */
export const matchesHistoryProtocol = (
  item: TxHistoryItemRow,
  target?: ProtocolHistoryMatchTarget | null
): boolean => {
  if (!target) {
    return true;
  }
  if (target.chain && item.chain !== target.chain) {
    return false;
  }

  const itemProjectId = item.project_id?.trim().toLowerCase() || '';
  const matchesProject = Boolean(
    itemProjectId &&
      (itemProjectId === target.projectId ||
        (target.poolProjectId && itemProjectId === target.poolProjectId))
  );

  const txAddresses: string[] = [];
  const otherAddr = item.other_addr?.trim().toLowerCase();
  if (otherAddr) txAddresses.push(otherAddr);
  const toAddr = item.tx?.to_addr?.trim().toLowerCase();
  if (toAddr && toAddr !== otherAddr) txAddresses.push(toAddr);

  const posAddrSet = new Set(target.positionAddresses);
  const matchesAnyPosAddr = txAddresses.some((addr) => posAddrSet.has(addr));

  if (!matchesProject && !matchesAnyPosAddr) {
    return false;
  }

  const cateId = (item.cate_id || '').trim().toLowerCase();
  if (cateId && NON_POSITION_CATE_IDS.has(cateId)) {
    return false;
  }

  if (isPureSwapTx(item)) {
    return false;
  }

  const posTokenSet = new Set(target.positionTokenIds);
  const siblingOnlyAddrSet = new Set(target.siblingOnlyAddresses);

  if (cateId === 'approve') {
    if (txAddresses.some((addr) => siblingOnlyAddrSet.has(addr))) {
      return false;
    }
    const approvedTokenId = item.token_approve?.token_id?.trim().toLowerCase();
    return Boolean(approvedTokenId && posTokenSet.has(approvedTokenId));
  }

  if (target.siblingCount <= 1) {
    return true;
  }

  const exclusiveAddrSet = new Set(target.exclusivePositionAddresses);
  if (txAddresses.some((addr) => exclusiveAddrSet.has(addr))) {
    return true;
  }
  if (txAddresses.some((addr) => siblingOnlyAddrSet.has(addr))) {
    return false;
  }

  const methodName = (item.tx?.name || '').trim();
  if (
    target.positionCategory === 'reward' &&
    methodName &&
    (LENDING_ONLY_METHOD_RE.test(methodName) ||
      LOCK_ONLY_METHOD_RE.test(methodName))
  ) {
    return false;
  }

  const txTokenIds = new Set<string>();
  for (const s of item.sends || []) {
    const id = s.token_id?.trim().toLowerCase();
    if (id) txTokenIds.add(id);
  }
  for (const r of item.receives || []) {
    const id = r.token_id?.trim().toLowerCase();
    if (id) txTokenIds.add(id);
  }
  const approveTid = item.token_approve?.token_id?.trim().toLowerCase();
  if (approveTid) txTokenIds.add(approveTid);

  if (txTokenIds.size > 0) {
    const siblingTokenSet = new Set(target.siblingPositionTokenIds);
    let hitsThis = false;
    let hitsSibling = false;
    for (const tid of txTokenIds) {
      if (posTokenSet.has(tid)) hitsThis = true;
      if (siblingTokenSet.has(tid)) hitsSibling = true;
    }
    if (hitsThis) {
      return true;
    }
    if (hitsSibling) {
      return false;
    }
  }

  return true;
};
