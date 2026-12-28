import { normalizeChainList } from '@/utils/account';

jest.mock('@/utils/chain', () => ({
  ...jest.requireActual('@/utils/chain'),
  findChain: ({ id }: { id: number }) =>
    id === 1 ? { logo: 'eth.svg', whiteLogo: 'eth-white.svg' } : null,
}));

describe('normalizeChainList', () => {
  // RABBY-413/414: cached balances could reach here without a chain list.
  it.each([undefined, null])('returns no chains for %s', (input) => {
    expect(normalizeChainList(input)).toEqual([]);
  });

  it('drops unborn chains and adds chain logos', () => {
    const born = {
      community_id: 1,
      born_at: 1,
      logo_url: 'remote.svg',
      usd_value: 5,
    };
    const unborn = { community_id: 2, born_at: null, usd_value: 0 };
    expect(normalizeChainList([born, unborn] as any)).toEqual([
      { ...born, logo: 'eth.svg', whiteLogo: 'eth-white.svg' },
    ]);
  });
});
