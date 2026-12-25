import {
  amountAtPercent,
  parseAmount,
  priceImpact,
  swapSources,
} from '@/ui/terminal/pages/Trade/Swap/quotes';
import { CHAINS_ENUM } from '@/types/chain';

describe('Terminal Swap input and route boundaries', () => {
  it('never rounds payment up or loses raw precision', () => {
    expect(parseAmount('.000001', 6)).toBe('0.000001');
    expect(parseAmount('1.0000001', 6)).toBeUndefined();
    for (const value of [
      '0',
      '-1',
      '1e3',
      'NaN',
      'Infinity',
      '0x10',
      '1,000',
    ]) {
      expect(parseAmount(value, 18)).toBeUndefined();
    }
    expect(amountAtPercent('1.000000000000000001', 100, 18, '0.01')).toBe(
      '0.990000000000000001'
    );
    expect(amountAtPercent('0.001', 100, 18, '0.002')).toBe('0');
  });
  it('truncates partial slider amounts to four decimals or the token precision', () => {
    expect(amountAtPercent('1.234599', 50, 6, '0')).toBe('0.6172');
    expect(amountAtPercent('1.01', 50, 2, '0')).toBe('0.5');
    expect(amountAtPercent('0.0001', 50, 18, '0')).toBe('0');
  });
  it('does not fabricate a loss when prices are unavailable', () => {
    expect(priceImpact('10', 1, '9.5', 1)?.toNumber()).toBe(-5);
    expect(priceImpact('10', 1, '9.5', 0)).toBeUndefined();
  });
  it('intersects supported, local and chain lists before applying exclusions', () => {
    const catalog = {
      a: { chains: [CHAINS_ENUM.ETH] },
      b: { chains: [CHAINS_ENUM.BSC] },
    };
    const ids = swapSources(
      ['unknown', 'a', 'b', 'a', 'constructor'],
      catalog,
      CHAINS_ENUM.ETH
    );
    expect(ids).toEqual(['a']);
    expect(swapSources([], catalog, CHAINS_ENUM.ETH)).toEqual([]);
  });
});
