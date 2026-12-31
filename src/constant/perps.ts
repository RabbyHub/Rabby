import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';

/**
 * Perps constants shared by the background service and the UI. They live here
 * rather than in `background/service/perps` so the UI can import the runtime
 * default without pulling the background service module into the UI bundle.
 */

/**
 * Name Hyperliquid shows for the agent wallet Rabby creates.
 *
 * Lives here, not in `ui/views/Perps/constants`, because `sdkManager` needs it
 * and `sdkManager` is reachable from `background/controller/wallet`. The
 * background entry is built with `asyncChunks: false`, so anything that module
 * graph touches is inlined into `background.js` — importing the view-level
 * constants module for one string would drag its fallback market JSON along.
 */
export const PERPS_AGENT_NAME = 'rabby-agent';

/**
 * Order types whose pre-submit confirmation dialog the user can opt out of.
 *
 * Two deliberate absences:
 * - Scale — its confirmation is mandatory, so there is nothing to persist.
 * - Reverse — `ClosePositionModal` in `reverse` mode already *is* the
 *   confirmation step, so it needs no second dialog and no toggle.
 */
export type PerpsOrderConfirmType =
  | 'market'
  | 'limit'
  | 'conditional'
  | 'twap'
  | 'closeMarket'
  | 'closeLimit'
  | 'tpsl';

export type PerpsOrderConfirmations = Record<PerpsOrderConfirmType, boolean>;

/**
 * Frozen: the background hands this very object to `createPersistStore` as the
 * `orderConfirmations` template, so a mutation here would rewrite the shipped
 * defaults for the rest of the session.
 */
export const DEFAULT_PERPS_ORDER_CONFIRMATIONS: Readonly<PerpsOrderConfirmations> = Object.freeze(
  {
    market: true,
    limit: true,
    conditional: true,
    twap: true,
    closeMarket: true,
    closeLimit: true,
    tpsl: true,
  }
);

/** Render order for the Order Confirmations settings panel. */
export const PERPS_ORDER_CONFIRM_SETTING_ORDER: PerpsOrderConfirmType[] = [
  'limit',
  'market',
  'conditional',
  'twap',
  'closeMarket',
  'closeLimit',
  'tpsl',
];

export const PERPS_ORDER_CONFIRM_TYPES = Object.keys(
  DEFAULT_PERPS_ORDER_CONFIRMATIONS
) as PerpsOrderConfirmType[];

export const isPerpsOrderConfirmType = (
  v: string
): v is PerpsOrderConfirmType =>
  (PERPS_ORDER_CONFIRM_TYPES as string[]).includes(v);

// must be a USDC token and more than 5 usdc
export const PERPS_SEND_ARB_USDC_ADDRESS =
  '0x2df1c51e09aecf9cacb7bc98cb1742757f163df7';

export const ARB_USDC_TOKEN_ID = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';

export const ARB_USDC_TOKEN_SERVER_CHAIN = 'arb';

export const HYPE_USDC_TOKEN_ID = '0xb88339cb7199b77e23db6e890353e22632ba630f';

export const HYPE_USDC_TOKEN_SERVER_CHAIN = 'hyper';

export const HYPE_CORE_DEPOSIT_WALLET =
  '0x6b9e773128f453f5c2c60935ee2de2cbc5390a24';

export const HYPE_CORE_DEPOSIT_PERPS_DEX = 0;
// deposit(uint256,uint32)
export const HYPE_CORE_DEPOSIT_SELECTOR = '0x2b2dfd2c';

export const HYPE_EVM_BRIDGE_ADDRESS =
  '0x2000000000000000000000000000000000000000';
export const HYPE_EVM_BRIDGE_ADDRESS_MAP = {
  USDC: HYPE_EVM_BRIDGE_ADDRESS,
  USDT: '0x200000000000000000000000000000000000010c',
  USDE: '0x20000000000000000000000000000000000000eb',
  USDH: '0x2000000000000000000000000000000000000168',
};
export const HYPE_SEND_ASSET_TOKEN = 'USDC';
export const HYPE_SEND_ASSET_TOKEN_MAP = {
  USDC: 'USDC',
  USDT: 'USDT0:0x25faedc3f054130dbb4e4203aca63567',
  USDE: 'USDE:0x2e6d84f2d7ca82e6581e03523e4389f7',
  USDH: 'USDH:0x54e00a5988577cb0b0c9ab0cb6ef7f4b',
};
// Core->EVM gas is paid in HYPE, but auto-deducted from the transferred
// stablecoin when the account holds no HYPE, so a withdrawal must reserve it.
// https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm/hypercore-less-than-greater-than-hyperevm-transfers
export const HYPE_CORE_TO_EVM_GAS = 200_000;
// Absorbs base-fee swings before the next block executes + HYPE/USD slippage.
export const HYPE_GAS_RESERVE_BUFFER = 2;
// Fallback when the live gas estimate is unavailable.
export const HYPE_GAS_FEE_IN_HYPE = 0.001;

export const PERPS_BUILD_FEE_RECEIVE_ADDRESS =
  '0x85f35d8b864139febf47c09a754e89505e33466a';

// Hyperliquid builder fees use tenths of a basis point: 40 = 4 bps = 0.04%.
export const PERPS_BUILD_FEE = 40;

export const PERPS_EXCHANGE_FEE_NUMBER = PERPS_BUILD_FEE / 100000;

const PERPS_BUILD_FEE_PRO = PERPS_BUILD_FEE;

export const PERPS_BUILDER_INFO = {
  address: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  fee: PERPS_BUILD_FEE,
};

export const PERPS_BUILDER_INFO_PRO = {
  address: PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  fee: PERPS_BUILD_FEE_PRO,
};

export const PERPS_MAX_NTL_VALUE = 1000000;

export const PERPS_REFERENCE_CODE = 'RABBYWALLET';

export const DELETE_AGENT_EMPTY_ADDRESS =
  '0x0000000000000000000000000000000000000000';

export const PERPS_MINI_USD_VALUE = 10; // $10

// Non-USDC quote assets that need stablecoin swap before trading
export const SWAP_REQUIRED_QUOTE_ASSETS: PerpsQuoteAsset[] = [
  'USDT',
  'USDH',
  'USDE',
];

// Spot market coin IDs for stablecoin-vs-USDC pairs
export const SPOT_STABLE_COIN_NAME: Record<
  Exclude<PerpsQuoteAsset, 'USDC'>,
  string
> = {
  USDE: '@150',
  USDT: '@166',
  USDH: '@230',
};

export const PERPS_MIN_SWAP_AMOUNT = 15;
export const STABLECOIN_SLIPPAGE = 0.01;

/** Past this deviation the user gets a confirm dialog — never a hard block. */
export const PERPS_LIMIT_PRICE_CONFIRM_PCT = 0.05;

export const PERPS_LIMIT_TIF_DEFAULT = 'Gtc' as const;
