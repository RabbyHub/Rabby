const mockSyncDbService = {
  getSyncState: jest.fn(),
  getUpdatedAt: jest.fn(),
  setUpdatedAt: jest.fn(),
  updateSyncState: jest.fn(),
};

const storedRows = new Map<string, any>();

const createCollection = (items: any[]) => ({
  reverse: () => createCollection([...items].reverse()),
  and: (fn: (item: any) => boolean) => createCollection(items.filter(fn)),
  limit: (n: number) => createCollection(items.slice(0, n)),
  toArray: async () => items,
  last: async () => items[items.length - 1],
  delete: async () => 0,
  count: async () => items.length,
});

const mockHistoryTable = {
  where: jest.fn(() => ({
    between: ([owner, from]: [string, any], [, to]: [string, any]) => {
      const matched = Array.from(storedRows.values())
        .filter((r) => r.owner_addr === owner)
        .filter((r) => {
          const okFrom = typeof from === 'number' ? r.time_at >= from : true;
          const okTo = typeof to === 'number' ? r.time_at <= to : true;
          return okFrom && okTo;
        })
        .sort((a, b) => a.time_at - b.time_at);
      return createCollection(matched);
    },
    equals: () => createCollection([]),
  })),
  bulkGet: jest.fn(async (ids: string[]) =>
    ids.map((id) => storedRows.get(id))
  ),
  bulkPut: jest.fn(async (rows: any[]) => {
    for (const row of rows) {
      storedRows.set(row._id, row);
    }
  }),
};

jest.mock('@/db', () => ({
  db: {
    history: mockHistoryTable,
  },
}));

jest.mock('@/db/services/syncDbService', () => ({
  syncDbService: mockSyncDbService,
}));

const broadcastedMessages: any[] = [];
class MockBroadcastChannel {
  postMessage(msg: any) {
    broadcastedMessages.push(msg);
  }
  addEventListener() {}
  removeEventListener() {}
  close() {}
}
(globalThis as any).BroadcastChannel = MockBroadcastChannel;

import { historyDbService } from '@/db/services/historyDbService';
import type { HistoryOpenapi } from '@/db/services/historyDbService';

const ADDRESS = '0x00000000000000000000000000000000000000aa';
const NOW_SEC = Math.floor(Date.now() / 1000);

const makeApiRes = (
  items: Array<{ id: string; chain: string; time_at: number }>
): any => ({
  history_list: items.map((item) => ({
    id: item.id,
    chain: item.chain,
    time_at: item.time_at,
    cate_id: 'receive',
    project_id: null,
    is_scam: false,
    other_addr: '0x00000000000000000000000000000000000000bb',
    sends: [],
    receives: [{ amount: 5, token_id: 'usdc', price: 1 }],
    token_approve: null,
    tx: {
      from_addr: '0x00000000000000000000000000000000000000bb',
      to_addr: ADDRESS,
      status: 1,
      name: 'transfer',
    },
    cex_id: '',
  })),
  token_dict: {
    'base_token:usdc': {
      id: 'usdc',
      chain: 'base',
      symbol: 'USDC',
      is_core: true,
      is_verified: true,
      price: 1,
    },
    'eth_token:usdc': {
      id: 'usdc',
      chain: 'eth',
      symbol: 'USDC',
      is_core: true,
      is_verified: true,
      price: 1,
    },
  },
  project_dict: {},
  cate_dict: { receive: { id: 'receive', name: 'Receive' } },
});

const createOpenapi = (): jest.Mocked<HistoryOpenapi> =>
  (({
    hasNewTxFrom: jest.fn().mockResolvedValue({ has_new_tx: true }),
    listTxHistory: jest.fn().mockResolvedValue(makeApiRes([])),
    getAllTxHistory: jest.fn().mockResolvedValue({
      history_list: [],
      token_uuid_dict: {},
      project_dict: {},
      cate_dict: {},
    }),
    getTxCount: jest.fn().mockResolvedValue({ tx_count: 0, has_more: false }),
  } as unknown) as jest.Mocked<HistoryOpenapi>);

beforeEach(() => {
  jest.clearAllMocks();
  storedRows.clear();
  broadcastedMessages.length = 0;
  mockSyncDbService.getUpdatedAt.mockResolvedValue(Date.now());
  mockSyncDbService.setUpdatedAt.mockResolvedValue(undefined);
  mockSyncDbService.updateSyncState.mockResolvedValue(undefined);
});

describe('historyDbService.syncWithDelta exact _id diff invariants', () => {
  test('0-tx address receiving its FIRST tx after bootstrap is NOT misclassified as isInitialSync', async () => {
    const openapi = createOpenapi();
    // Already synced once before (updatedAt > 0), even though db.history has 0 rows.
    mockSyncDbService.getSyncState.mockResolvedValue({
      address: ADDRESS,
      type: 'history',
      updatedAt: Date.now() - 10_000,
      isSyncing: false,
    });
    openapi.listTxHistory.mockResolvedValueOnce(
      makeApiRes([{ id: '0xfirst', chain: 'base', time_at: NOW_SEC - 5 }])
    );

    const delta = await historyDbService.syncWithDelta({
      openapi,
      address: ADDRESS,
    });
    expect(delta.isInitialSync).toBe(false);
    expect(delta.newRows.map((r) => r.id)).toEqual(['0xfirst']);
    expect(broadcastedMessages).toHaveLength(1);
    expect(broadcastedMessages[0].ids).toEqual([`${ADDRESS}-base-0xfirst`]);
  });

  test('interrupted first sync (isSyncing=true, pendingLatestTime=0) stays isInitialSync and emits 0 incremental rows', async () => {
    const openapi = createOpenapi();
    storedRows.set(`${ADDRESS}-base-0xold1`, {
      _id: `${ADDRESS}-base-0xold1`,
      owner_addr: ADDRESS,
      id: '0xold1',
      chain: 'base',
      time_at: NOW_SEC - 100,
    });
    mockSyncDbService.getSyncState.mockResolvedValue({
      address: ADDRESS,
      type: 'history',
      updatedAt: 0,
      isSyncing: true,
      pendingApi: 'all',
      pendingStartTime: NOW_SEC - 200,
      pendingLatestTime: 0,
    });
    openapi.getAllTxHistory.mockResolvedValueOnce({
      history_list: makeApiRes([
        { id: '0xold2', chain: 'base', time_at: NOW_SEC - 300 },
      ]).history_list,
      token_uuid_dict: makeApiRes([]).token_dict,
      project_dict: {},
      cate_dict: {},
    });

    const delta = await historyDbService.syncWithDelta({
      openapi,
      address: ADDRESS,
    });
    expect(delta.isInitialSync).toBe(true);
    expect(delta.newRows).toEqual([]);
    expect(broadcastedMessages).toHaveLength(0);
  });

  test('20-item page with 19 existing rows + cross-chain out-of-order late tx (t=98 after t=100) returns ONLY truly new _ids', async () => {
    const openapi = createOpenapi();
    mockSyncDbService.getSyncState.mockResolvedValue({
      address: ADDRESS,
      type: 'history',
      updatedAt: Date.now() - 5_000,
      isSyncing: false,
    });

    // Seed 19 existing rows including newest at t = NOW_SEC - 10.
    const existingItems = Array.from({ length: 19 }, (_, idx) => ({
      id: `0xexisting_${idx}`,
      chain: 'base',
      time_at: NOW_SEC - 10 - idx * 10,
    }));
    for (const item of existingItems) {
      storedRows.set(`${ADDRESS}-${item.chain}-${item.id}`, {
        _id: `${ADDRESS}-${item.chain}-${item.id}`,
        owner_addr: ADDRESS,
        ...item,
      });
    }

    // Incoming page includes all 19 existing rows + 1 late-indexed ETH tx whose time_at is OLDER than newest (NOW_SEC - 15).
    const lateOutOfOrderTx = {
      id: '0xlate_eth',
      chain: 'eth',
      time_at: NOW_SEC - 15,
    };
    openapi.listTxHistory.mockResolvedValueOnce(
      makeApiRes([
        existingItems[0],
        lateOutOfOrderTx,
        ...existingItems.slice(1),
      ])
    );

    const delta = await historyDbService.syncWithDelta({
      openapi,
      address: ADDRESS,
    });
    expect(delta.isInitialSync).toBe(false);
    expect(delta.newRows.map((r) => r.id)).toEqual(['0xlate_eth']);
  });

  test('flushes and broadcasts Page 1 committed rows in finally even when getTxCount throws later', async () => {
    const openapi = createOpenapi();
    mockSyncDbService.getSyncState.mockResolvedValue({
      address: ADDRESS,
      type: 'history',
      updatedAt: Date.now() - 5_000,
      isSyncing: false,
    });
    // Force reconcileRecentTxCount to run and fail after Page 1 commits.
    mockSyncDbService.getUpdatedAt
      .mockResolvedValueOnce(Date.now() - 5_000) // history updatedAt
      .mockResolvedValueOnce(0); // historyTxCount lastCheckedAt -> triggers getTxCount
    openapi.listTxHistory.mockResolvedValueOnce(
      makeApiRes([
        { id: '0xcommitted_p1', chain: 'base', time_at: NOW_SEC - 2 },
      ])
    );
    openapi.getTxCount.mockRejectedValueOnce(new Error('500 tx_count down'));

    await expect(
      historyDbService.syncWithDelta({ openapi, address: ADDRESS })
    ).rejects.toThrow('500 tx_count down');

    expect(broadcastedMessages).toHaveLength(1);
    expect(broadcastedMessages[0].ids).toEqual([
      `${ADDRESS}-base-0xcommitted_p1`,
    ]);
  });

  test('initial sync skips bulkGet completely to avoid redundant IndexedDB reads', async () => {
    const openapi = createOpenapi();
    mockSyncDbService.getSyncState.mockResolvedValue(undefined);
    mockSyncDbService.getUpdatedAt.mockResolvedValue(0);
    openapi.getAllTxHistory.mockResolvedValueOnce({
      history_list: makeApiRes([
        { id: '0xseed1', chain: 'base', time_at: NOW_SEC - 10 },
        { id: '0xseed2', chain: 'eth', time_at: NOW_SEC - 20 },
      ]).history_list,
      token_uuid_dict: makeApiRes([]).token_dict,
      project_dict: {},
      cate_dict: {},
    });

    const delta = await historyDbService.syncWithDelta({
      openapi,
      address: ADDRESS,
    });

    expect(delta.isInitialSync).toBe(true);
    expect(delta.requiresFullRefresh).toBe(false);
    expect(delta.newRows).toEqual([]);
    expect(mockHistoryTable.bulkGet).not.toHaveBeenCalled();
    expect(broadcastedMessages).toHaveLength(0);
  });

  test('incremental sync exceeding MAX_INCREMENTAL_HISTORY_DELTA short-circuits bulkGet on subsequent pages and emits full refresh', async () => {
    const openapi = createOpenapi();
    mockSyncDbService.getSyncState.mockResolvedValue({
      address: ADDRESS,
      type: 'history',
      updatedAt: Date.now() - 5_000,
      isSyncing: false,
    });
    // Existing watermark older than all 3 pages of 20 items (60 new txs total).
    storedRows.set(`${ADDRESS}-base-0xwatermark`, {
      _id: `${ADDRESS}-base-0xwatermark`,
      owner_addr: ADDRESS,
      id: '0xwatermark',
      chain: 'base',
      time_at: NOW_SEC - 1000,
    });

    const makePage = (offset: number, count: number) =>
      makeApiRes(
        Array.from({ length: count }, (_, idx) => ({
          id: `0xtx_${offset + idx}`,
          chain: 'base',
          time_at: NOW_SEC - 10 - (offset + idx),
        }))
      );

    openapi.listTxHistory
      .mockResolvedValueOnce(makePage(0, 20))
      .mockResolvedValueOnce(makePage(20, 20))
      .mockResolvedValueOnce(makePage(40, 10));

    const delta = await historyDbService.syncWithDelta({
      openapi,
      address: ADDRESS,
    });

    expect(delta.isInitialSync).toBe(false);
    expect(delta.requiresFullRefresh).toBe(true);
    expect(delta.newRows).toEqual([]);
    // Page 1 (20) + Page 2 (overflows >30) called bulkGet; Page 3 skipped bulkGet.
    expect(mockHistoryTable.bulkGet).toHaveBeenCalledTimes(2);
    expect(broadcastedMessages).toHaveLength(1);
    expect(broadcastedMessages[0].mode).toBe('full');
    expect(broadcastedMessages[0].ids).toEqual([]);
  });
});
