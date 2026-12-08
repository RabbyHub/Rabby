import {
  accessListFingerprint,
  hasAccessList,
  normalizeAccessList,
  pickAccessList,
} from '@/utils/accessList';

const USER = '0xC34CBE021f3B28cA8F949eE8c16cD5D29546f9d2';
const IMPLEMENTATION = '0x000100abaad02f1cfc8bbe32bd5a564817339e72';
const SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const SLOT_UPPER = `0x${SLOT.slice(2).toUpperCase()}`;

describe('normalizeAccessList', () => {
  test('lowercases, merges duplicate addresses and dedupes storage keys', () => {
    expect(
      normalizeAccessList([
        { address: USER, storageKeys: [SLOT] },
        { address: USER.toLowerCase(), storageKeys: [SLOT_UPPER] },
        { address: IMPLEMENTATION, storageKeys: [] },
      ])
    ).toEqual([
      { address: USER.toLowerCase(), storageKeys: [SLOT] },
      { address: IMPLEMENTATION, storageKeys: [] },
    ]);
  });

  test('drops malformed entries instead of signing them', () => {
    expect(
      normalizeAccessList([
        null,
        { address: '0x1234', storageKeys: [SLOT] },
        { address: IMPLEMENTATION, storageKeys: ['0x01', 7, SLOT] },
      ])
    ).toEqual([{ address: IMPLEMENTATION, storageKeys: [SLOT] }]);
  });

  test.each([undefined, null, {}, 'accessList', []])(
    'treats %p as no access list',
    (value) => {
      expect(normalizeAccessList(value)).toEqual([]);
      expect(hasAccessList({ accessList: value })).toBe(false);
      expect(pickAccessList({ accessList: value })).toEqual({});
    }
  );
});

describe('pickAccessList', () => {
  test('returns a spreadable field only when the tx carries a list', () => {
    const tx = { accessList: [{ address: IMPLEMENTATION, storageKeys: [] }] };

    expect(hasAccessList(tx)).toBe(true);
    expect(pickAccessList(tx)).toEqual({
      accessList: [{ address: IMPLEMENTATION, storageKeys: [] }],
    });
    expect(pickAccessList(undefined)).toEqual({});
  });
});

describe('accessListFingerprint', () => {
  test('is stable across entry order and address case', () => {
    const a = {
      accessList: [
        { address: USER, storageKeys: [SLOT] },
        { address: IMPLEMENTATION, storageKeys: [] },
      ],
    };
    const b = {
      accessList: [
        { address: IMPLEMENTATION, storageKeys: [] },
        { address: USER.toLowerCase(), storageKeys: [SLOT] },
      ],
    };

    expect(accessListFingerprint(a)).toBe(accessListFingerprint(b));
  });

  test('differs when the list changes and is empty without one', () => {
    expect(accessListFingerprint({})).toBe('');
    expect(
      accessListFingerprint({
        accessList: [{ address: USER, storageKeys: [SLOT] }],
      })
    ).not.toBe(
      accessListFingerprint({
        accessList: [{ address: USER, storageKeys: [] }],
      })
    );
  });
});
