/**
 * The websites the Websites page lists, by category, in order. Each one loads
 * in a frame on this page, so a site goes on this list only once it is known
 * to allow that. A site that forbids framing shows Chrome's "refused to
 * connect" page instead: X-Frame-Options, or a CSP frame-ancestors without
 * this extension. `frame-ancestors *` forbids it too, because `*` matches
 * only network schemes, not chrome-extension:. That keeps out CoW Swap
 * (swap.cow.fi) and Lido (stake.lido.fi), which the prototype lists.
 */
export type DappCategory =
  | 'swapsBridges'
  | 'stakingLending'
  | 'liquidityPools'
  | 'assetManagement'
  | 'paymentsStreaming'
  | 'yieldMarkets'
  | 'approvalsSecurity'
  | 'nftMarketplaces'
  | 'identityCredentials';

export type Dapp = {
  /** The site's path segment, `/dapps/<id>`. */
  id: string;
  name: string;
  category: DappCategory;
  /** The site's own start page, opened by "Open official website". */
  home: string;
  /** The page the frame loads. */
  embed: string;
};

export const DAPP_CATEGORIES: DappCategory[] = [
  'swapsBridges',
  'stakingLending',
  'liquidityPools',
  'assetManagement',
  'paymentsStreaming',
  'yieldMarkets',
  'approvalsSecurity',
  'nftMarketplaces',
  'identityCredentials',
];

export const DAPPS: Dapp[] = [
  {
    id: 'debridge',
    name: 'deBridge',
    category: 'swapsBridges',
    home: 'https://app.debridge.com/deswap',
    embed: 'https://app.debridge.com/deswap',
  },
  {
    id: 'aave',
    name: 'Aave',
    category: 'stakingLending',
    home: 'https://app.aave.com/',
    embed: 'https://app.aave.com/',
  },
  {
    id: 'curve',
    name: 'Curve',
    category: 'liquidityPools',
    home: 'https://www.curve.finance/dex/ethereum/pools/',
    embed: 'https://www.curve.finance/dex/ethereum/pools/',
  },
  {
    id: 'enzyme',
    name: 'Enzyme',
    category: 'assetManagement',
    home: 'https://app.enzyme.finance/',
    embed: 'https://app.enzyme.finance/',
  },
  {
    id: 'defi-saver',
    name: 'DeFi Saver',
    category: 'assetManagement',
    home: 'https://app.defisaver.com/',
    embed: 'https://app.defisaver.com/',
  },
  {
    id: 'superfluid',
    name: 'Superfluid',
    category: 'paymentsStreaming',
    home: 'https://app.superfluid.org/',
    embed: 'https://app.superfluid.org/',
  },
  {
    id: 'spectra',
    name: 'Spectra',
    category: 'yieldMarkets',
    home: 'https://app.spectra.finance/markets',
    embed: 'https://app.spectra.finance/markets',
  },
  {
    id: 'revoke',
    name: 'Revoke.cash',
    category: 'approvalsSecurity',
    home: 'https://revoke.cash/',
    embed: 'https://revoke.cash/',
  },
  {
    id: 'delegate',
    name: 'Delegate',
    category: 'approvalsSecurity',
    home: 'https://delegate.xyz/',
    embed: 'https://delegate.xyz/',
  },
  {
    id: 'superrare',
    name: 'SuperRare',
    category: 'nftMarketplaces',
    home: 'https://superrare.com/explore',
    embed: 'https://superrare.com/explore',
  },
  {
    id: 'eas',
    name: 'EAS',
    category: 'identityCredentials',
    home: 'https://easscan.org/',
    embed: 'https://easscan.org/',
  },
];

export const findDapp = (id: string | undefined) =>
  DAPPS.find((dapp) => dapp.id === id);

/** The host the frame loads, shown under the name and in the site's tab. */
export const dappHost = (dapp: Dapp) => new URL(dapp.embed).hostname;
