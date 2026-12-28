/**
 * The scenario that started a swap or bridge. It is sent as `tag` with
 * `POST /v1/wallet/swap_trade` and `POST /v1/bridge/history` after the tx is
 * broadcast, so trades can be counted per scenario.
 *
 * Keep the values in sync with Rabby Mobile
 * (`apps/mobile/src/constant/swapBridgeTag.ts`).
 */
export const SWAP_BRIDGE_TAG = {
  /** The Swap page. */
  Swap: 'swap',
  /** The Bridge page. */
  Bridge: 'bridge',
  /** Buying or selling a meme coin (Rabby Mobile only for now). */
  MemeCoin: 'meme_coin',
  /** Batch-swapping small balances (Desktop small swap). */
  ConvertDust: 'convert_dust',
} as const;

export type SwapBridgeTag =
  (typeof SWAP_BRIDGE_TAG)[keyof typeof SWAP_BRIDGE_TAG];
