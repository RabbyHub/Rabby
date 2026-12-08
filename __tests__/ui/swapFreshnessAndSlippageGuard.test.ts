import { DEX_ENUM } from '@rabby-wallet/rabby-swap';
import {
  SWAP_QUOTE_MAX_AGE_MS,
  getLowSlippageThreshold,
  isSwapQuoteExpired,
  isSwapSlippageTooLow,
} from '@/ui/views/Swap/hooks/freshness';

describe('Swap quote freshness gate & volatile-pair low-slippage guard', () => {
  it('enforces 15s quote expiry on DEX routes while exempting 1:1 WrapToken', () => {
    const now = 1_700_000_000_000;
    expect(SWAP_QUOTE_MAX_AGE_MS).toBe(15_000);

    expect(
      isSwapQuoteExpired({
        fetchedAt: now - 14_999,
        dexId: DEX_ENUM.ONEINCH,
        now,
      })
    ).toBe(false);

    expect(
      isSwapQuoteExpired({
        fetchedAt: now - 15_001,
        dexId: DEX_ENUM.KYBERSWAP,
        now,
      })
    ).toBe(true);

    expect(
      isSwapQuoteExpired({
        fetchedAt: undefined,
        dexId: DEX_ENUM.PARASWAPV6,
        now,
      })
    ).toBe(true);

    expect(
      isSwapQuoteExpired({
        fetchedAt: now - 300_000,
        dexId: DEX_ENUM.WRAPTOKEN,
        isWrapToken: true,
        now,
      })
    ).toBe(false);
  });

  it('flags <0.5% slippage on volatile pairs while keeping <0.1% threshold for stablecoin pairs', () => {
    expect(getLowSlippageThreshold(false)).toBe(0.5);
    expect(getLowSlippageThreshold(true)).toBe(0.1);

    // Volatile pair: 0.1% - 0.49% should trigger low-slippage risk warning
    expect(isSwapSlippageTooLow('0.1', false)).toBe(true);
    expect(isSwapSlippageTooLow('0.3', false)).toBe(true);
    expect(isSwapSlippageTooLow('0.5', false)).toBe(false);

    // Stablecoin pair: 0.1% is normal, <0.1% triggers warning
    expect(isSwapSlippageTooLow('0.1', true)).toBe(false);
    expect(isSwapSlippageTooLow('0.05', true)).toBe(true);
    expect(isSwapSlippageTooLow('', false)).toBe(false);
  });
});
