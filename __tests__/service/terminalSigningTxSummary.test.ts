import { parseTxDescription } from '@/ui/terminal/pages/Security/Signatures/TxSummary';

describe('parseTxDescription', () => {
  it('parses real Aave V3 withdraw eth_sendTransaction summary', () => {
    const description =
      '0x0 wei to 0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2 · data ' +
      '0x69328dec' +
      '0000000000000000000000007f39c581f595b53c5cb19bd0b3f8da6c935e2ca0' +
      'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff' +
      '000000000000000000000000341a1fbd51825e5a107db54ccb3166deba145479';

    const parsed = parseTxDescription(description);
    expect(parsed).not.toBeNull();
    expect(parsed?.to).toBe('0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2');
    expect(parsed?.formattedEth).toBe('0 ETH');
    expect(parsed?.selector).toBe('0x69328dec');
    expect(parsed?.dataBytes).toBe(100);
    expect(parsed?.words).toEqual([
      {
        index: 0,
        rawWord:
          '0x0000000000000000000000007f39c581f595b53c5cb19bd0b3f8da6c935e2ca0',
        displayValue: '0x7f39c581f595b53c5cb19bd0b3f8da6c935e2ca0',
        isHex: true,
        isUnlimited: false,
      },
      {
        index: 1,
        rawWord:
          '0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
        displayValue:
          '115792089237316195423570985008687907853269984665640564039457584007913129639935',
        isHex: false,
        isUnlimited: true,
      },
      {
        index: 2,
        rawWord:
          '0x000000000000000000000000341a1fbd51825e5a107db54ccb3166deba145479',
        displayValue: '0x341a1fbd51825e5a107db54ccb3166deba145479',
        isHex: true,
        isUnlimited: false,
      },
    ]);
  });

  it('formats ETH value, nonce and maxFeePerGas without calldata', () => {
    const description =
      '0xde0b6b3a7640000 wei to 0x1111111111111111111111111111111111111111 · nonce 7 · max fee per gas 0x6fc23ac00 wei';

    const parsed = parseTxDescription(description);
    expect(parsed).toEqual({
      to: '0x1111111111111111111111111111111111111111',
      rawValueWei: '0xde0b6b3a7640000',
      formattedEth: '1 ETH',
      nonce: '7',
      rawMaxFeeWei: '0x6fc23ac00',
      formattedMaxFeeGwei: '30 Gwei',
    });
  });

  it('returns null on unrecognized description', () => {
    expect(parseTxDescription('Some other summary')).toBeNull();
  });
});
