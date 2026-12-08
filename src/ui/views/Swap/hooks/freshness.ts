import { DEX_ENUM } from '@rabby-wallet/rabby-swap';

export const SWAP_QUOTE_MAX_AGE_MS = 15 * 1000;
export const STABLECOIN_LOW_SLIPPAGE_THRESHOLD = 0.1;
export const VOLATILE_LOW_SLIPPAGE_THRESHOLD = 0.5;

export const isSwapQuoteExpired = ({
  fetchedAt,
  dexId,
  isWrapToken = false,
  now = Date.now(),
  maxAgeMs = SWAP_QUOTE_MAX_AGE_MS,
}: {
  fetchedAt?: number | null;
  dexId?: string | null;
  isWrapToken?: boolean;
  now?: number;
  maxAgeMs?: number;
}): boolean => {
  if (isWrapToken || dexId === DEX_ENUM.WRAPTOKEN || dexId === 'WrapToken') {
    return false;
  }
  if (typeof fetchedAt !== 'number' || !Number.isFinite(fetchedAt) || fetchedAt <= 0) {
    return true;
  }
  return now - fetchedAt > maxAgeMs;
};

export const getLowSlippageThreshold = (isStableCoin = false): number => {
  return isStableCoin
    ? STABLECOIN_LOW_SLIPPAGE_THRESHOLD
    : VOLATILE_LOW_SLIPPAGE_THRESHOLD;
};

export const isSwapSlippageTooLow = (
  slippageState?: string | null,
  isStableCoin = false
): boolean => {
  if (typeof slippageState !== 'string' || slippageState.trim() === '') {
    return false;
  }
  const parsed = Number(slippageState);
  if (!Number.isFinite(parsed)) {
    return false;
  }
  return parsed < getLowSlippageThreshold(isStableCoin);
};
