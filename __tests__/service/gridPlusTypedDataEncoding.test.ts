/** @jest-environment node */
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { compileFunction } from 'vm';
import { SignTypedDataVersion, TypedDataUtils } from '@metamask/eth-sig-util';

// The SDK does not export its pure EIP-712 parser. Load the keyring's own
// CommonJS entry point and expose just that function without creating a client.
const keyringRequire = createRequire(
  require.resolve('@rabby-wallet/eth-lattice-keyring')
);
const filename = keyringRequire.resolve('gridplus-sdk');
const sdkRequire = createRequire(filename);
const parseMessage = compileFunction(
  `${readFileSync(filename, 'utf8')}\nreturn parseEIP712Msg;`,
  ['require', 'module'],
  { filename }
)(sdkRequire, {});
const cbor = sdkRequire('cbor');
const sdkUtils = sdkRequire('@metamask/eth-sig-util').TypedDataUtils;

function parse(type: string, value: unknown, forJSParser: boolean) {
  const types = { Mail: [{ name: 'rating', type }] };
  return parseMessage({ rating: value }, 'Mail', types, forJSParser).rating;
}

describe('GridPlus EIP-712 integers', () => {
  it('encodes the same amounts for the device, SDK and wallet', () => {
    const types = {
      EIP712Domain: [{ name: 'chainId', type: 'uint256' }],
      Mail: [{ name: 'items', type: 'Item[]' }],
      Item: [{ name: 'counts', type: 'uint256[2][]' }],
    };
    const data = {
      types,
      primaryType: 'Mail' as const,
      domain: { chainId: 10 },
      message: { items: [{ counts: [['0b11110100001001000000', '010']] }] },
    };
    const encode = (forJSParser: boolean) => ({
      ...data,
      domain: parseMessage(
        { ...data.domain },
        'EIP712Domain',
        types,
        forJSParser
      ),
      message: parseMessage(
        structuredClone(data.message),
        'Mail',
        types,
        forJSParser
      ),
    });
    const device = cbor.decodeFirstSync(cbor.encode(encode(false)));
    const js = encode(true);
    expect(device.message.items[0].counts).toEqual([[1000000n, 10n]]);
    expect(js.domain.chainId).toBe('0x0a');
    const { V4 } = SignTypedDataVersion;
    expect(sdkUtils.eip712Hash(js, V4)).toEqual(
      TypedDataUtils.eip712Hash(data, V4)
    );
  });

  it.each<[string, (string | number)[]]>([
    ['uint8', [0, '010', '099', '00000010', '0b10', '0o10', '0xff']],
    ['int8', ['-128', -1, 0, '127']],
    ['uint256', [Number.MAX_SAFE_INTEGER, (2n ** 256n - 1n).toString()]],
    ['int256', [(-(2n ** 255n)).toString(), (2n ** 255n - 1n).toString()]],
  ])('preserves every %s array element in CBOR and JS', (type, values) => {
    // The SDK mutates each input, so each branch gets a fresh array.
    const js = parse(`${type}[]`, [...values], true);
    const device = parse(`${type}[]`, [...values], false);
    const decoded = cbor.decodeFirstSync(cbor.encode(device));
    expect(decoded).toEqual(values.map(BigInt));
    expect(js.map(BigInt)).toEqual(values.map(BigInt));
  });

  it.each<[string, unknown]>([
    ['uint8', '-1'],
    ['uint8', 256],
    ['uint7', 1],
    ['uint08', 1],
    ['int8', -129],
    ['int8', 128],
    ['uint256', (2n ** 256n).toString()],
    ['uint256', Number.MAX_SAFE_INTEGER + 1],
    ['uint256', '1.0'],
    ['uint256', '1.5'],
    ['uint256', '1e2'],
    ['uint256', '0xzz'],
    ['uint256', '0b12'],
    ['uint256', '   '],
    ['uint256', ''],
    ['uint256', null],
    ['uint256', true],
    ['int256', 1.5],
    ['uint8[]', [0, '256']],
    ['uint8[2]', [1]],
    ['uint8[][]', ['1']],
  ])('rejects %s %p in both branches', (type, value) => {
    for (const forJSParser of [true, false]) {
      const input = Array.isArray(value) ? [...value] : value;
      expect(() => parse(type, input, forJSParser)).toThrow();
    }
  });
});
