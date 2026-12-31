const mockTokenDelete = jest.fn();
const mockTokenEquals = jest.fn(() => ({ delete: mockTokenDelete }));
const mockTokenWhere = jest.fn(() => ({ equals: mockTokenEquals }));
const mockTokenBulkPut = jest.fn();

const mockDefiDelete = jest.fn();
const mockDefiFilter = jest.fn((predicate: (row: any) => boolean) => {
  mockDefiFilter.mockPredicate = predicate;
  return { delete: mockDefiDelete };
}) as jest.Mock & { mockPredicate?: (row: any) => boolean };
const mockDefiEquals = jest.fn(() => ({ filter: mockDefiFilter }));
const mockDefiWhere = jest.fn(() => ({ equals: mockDefiEquals }));
const mockDefiPut = jest.fn();

const mockTransaction = jest.fn(
  async (_mode: string, _table: unknown, cb: () => Promise<void>) => cb()
);

jest.mock('@/db', () => ({
  db: {
    transaction: mockTransaction,
    token: {
      where: mockTokenWhere,
      bulkPut: mockTokenBulkPut,
    },
    defi: {
      where: mockDefiWhere,
      put: mockDefiPut,
    },
  },
}));

import type {
  ComplexProtocol,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import { defiDbService } from '@/db/services/defiDbService';
import { tokenDbService } from '@/db/services/tokenDbService';

const ADDR = '0xAbCd000000000000000000000000000000000001';

const makeToken = (chain: string, id: string): TokenItem =>
  ({
    id,
    chain,
    name: id,
    symbol: id.toUpperCase(),
    decimals: 18,
    logo_url: '',
    is_verified: true,
    is_core: true,
    is_wallet: true,
    time_at: 0,
    amount: 1,
    price: 100,
  } as TokenItem);

const makeProtocol = (
  id: string,
  chain: string,
  itemCount = 1
): ComplexProtocol =>
  (({
    id,
    chain,
    name: id,
    site_url: '',
    logo_url: '',
    has_supported_portfolio: true,
    tvl: 0,
    portfolio_item_list: Array.from({ length: itemCount }, (_, i) => ({
      stats: { asset_usd_value: 100, debt_usd_value: 0, net_usd_value: 100 },
      name: `Pool ${i}`,
      detail_types: ['common'],
      detail: {},
      pool: { id: `pool-${i}`, chain, project_id: id },
    })),
  } as unknown) as ComplexProtocol);

beforeEach(() => {
  jest.clearAllMocks();
  mockDefiFilter.mockPredicate = undefined;
});

describe('tokenDbService.replaceChainTokens', () => {
  test('guards against empty address or empty chain', async () => {
    await tokenDbService.replaceChainTokens(ADDR, '', [
      makeToken('base', 'eth'),
    ]);
    await tokenDbService.replaceChainTokens('', 'base', [
      makeToken('base', 'eth'),
    ]);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  test('deletes only the target chain via [owner_addr+chain] and filters mismatched chain rows', async () => {
    await tokenDbService.replaceChainTokens(ADDR, 'base', [
      makeToken('base', 'eth'),
      makeToken('eth', 'usdc'),
    ]);

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockTokenWhere).toHaveBeenCalledWith('[owner_addr+chain]');
    expect(mockTokenEquals).toHaveBeenCalledWith([ADDR.toLowerCase(), 'base']);
    expect(mockTokenDelete).toHaveBeenCalledTimes(1);
    expect(mockTokenBulkPut).toHaveBeenCalledWith([
      expect.objectContaining({
        owner_addr: ADDR.toLowerCase(),
        chain: 'base',
        id: 'eth',
        _id: `${ADDR.toLowerCase()}-base-eth`,
      }),
    ]);
  });

  test('deletes target chain and skips bulkPut when updated chain token list is empty', async () => {
    await tokenDbService.replaceChainTokens(ADDR, 'base', []);
    expect(mockTokenDelete).toHaveBeenCalledTimes(1);
    expect(mockTokenBulkPut).not.toHaveBeenCalled();
  });
});

describe('defiDbService.upsertProtocol & removeProtocol', () => {
  test('upsertProtocol validates non-empty portfolio_item_list and replaces matching id case-insensitively', async () => {
    await defiDbService.upsertProtocol(ADDR, makeProtocol('Aave3', 'eth', 1));

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockDefiWhere).toHaveBeenCalledWith('owner_addr');
    expect(mockDefiEquals).toHaveBeenCalledWith(ADDR.toLowerCase());
    expect(mockDefiFilter.mockPredicate?.({ id: 'aave3' })).toBe(true);
    expect(mockDefiFilter.mockPredicate?.({ id: 'uniswap3' })).toBe(false);
    expect(mockDefiDelete).toHaveBeenCalledTimes(1);
    expect(mockDefiPut).toHaveBeenCalledWith(
      expect.objectContaining({
        owner_addr: ADDR.toLowerCase(),
        id: 'Aave3',
        chain: 'eth',
      })
    );
  });

  test('upsertProtocol does NOT delete existing row if given empty or invalid protocol', async () => {
    await defiDbService.upsertProtocol(ADDR, makeProtocol('aave3', 'eth', 0));
    await defiDbService.upsertProtocol(ADDR, {} as ComplexProtocol);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockDefiDelete).not.toHaveBeenCalled();
  });

  test('removeProtocol deletes only the specified protocol id', async () => {
    await defiDbService.removeProtocol(ADDR, 'Aave3');
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockDefiFilter.mockPredicate?.({ id: 'aave3' })).toBe(true);
    expect(mockDefiFilter.mockPredicate?.({ id: 'lido' })).toBe(false);
    expect(mockDefiDelete).toHaveBeenCalledTimes(1);
    expect(mockDefiPut).not.toHaveBeenCalled();
  });
});
