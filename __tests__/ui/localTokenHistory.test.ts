import { act, renderHook, waitFor } from '@testing-library/react';
import Dexie from 'dexie';
import { useLocalTokenHistory } from '@/db/hooks/history';
import { historyDbService } from '@/db/services/historyDbService';

const mockWallet = {
  openapi: { listTxHistory: jest.fn() },
  getAllVisibleAccountsArray: jest
    .fn()
    .mockResolvedValue([{ address: '0xAA' }]),
  getGasDepositTxKeys: jest.fn().mockResolvedValue(['1:0x0']),
};
const mockWhitelist = ['0xBB'];

jest.mock('@/constant/ui', () => ({ UI_TYPE: { isPop: true } }));
jest.mock('@/ui/utils', () => ({ useWallet: () => mockWallet }));
jest.mock('@/ui/state/whitelist', () => ({
  useWhitelistStore: () => mockWhitelist,
}));
jest.mock('@/utils/account', () => ({
  filterMyAccounts: () => ({ isMyImported: true }),
}));
jest.mock('@/utils/chain', () => ({ findChain: () => ({ id: 1 }) }));
jest.mock('@/db/services/historyDbService', () => ({
  historyDbService: { queryRecent: jest.fn(), sync: jest.fn() },
}));

const query = historyDbService.queryRecent as jest.Mock;
const indexedDB = Dexie.dependencies.indexedDB;
const initialProps = { address: '0xAA', chain: 'eth', id: 'eth' };
const useHistory = ({ address, chain, id }: typeof initialProps) =>
  useLocalTokenHistory(address, { chain, id });

beforeAll(() => {
  // Enable Dexie's real liveQuery subscription in jsdom. Only the read is mocked.
  Dexie.dependencies.indexedDB = {} as IDBFactory;
});

afterAll(() => {
  Dexie.dependencies.indexedDB = indexedDB;
});

beforeEach(() => {
  jest.clearAllMocks();
  query.mockReset();
});

afterEach(() => {
  expect(historyDbService.sync).not.toHaveBeenCalled();
  expect(mockWallet.openapi.listTxHistory).not.toHaveBeenCalled();
});

it('pages filtered local rows and marks gas deposits', async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: '0x' + i,
    chain: 'eth',
  }));
  query.mockImplementation(async ({ limit }) => rows.slice(0, limit));
  const { result } = renderHook(useHistory, { initialProps });
  await waitFor(() => expect(result.current.data[0]?.isGasDeposit).toBe(true));
  expect(result.current.data).toHaveLength(10);
  expect(query).toHaveBeenLastCalledWith({
    address: '0xAA',
    serverChainId: 'eth',
    tokenId: 'eth',
    isFilterScam: true,
    trustedSigners: new Set(['0xaa', '0xbb']),
    limit: 10,
  });
  expect(result.current.noMore).toBe(false);
  act(() => result.current.loadMore());
  await waitFor(() => expect(result.current.data).toHaveLength(12));
  expect(result.current.noMore).toBe(true);
});

it('does not read unscoped history when the address or token is missing', async () => {
  const { result, rerender } = renderHook(useHistory, {
    initialProps: { ...initialProps, address: '' },
  });
  await waitFor(() => expect(result.current.loading).toBe(false));
  rerender({ ...initialProps, id: '' });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(query).not.toHaveBeenCalled();
  expect(result.current.data).toEqual([]);
});

it.each([{ address: '0xCC' }, { chain: 'bsc' }, { id: '0x123' }])(
  'clears previous rows immediately when switching %j, even on a cache miss',
  async (change) => {
    query.mockResolvedValue([{ id: '0x0', chain: 'eth' }]);
    const { result, rerender } = renderHook(useHistory, { initialProps });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    query.mockResolvedValue([]);
    rerender({ ...initialProps, ...change });
    expect(result.current.data).toEqual([]);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([]);
  }
);
