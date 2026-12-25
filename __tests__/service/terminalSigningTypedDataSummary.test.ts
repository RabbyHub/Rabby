import { parseTypedDataDescription } from '@/ui/terminal/pages/Security/Signatures/TypedDataSummary';

describe('parseTypedDataDescription', () => {
  it('parses real Aave V3 USDC Permit typed data description', () => {
    const description =
      'Domain USD Coin · contract 0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48 · ' +
      '{"owner":"0x341a1fbd51825e5a107db54ccb3166deba145479","spender":"0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2","value":"10000000","nonce":12,"deadline":"1797839575"}';

    const parsed = parseTypedDataDescription(description);
    expect(parsed).not.toBeNull();
    expect(parsed?.domainName).toBe('USD Coin');
    expect(parsed?.verifyingContract).toBe(
      '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
    );
    expect(parsed?.fields).toEqual([
      {
        key: 'owner',
        rawValue: '0x341a1fbd51825e5a107db54ccb3166deba145479',
        isHex: true,
        isUnlimited: false,
        formattedUtc: undefined,
      },
      {
        key: 'spender',
        rawValue: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
        isHex: true,
        isUnlimited: false,
        formattedUtc: undefined,
      },
      {
        key: 'value',
        rawValue: '10000000',
        isHex: false,
        isUnlimited: false,
        formattedUtc: undefined,
      },
      {
        key: 'nonce',
        rawValue: '12',
        isHex: false,
        isUnlimited: false,
        formattedUtc: undefined,
      },
      {
        key: 'deadline',
        rawValue: '1797839575',
        isHex: false,
        isUnlimited: false,
        formattedUtc: '2026-12-21 07:52:55 UTC',
      },
    ]);
    expect(parsed?.prettyJson).toContain('"value": "10000000"');
  });

  it('flattens nested Permit2 details and flags unlimited values', () => {
    const description =
      'Domain Permit2 · contract 0x000000000022d473030f116ddee9f6b43ac78ba3 · ' +
      JSON.stringify({
        details: {
          token: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          amount: '1461501637330902918203684832716283019655932542975',
          expiration: '1797839575',
          nonce: '0',
        },
        spender: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
        sigDeadline: '1797839575',
      });

    const parsed = parseTypedDataDescription(description);
    expect(parsed?.fields?.find((f) => f.key === 'details.amount')).toEqual({
      key: 'details.amount',
      rawValue: '1461501637330902918203684832716283019655932542975',
      isHex: false,
      isUnlimited: true,
      formattedUtc: undefined,
    });
    expect(
      parsed?.fields?.find((f) => f.key === 'details.expiration')?.formattedUtc
    ).toBe('2026-12-21 07:52:55 UTC');
    expect(
      parsed?.fields?.find((f) => f.key === 'sigDeadline')?.formattedUtc
    ).toBe('2026-12-21 07:52:55 UTC');
  });

  it('falls back gracefully for plain-text fixture summaries and unspecified contracts', () => {
    const description =
      'Domain Rabby Test · contract unspecified · Approve order #42';

    const parsed = parseTypedDataDescription(description);
    expect(parsed).toEqual({
      domainName: 'Rabby Test',
      verifyingContract: null,
      rawMessage: 'Approve order #42',
      fields: null,
      prettyJson: null,
    });
  });

  it('parses legacy EIP-712 V1 field arrays without fake domain rows', () => {
    const v1Json = JSON.stringify([
      { type: 'string', name: 'Message', value: 'Hi, Alice!' },
      { type: 'uint32', name: 'deadline', value: '1797839575' },
      {
        type: 'address',
        name: 'recipient',
        value: '0x341a1fbd51825e5a107db54ccb3166deba145479',
      },
    ]);
    const parsed = parseTypedDataDescription(v1Json);
    expect(parsed).toMatchObject({
      isV1: true,
      domainName: null,
      verifyingContract: null,
      fields: [
        {
          key: 'Message',
          rawValue: 'Hi, Alice!',
          isHex: false,
          isUnlimited: false,
          formattedUtc: undefined,
        },
        {
          key: 'deadline',
          rawValue: '1797839575',
          isHex: false,
          isUnlimited: false,
          formattedUtc: '2026-12-21 07:52:55 UTC',
        },
        {
          key: 'recipient',
          rawValue: '0x341a1fbd51825e5a107db54ccb3166deba145479',
          isHex: true,
          isUnlimited: false,
          formattedUtc: undefined,
        },
      ],
    });
  });

  it('returns null when description does not match the expected format', () => {
    expect(parseTypedDataDescription('Unstructured summary')).toBeNull();
  });
});
