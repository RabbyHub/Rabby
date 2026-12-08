import { isSwapQuoteExpired, SWAP_QUOTE_MAX_AGE_MS } from '@/ui/utils/quote';

describe('isSwapQuoteExpired', () => {
  const now = 1_700_000_000_000;

  it('keeps a quote that is at most 15s old', () => {
    expect(SWAP_QUOTE_MAX_AGE_MS).toBe(15 * 1000);
    expect(isSwapQuoteExpired(now, now)).toBe(false);
    expect(isSwapQuoteExpired(now - SWAP_QUOTE_MAX_AGE_MS, now)).toBe(false);
  });

  it('expires a quote older than 15s', () => {
    expect(isSwapQuoteExpired(now - SWAP_QUOTE_MAX_AGE_MS - 1, now)).toBe(true);
    expect(isSwapQuoteExpired(now - 60 * 1000, now)).toBe(true);
  });

  it('treats a quote without a fetch time as expired', () => {
    expect(isSwapQuoteExpired(undefined, now)).toBe(true);
    expect(isSwapQuoteExpired(0, now)).toBe(true);
  });

  it('defaults to the current time', () => {
    jest.useFakeTimers().setSystemTime(now);
    try {
      expect(isSwapQuoteExpired(now - 1000)).toBe(false);
      jest.advanceTimersByTime(SWAP_QUOTE_MAX_AGE_MS);
      expect(isSwapQuoteExpired(now - 1000)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
