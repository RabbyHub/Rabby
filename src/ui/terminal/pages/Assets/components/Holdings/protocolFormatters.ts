import type {
  PortfolioItem,
  PortfolioItemToken,
} from '@rabby-wallet/rabby-api/dist/types';
import type { DisplayedProject } from '@/ui/utils/portfolio/project';
import type { AbstractPortfolio } from '@/ui/utils/portfolio/types';
import { getTokenSymbol } from '@/ui/utils/token';
import { DAPPS } from '../../../Dapps/catalog';
import type { Dapp } from '../../../Dapps/catalog';

export type ProtocolPositionKind =
  | 'staking'
  | 'farming'
  | 'locked'
  | 'lending'
  | 'rewards'
  | 'liquidity'
  | 'deposit'
  | 'vesting'
  | 'yield'
  | 'perpetuals'
  | 'options'
  | 'nft'
  | 'prediction'
  | 'other';

export type ProtocolDetailTemplate =
  | 'common'
  | 'lending'
  | 'locked'
  | 'leveraged_farming'
  | 'vesting'
  | 'reward'
  | 'options_seller'
  | 'options_buyer'
  | 'perpetuals'
  | 'prediction'
  | 'nft_common'
  | 'nft_lending'
  | 'nft_fraction'
  | 'nft_p2p_lender'
  | 'nft_p2p_borrower'
  | 'unsupported';

const SUPPORTED_DETAIL_TYPES = new Set<ProtocolDetailTemplate>([
  'common',
  'lending',
  'locked',
  'leveraged_farming',
  'vesting',
  'reward',
  'options_seller',
  'options_buyer',
  'perpetuals',
  'prediction',
  'nft_common',
  'nft_lending',
  'nft_fraction',
  'nft_p2p_lender',
  'nft_p2p_borrower',
  'unsupported',
]);

/**
 * Unique selection key for a single position inside a protocol.
 * Includes the portfolio id (already `${pool.id}${position_index || ''}`).
 */
export const buildProtocolPositionKey = (
  projectId: string,
  portfolioId: string
): string => `${projectId.toLowerCase()}::${portfolioId}`;

export const summarizePortfolioAssets = (
  portfolio: Pick<AbstractPortfolio, '_tokenList' | 'name'>
): string => {
  const symbols = Array.from(
    new Set(
      (portfolio._tokenList || []).map((token) => token.symbol).filter(Boolean)
    )
  );
  if (!symbols.length) {
    return portfolio.name || 'Position';
  }
  if (symbols.length <= 3) {
    return symbols.join(' / ');
  }
  return `${symbols[0]} +${symbols.length - 1}`;
};

export const resolvePrimaryDetailType = (
  portfolio: Pick<PortfolioItem, 'detail_types'>
): ProtocolDetailTemplate => {
  const reversed = (portfolio.detail_types || []).slice().reverse();
  const matched = reversed.find((t): t is ProtocolDetailTemplate =>
    SUPPORTED_DETAIL_TYPES.has(t as ProtocolDetailTemplate)
  );
  return matched || 'unsupported';
};

export const resolveProtocolPositionKind = (
  portfolio: Pick<PortfolioItem, 'name' | 'detail_types'>
): ProtocolPositionKind => {
  const name = (portfolio.name || '').toLowerCase();
  const primaryType = resolvePrimaryDetailType(portfolio);

  if (
    primaryType === 'lending' ||
    name.includes('lend') ||
    name.includes('borrow')
  ) {
    return 'lending';
  }
  if (primaryType === 'locked' || name.includes('lock')) {
    return 'locked';
  }
  if (primaryType === 'vesting' || name.includes('vest')) {
    return 'vesting';
  }
  if (
    primaryType === 'reward' ||
    name.includes('reward') ||
    name.includes('claim')
  ) {
    return 'rewards';
  }
  if (primaryType === 'perpetuals' || name.includes('perp')) {
    return 'perpetuals';
  }
  if (
    primaryType === 'options_seller' ||
    primaryType === 'options_buyer' ||
    name.includes('option')
  ) {
    return 'options';
  }
  if (primaryType === 'prediction' || name.includes('predict')) {
    return 'prediction';
  }
  if (primaryType.startsWith('nft_') || name.includes('nft')) {
    return 'nft';
  }
  if (
    primaryType === 'leveraged_farming' ||
    name.includes('farm') ||
    name.includes('gauge')
  ) {
    return 'farming';
  }
  if (name.includes('stak')) {
    return 'staking';
  }
  if (name.includes('liquid') || name.includes('pool')) {
    return 'liquidity';
  }
  if (name.includes('yield')) {
    return 'yield';
  }
  if (
    name.includes('deposit') ||
    name.includes('vault') ||
    name.includes('saving')
  ) {
    return 'deposit';
  }
  return 'other';
};

/**
 * Semantic i18n key for `common` positions' primary supplied assets section title.
 */
export const resolveCommonSupplyTitleKey = (
  kind: ProtocolPositionKind
): string => {
  switch (kind) {
    case 'staking':
      return 'page.terminal.assets.protocolYourStake';
    case 'liquidity':
    case 'farming':
      return 'page.terminal.assets.protocolYourLiquidity';
    case 'locked':
      return 'page.terminal.assets.protocolYourLock';
    case 'vesting':
      return 'page.terminal.assets.protocolYourVesting';
    case 'yield':
      return 'page.terminal.assets.protocolYourHolding';
    case 'deposit':
      return 'page.terminal.assets.protocolYourDeposit';
    default:
      return 'page.terminal.assets.protocolYourSupplies';
  }
};

const normalizeHost = (rawUrl?: string): string => {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname
      .toLowerCase()
      .replace(/^(www|app|trade|stake)\./, '');
  } catch {
    return '';
  }
};

const DAPP_HOST_ALIASES: Record<string, string[]> = {
  aave: ['aave.com'],
  curve: ['curve.finance', 'curve.fi'],
  debridge: ['debridge.com', 'debridge.finance'],
  enzyme: ['enzyme.finance'],
  'defi-saver': ['defisaver.com'],
  superfluid: ['superfluid.org', 'superfluid.finance'],
  spectra: ['spectra.finance'],
  revoke: ['revoke.cash'],
  delegate: ['delegate.xyz', 'delegate.cash'],
  superrare: ['superrare.com'],
  eas: ['easscan.org'],
};

const DAPP_SLUG_PATTERNS: Array<{ dappId: string; pattern: RegExp }> = [
  { dappId: 'aave', pattern: /^aave(?:v?\d+)?$/ },
  { dappId: 'curve', pattern: /^curve(?:v?\d+)?$/ },
  { dappId: 'debridge', pattern: /^debridge$/ },
  { dappId: 'enzyme', pattern: /^enzyme(?:v?\d+)?$/ },
  { dappId: 'defi-saver', pattern: /^defi[_-]?saver$/ },
  { dappId: 'superfluid', pattern: /^superfluid$/ },
  { dappId: 'spectra', pattern: /^spectra(?:v?\d+)?$/ },
  { dappId: 'superrare', pattern: /^superrare$/ },
];

const stripChainPrefix = (projectId: string): string => {
  const lower = projectId.trim().toLowerCase();
  const idx = lower.indexOf('_');
  if (idx > 0 && idx < lower.length - 1) {
    return lower.slice(idx + 1);
  }
  return lower;
};

/**
 * Matches a protocol against Terminal's real iframe-compatible Guard Mode catalog (`DAPPS`).
 * Protocols excluded from Guard Mode due to CSP (e.g. Lido) return `null`.
 */
export const matchGuardModeDapp = (
  project: Pick<DisplayedProject, 'id' | 'site_url'>
): Dapp | null => {
  const projectHost = normalizeHost(project.site_url);
  if (projectHost) {
    for (const dapp of DAPPS) {
      const aliases = DAPP_HOST_ALIASES[dapp.id] || [];
      const dappHosts = [
        normalizeHost(dapp.home),
        normalizeHost(dapp.embed),
        ...aliases,
      ].filter(Boolean);
      if (
        dappHosts.some(
          (host) => projectHost === host || projectHost.endsWith(`.${host}`)
        )
      ) {
        return dapp;
      }
    }
  }

  const normalizedId = project.id?.trim().toLowerCase() || '';
  const slug = stripChainPrefix(normalizedId);
  for (const { dappId, pattern } of DAPP_SLUG_PATTERNS) {
    if (pattern.test(normalizedId) || pattern.test(slug)) {
      return DAPPS.find((d) => d.id === dappId) ?? null;
    }
  }
  return null;
};

/**
 * Returns a validated `https:` URL suitable for opening in a new tab, or `null`.
 */
export const getSafeProtocolSiteUrl = (siteUrl?: string): string | null => {
  if (!siteUrl) return null;
  try {
    const parsed = new URL(siteUrl.trim());
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
};

export const formatProtocolDate = (timestampSec?: number): string => {
  if (!timestampSec || !Number.isFinite(timestampSec) || timestampSec <= 0) {
    return '';
  }
  const d = new Date(timestampSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const readPortfolioTokenSymbol = (
  token?: Partial<PortfolioItemToken> | null
): string => {
  if (!token) return '';
  return getTokenSymbol(token as PortfolioItemToken) || token.id || '';
};
