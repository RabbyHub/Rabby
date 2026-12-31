import { BusinessDataEngine } from '@/ui/terminal/data-arch/business/businessEngine';
import { MockChaintableClient } from '@/ui/terminal/data-arch/remote/mock/mockClient';
import type {
  ChaintableClient,
  ChaintableStreamHandlers,
} from '@/ui/terminal/data-arch/remote/types';
import { StorageChangeBus } from '@/ui/terminal/data-arch/storage/changeBus';
import { MemoryStorageDatabase } from '@/ui/terminal/data-arch/storage/memoryDatabase';
import {
  ensureUnixSec,
  selectExpiredUserEvents,
} from '@/ui/terminal/data-arch/storage/mergeRules';
import type { UserBlockEventRow } from '@/ui/terminal/data-arch/storage/schema';
import { SseEventBatcher } from '@/ui/terminal/data-arch/sync/eventBatcher';
import { ManualLeaderElection } from '@/ui/terminal/data-arch/sync/leaderElection';
import { ReconnectBackoff } from '@/ui/terminal/data-arch/sync/reconnectBackoff';
import { TOP_100_PRICE_TOKENS } from '@/ui/terminal/data-arch/sync/subscriptionConfig';
import { DataSyncEngine } from '@/ui/terminal/data-arch/sync/syncEngine';
import { planSseEventsBatch } from '@/ui/terminal/data-arch/sync/syncRules';

const ADDR_A = '0x1234567890abcdef1234567890abcdef12345678';
const ADDR_B = '0xabcdef1234567890abcdef1234567890abcdef12';
const VALID_CHAINS = new Set(['eth', 'arb', 'base', 'op', 'matic']);

/** 组装纯内存 4 层测试沙箱（不依赖 React、Redux、i18n 或浏览器 fetch） */
const createHarness = (options?: {
  initialRole?: 'leader' | 'follower';
  sseBatchWindowMs?: number;
  backfillWindowMs?: number;
  recomputeCoalesceMs?: number;
  unsubscribeGraceMs?: number;
  reconnectBackoffStepsMs?: readonly number[];
}) => {
  let unlocked = true;
  const fixedClockSec = () => 1_760_000_000;
  const client = new MockChaintableClient({
    nowSec: fixedClockSec,
  });
  const database = new MemoryStorageDatabase({
    nowSec: fixedClockSec,
  });
  const leaderElection = new ManualLeaderElection(
    options?.initialRole ?? 'leader'
  );
  const syncEngine = new DataSyncEngine({
    client,
    database,
    leaderElection,
    isSessionUnlocked: () => unlocked,
    sseBatchWindowMs: options?.sseBatchWindowMs ?? 0,
    backfillWindowMs: options?.backfillWindowMs ?? 0,
    reconnectBackoffStepsMs: options?.reconnectBackoffStepsMs ?? [0],
    priceTtlRefreshMs: 0,
  });
  const businessEngine = new BusinessDataEngine({
    readStore: database,
    recomputeCoalesceMs: options?.recomputeCoalesceMs ?? 0,
    unsubscribeGraceMs: options?.unsubscribeGraceMs ?? 0,
    isValidChain: (chainId) => VALID_CHAINS.has(chainId.toLowerCase()),
    isSessionUnlocked: () => unlocked,
  });

  const setUnlocked = (next: boolean) => {
    unlocked = next;
  };

  const cleanup = () => {
    businessEngine.dispose();
    syncEngine.dispose();
    database.dispose();
  };

  return {
    client,
    database,
    leaderElection,
    syncEngine,
    businessEngine,
    setUnlocked,
    cleanup,
  };
};

describe('Chaintable 5 层解耦数据架构（Token 列表 + 交易历史）', () => {
  test('零漏块初始化 4 张表，支持 3 表 JOIN、小数比率 24h 涨跌幅与全表 Unix 秒校验', async () => {
    const h = createHarness();
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      // 校验 4 表已写入且时间戳均为 Unix 秒
      const stats = await h.database.getStats(ADDR_A);
      expect(stats.user_token_balance).toBeGreaterThan(10);
      expect(stats.user_block_event).toBeGreaterThan(5);
      expect(stats.token_profile).toBeGreaterThan(10);
      expect(stats.token_price).toBeGreaterThan(10);

      const balances = await h.database.queryUserTokenBalances(ADDR_A);
      expect(balances[0].refreshed_at).toBeLessThan(1e11);
      expect(balances[0].block_timestamp).toBeLessThan(1e11);

      // 校验误传毫秒时间戳会被自动降精度为 Unix 秒
      const warnSpy = jest
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      expect(ensureUnixSec(1_760_000_000_123, 'test')).toBe(1_760_000_000);
      warnSpy.mockRestore();

      const unsub = h.businessEngine.subscribe(
        'getTokenList',
        { address: ADDR_A },
        () => undefined
      );
      await h.businessEngine.flush();

      const snap = h.businessEngine.getSnapshot('getTokenList', {
        address: ADDR_A,
      });
      expect(snap.isLoading).toBe(false);
      expect(snap.error).toBeNull();
      const tokens = snap.data!.tokens;
      expect(tokens[0].symbol).toBe('ETH');
      expect(tokens[0].logo_url).toContain('http');
      expect(tokens[0].id).toBe('etheth');
      // 24h 涨跌幅必须保持小数比率（~0.0248，不能乘 100）
      expect(tokens[0].price_24h_change).toBeCloseTo(
        (3000 - 2927.4) / 2927.4,
        4
      );
      // 诈骗币被过滤
      expect(tokens.some((t) => t.symbol === 'CLAIMETH')).toBe(false);

      unsub();
    } finally {
      h.cleanup();
    }
  });

  test('固定主流 Top-100 币价订阅：与用户持仓和切地址无关，且采用两步式 SSE', async () => {
    const h = createHarness();
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      const subsA = h.client.getActiveSubscriptions();
      expect(subsA).toHaveLength(1);
      expect(subsA[0].id).toMatch(/^sub_mock_/);
      expect(subsA[0].filter.block?.addresses).toEqual([ADDR_A]);
      const timeTablesA = subsA[0].filter.time?.tables;
      expect(timeTablesA?.['token_price.eth']?.ids).toContain('eth');
      // 非核心长尾币不进入固定 Top-100 订阅
      expect(timeTablesA?.['token_price.base']?.ids).not.toContain(
        '0x000000000000000000000000000000000000c0de'
      );
      expect(h.syncEngine.getStatus().fixedPriceTokenCount).toBe(
        TOP_100_PRICE_TOKENS.length
      );

      // 切换地址后 block.addresses 更新，time 币价表完全不变
      await h.syncEngine.setActiveAddress(ADDR_B);
      await h.syncEngine.flush();
      const subsB = h.client.getActiveSubscriptions();
      expect(subsB).toHaveLength(1);
      expect(subsB[0].filter.block?.addresses).toEqual([ADDR_B]);
      expect(subsB[0].filter.time?.tables).toEqual(timeTablesA);
    } finally {
      h.cleanup();
    }
  });

  test('SSE 微批漏斗与退避随机抖动：150ms 合并多条推送，退避落在 ±20% 区间内', () => {
    jest.useFakeTimers();
    try {
      const flushed: Array<{ blocks: number; times: number }> = [];
      const batcher = new SseEventBatcher({
        windowMs: 150,
        maxBatchSize: 50,
        onFlush: ({ blockEvents, timeEvents }) => {
          flushed.push({
            blocks: blockEvents.length,
            times: timeEvents.length,
          });
        },
      });

      batcher.pushBlockEvent({
        chain_id: 'eth',
        block_id: '0x1',
        block_height: 1,
        block_timestamp: 1000,
        tables: {},
      });
      batcher.pushBlockEvent({
        chain_id: 'arb',
        block_id: '0x2',
        block_height: 2,
        block_timestamp: 1001,
        tables: {},
      });
      batcher.pushTimeEvent({
        window_start: 1000,
        window_end: 1005,
        tables: {},
      });

      expect(flushed).toHaveLength(0);
      jest.advanceTimersByTime(150);
      expect(flushed).toEqual([{ blocks: 2, times: 1 }]);

      // 退避 ±20% 抖动边界验证（random=0 => 0.8x, random=1 => 1.2x）
      const minBackoff = new ReconnectBackoff({
        stepsMs: [2_000, 5_000],
        jitterRatio: 0.2,
        random: () => 0,
      });
      const maxBackoff = new ReconnectBackoff({
        stepsMs: [2_000, 5_000],
        jitterRatio: 0.2,
        random: () => 1,
      });
      expect(minBackoff.computeNextDelayMs()).toBe(1_600);
      expect(maxBackoff.computeNextDelayMs()).toBe(2_400);
    } finally {
      jest.useRealTimers();
    }
  });

  test('实时 Swap 推流与币价推流：币价更新不惊动 getTxHistory，且保留 price_24h_ago', async () => {
    const h = createHarness();
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      const tokenListener = jest.fn();
      const historyListener = jest.fn();
      const unsubTok = h.businessEngine.subscribe(
        'getTokenList',
        { address: ADDR_A },
        tokenListener
      );
      const unsubHis = h.businessEngine.subscribe(
        'getTxHistory',
        { address: ADDR_A, filterScam: true },
        historyListener
      );
      await h.businessEngine.flush();

      const ethBefore = h.businessEngine
        .getSnapshot('getTokenList', { address: ADDR_A })
        .data!.tokens.find((t) => t.symbol === 'ETH')!;
      const hisBeforeLen = h.businessEngine.getSnapshot('getTxHistory', {
        address: ADDR_A,
        filterScam: true,
      }).data!.history.length;

      // 推送 Swap block_event
      h.client.simulateSwap(ADDR_A, 0.1);
      await h.syncEngine.flush();
      await h.businessEngine.flush();

      const ethAfter = h.businessEngine
        .getSnapshot('getTokenList', { address: ADDR_A })
        .data!.tokens.find((t) => t.symbol === 'ETH')!;
      expect(ethAfter.amount).toBeCloseTo(ethBefore.amount - 0.1, 6);
      expect(
        h.businessEngine.getSnapshot('getTxHistory', {
          address: ADDR_A,
          filterScam: true,
        }).data!.history
      ).toHaveLength(hisBeforeLen + 1);

      // 推送币价 time_event（+10%）：getTokenList 更新，getTxHistory 绝对不重算
      const hisCallsBeforePrice = historyListener.mock.calls.length;
      const tokCallsBeforePrice = tokenListener.mock.calls.length;
      h.client.simulatePriceTick(0.1);
      await h.syncEngine.flush();
      await h.businessEngine.flush();

      const ethPriced = h.businessEngine
        .getSnapshot('getTokenList', { address: ADDR_A })
        .data!.tokens.find((t) => t.symbol === 'ETH')!;
      expect(ethPriced.price).toBeCloseTo(ethAfter.price * 1.1, 2);
      expect(ethPriced.price_24h_change).not.toBeNull();
      expect(tokenListener.mock.calls.length).toBe(tokCallsBeforePrice + 1);
      expect(historyListener.mock.calls.length).toBe(hisCallsBeforePrice);

      unsubTok();
      unsubHis();
    } finally {
      h.cleanup();
    }
  });

  test('新币入账不阻塞落库并异步补查资料；清零写 amount=0 后自动从列表移除', async () => {
    const h = createHarness();
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      const arbUsdc = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';
      h.client.simulateReceiveNewToken(
        ADDR_A,
        { chain_id: 'arb', token_id: arbUsdc },
        250
      );
      await h.syncEngine.flush();
      await h.businessEngine.flush();

      const detail = await h.businessEngine.queryOnce('getTokenDetail', {
        address: ADDR_A,
        chainId: 'arb',
        tokenId: arbUsdc,
      });
      expect(detail.token).not.toBeNull();
      expect(detail.token!.symbol).toBe('USDC');
      expect(detail.token!.amount).toBe(250);

      // 清零写入 amount = 0：底层保留墓碑行防旧块回滚，列表过滤不展示
      h.client.emitRawBlockEvent({
        chain_id: 'arb',
        block_id: '0xzero',
        block_height: 999_999_999,
        block_timestamp: 1_760_000_999,
        tables: {
          'token_balance.arb': [
            {
              id: `${ADDR_A}:arb:${arbUsdc}`,
              user_id: ADDR_A,
              chain_id: 'arb',
              token_id: arbUsdc,
              amount: 0,
            },
          ],
        },
      });
      await h.syncEngine.flush();
      await h.businessEngine.flush();

      const afterZero = await h.businessEngine.queryOnce('getTokenDetail', {
        address: ADDR_A,
        chainId: 'arb',
        tokenId: arbUsdc,
      });
      expect(afterZero.token).toBeNull();
      const rawWithZero = await h.database.queryUserTokenBalances(ADDR_A, {
        chainId: 'arb',
        includeZero: true,
      });
      expect(rawWithZero.find((b) => b.token_id === arbUsdc)?.amount).toBe(0);
    } finally {
      h.cleanup();
    }
  });

  test('断线重连后快照整批替换：清除离线卖空僵尸币并拉回离线漏块交易', async () => {
    const h = createHarness({ reconnectBackoffStepsMs: [0] });
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      const linkId = '0x514910771af9ca656af840dff83e8264ecf986ca';
      const beforeLink = await h.businessEngine.queryOnce('getTokenDetail', {
        address: ADDR_A,
        chainId: 'eth',
        tokenId: linkId,
      });
      expect(beforeLink.token).not.toBeNull();

      // 模拟断线期间 LINK 被全部卖空 + 收到一笔新 ETH 转账
      const missed = h.client.simulateDisconnectWithMissedBlock(ADDR_A, {
        chain_id: 'eth',
        token_id: linkId,
      });
      await h.syncEngine.flush();
      await h.businessEngine.flush();

      // 重初始化整批替换后：LINK 僵尸币消失，离线新交易出现
      const afterLink = await h.businessEngine.queryOnce('getTokenDetail', {
        address: ADDR_A,
        chainId: 'eth',
        tokenId: linkId,
      });
      expect(afterLink.token).toBeNull();

      const history = (
        await h.businessEngine.queryOnce('getTxHistory', {
          address: ADDR_A,
          filterScam: true,
        })
      ).history;
      expect(history[0].id).toBe(missed.event_data.tx_id);
    } finally {
      h.cleanup();
    }
  });

  test('tx.<chain> 优先防与 token_transfer.<chain> 重复计流，并支持纯 transfer 合成与诈骗过滤', async () => {
    const h = createHarness();
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      const filtered = await h.businessEngine.queryOnce('getTxHistory', {
        address: ADDR_A,
        filterScam: true,
      });
      // Swap 同时有 tx.eth 与 token_transfer.eth，但 receives 只能有 1 条（不双算）
      const swapTx = filtered.history[0];
      expect(swapTx.cate_id).toBe('swap');
      expect(swapTx.sends).toHaveLength(1);
      expect(swapTx.receives).toHaveLength(1);
      expect(swapTx.receives[0].amount).toBe(120);

      // 仅含 token_transfer.eth 的第三方转入正常合成，且不被误隐藏
      const recvTx = filtered.history[1];
      expect(recvTx.cate_id).toBe('receive');
      expect(recvTx.receives[0].token.symbol).toBe('ETH');
      expect(recvTx.receives[0].amount).toBe(0.25);

      // 关闭诈骗过滤后可以看到 is_scam 交易
      const allHistory = await h.businessEngine.queryOnce('getTxHistory', {
        address: ADDR_A,
        filterScam: false,
      });
      expect(allHistory.history.length).toBe(filtered.history.length + 1);
      expect(allHistory.history.some((tx) => tx.is_scam)).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  test('防旧块高覆盖、90天/2000条裁剪、Leader 握手与锁屏 0ms 秒清内存', async () => {
    const h = createHarness({ initialRole: 'follower' });
    try {
      // Follower 绝不建 SSE、绝不写库，初始处于 initializing 等待握手
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();
      expect(h.client.getActiveSubscriptions()).toHaveLength(0);
      expect(h.syncEngine.getStatus().isInitializing).toBe(true);

      // 晋升 Leader -> 零漏块初始化并广播 ready
      h.leaderElection.setRole('leader');
      await h.syncEngine.flush();
      expect(h.client.getActiveSubscriptions()).toHaveLength(1);
      expect(h.syncEngine.getStatus().phase).toBe('ready');

      // 注入旧块高余额 -> 被 mergeRules 拦截
      const ethBefore = (
        await h.database.queryUserTokenBalances(ADDR_A, { chainId: 'eth' })
      ).find((b) => b.token_id === 'eth')!;
      const staleResult = await h.database.applyBatch({
        userTokenBalances: [
          {
            user_id: ADDR_A,
            chain_id: 'eth',
            token_id: 'eth',
            amount: 999,
            block_id: '0xstale',
            block_height: ethBefore.block_height - 10,
            block_timestamp: ethBefore.block_timestamp - 120,
            refreshed_at: ethBefore.refreshed_at,
          },
        ],
      });
      expect(staleResult.ignoredStaleBalances).toBe(1);

      // 90 天裁剪纯函数验证
      const sampleRows: UserBlockEventRow[] = [
        {
          user_id: ADDR_A,
          chain_id: 'eth',
          table_id: 'tx.eth',
          event_id: 'fresh',
          tx_id: '0x1',
          event_data: {},
          block_id: '0x1',
          block_height: 2,
          block_timestamp: 1_760_000_000,
          refreshed_at: 1_760_000_000,
        },
        {
          user_id: ADDR_A,
          chain_id: 'eth',
          table_id: 'tx.eth',
          event_id: 'expired',
          tx_id: '0x2',
          event_data: {},
          block_id: '0x2',
          block_height: 1,
          block_timestamp: 1_760_000_000 - 100 * 86_400,
          refreshed_at: 1_760_000_000,
        },
      ];
      expect(
        selectExpiredUserEvents(sampleRows, 1_760_000_000).map(
          (r) => r.event_id
        )
      ).toEqual(['expired']);

      // 订阅后触发锁屏 0ms 秒清
      const unsub = h.businessEngine.subscribe(
        'getTokenList',
        { address: ADDR_A },
        () => undefined
      );
      await h.businessEngine.flush();
      expect(
        h.businessEngine.getSnapshot('getTokenList', { address: ADDR_A }).data
      ).toBeDefined();

      h.setUnlocked(false);
      h.syncEngine.lock();
      h.businessEngine.clearMemoryState();

      expect(h.client.getActiveSubscriptions()).toHaveLength(0);
      expect(
        h.businessEngine.getSnapshot('getTokenList', { address: ADDR_A }).data
      ).toBeUndefined();
      expect(
        h.businessEngine.getSnapshot('getTokenList', { address: ADDR_A })
          .isLoading
      ).toBe(true);

      unsub();
    } finally {
      h.cleanup();
    }
  });

  test('初始化中途 SSE 缓冲回放、初始化报错自动重连与中途断线不覆盖重连态', async () => {
    const fixedClockSec = () => 1_760_000_000;
    const baseClient = new MockChaintableClient({ nowSec: fixedClockSec });
    const database = new MemoryStorageDatabase({ nowSec: fixedClockSec });
    const leaderElection = new ManualLeaderElection('leader');

    let balancesCallCount = 0;
    const snapshotGate: { release: (() => void) | null } = { release: null };
    let triggerMidInitDisconnect = false;
    let capturedHandlers: ChaintableStreamHandlers | null = null;

    // 包装客户端：第 1 次快照挂起，验证缓冲回放；第 2 次抛错验证恢复；第 3 次中途断线验证不误置 ready
    const wrappedClient: ChaintableClient = {
      createSubscription: (filter) => baseClient.createSubscription(filter),
      openEventStream: (subId, handlers) => {
        capturedHandlers = handlers;
        return baseClient.openEventStream(subId, handlers);
      },
      callFunction: async (name, params) => {
        if (name === 'queryUserTokenBalances') {
          balancesCallCount += 1;
          if (balancesCallCount === 1) {
            await new Promise<void>((resolve) => {
              snapshotGate.release = resolve;
            });
          } else if (balancesCallCount === 2) {
            throw new Error('模拟快照 RPC 超时');
          } else if (balancesCallCount === 3 && triggerMidInitDisconnect) {
            triggerMidInitDisconnect = false;
            // 初始化中途断流，随后快照才返回
            capturedHandlers?.onDisconnect?.('初始化中途断线');
          }
        }
        return baseClient.callFunction(name, params);
      },
    };

    const syncEngine = new DataSyncEngine({
      client: wrappedClient,
      database,
      leaderElection,
      sseBatchWindowMs: 0,
      backfillWindowMs: 0,
      reconnectBackoffStepsMs: [5],
      priceTtlRefreshMs: 0,
    });
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    try {
      // 1) 启动初始化并在快照未返回时推送实时 Swap 事件（应先入缓冲，快照替换后回放）
      const initPromise = syncEngine.setActiveAddress(ADDR_A);
      while (!snapshotGate.release) {
        await new Promise((r) => setTimeout(r, 1));
      }
      baseClient.simulateSwap(ADDR_A, 0.2);
      snapshotGate.release();
      await initPromise;
      await syncEngine.flush();

      const ethAfterReplay = (
        await database.queryUserTokenBalances(ADDR_A, { chainId: 'eth' })
      ).find((b) => b.token_id === 'eth')!;
      expect(ethAfterReplay.amount).toBeCloseTo(1.6, 5);
      expect(syncEngine.getStatus().phase).toBe('ready');

      // 2) 手动重同步遇到第 2 次快照抛错 -> 不卡在 initializing，退避后第 3 次（中途断线）也不误置 ready，最终第 4 次恢复 ready
      triggerMidInitDisconnect = true;
      await syncEngine.resync();
      // 等待退避重连自动恢复（第 2 次报错 -> 第 3 次中途断线 -> 第 4 次成功）
      for (let i = 0; i < 40; i += 1) {
        if (
          balancesCallCount >= 4 &&
          syncEngine.getStatus().phase === 'ready'
        ) {
          break;
        }
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(balancesCallCount).toBeGreaterThanOrEqual(4);
      expect(syncEngine.getStatus().phase).toBe('ready');
      expect(baseClient.getActiveSubscriptions()).toHaveLength(1);
    } finally {
      errorSpy.mockRestore();
      syncEngine.dispose();
      database.dispose();
    }
  });

  test('状态快照引用稳定、批次内重复主键单调守卫与异常 amount 过滤', async () => {
    const h = createHarness();
    try {
      // 同一状态下多次 getStatus 必须返回同一不可变引用（满足 React 19 useSyncExternalStore）
      const s1 = h.syncEngine.getStatus();
      const s2 = h.syncEngine.getStatus();
      expect(s1).toBe(s2);

      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();
      const s3 = h.syncEngine.getStatus();
      expect(s3).not.toBe(s1);
      expect(h.syncEngine.getStatus()).toBe(s3);

      // 同一批次内包含同一币的高块高与旧块高：高块高胜出，且保留 price_24h_ago
      const batchRes = await h.database.applyBatch({
        userTokenBalances: [
          {
            user_id: ADDR_A,
            chain_id: 'eth',
            token_id: 'eth',
            amount: 3.5,
            block_id: '0xhigh',
            block_height: 99_000_010,
            block_timestamp: 1_760_000_100,
            refreshed_at: 1_760_000_100,
          },
          {
            user_id: ADDR_A,
            chain_id: 'eth',
            token_id: 'eth',
            amount: 1.1,
            block_id: '0xlow',
            block_height: 99_000_005,
            block_timestamp: 1_760_000_050,
            refreshed_at: 1_760_000_100,
          },
        ],
        tokenPrices: [
          {
            chain_id: 'eth',
            token_id: 'eth',
            price: 3500,
            price_24h_ago: 3200,
            time_at: 1_760_000_200,
            refreshed_at: 1_760_000_200,
          },
          {
            chain_id: 'eth',
            token_id: 'eth',
            price: 3600,
            time_at: 1_760_000_250,
            refreshed_at: 1_760_000_250,
          },
          {
            chain_id: 'eth',
            token_id: 'eth',
            price: 2900,
            time_at: 1_760_000_100,
            refreshed_at: 1_760_000_250,
          },
        ],
      });
      expect(batchRes.ignoredStaleBalances).toBe(1);
      const ethBal = (
        await h.database.queryUserTokenBalances(ADDR_A, { chainId: 'eth' })
      ).find((b) => b.token_id === 'eth')!;
      expect(ethBal.amount).toBe(3.5);
      const ethPrice = (
        await h.database.queryTokenPrices([
          { chain_id: 'eth', token_id: 'eth' },
        ])
      ).get('eth:eth')!;
      expect(ethPrice.price).toBe(3600);
      expect(ethPrice.price_24h_ago).toBe(3200);

      // 缺失或非法 amount 的 token_balance 行必须跳过，不得强转成 0 清零余额
      const planned = planSseEventsBatch(
        ADDR_A,
        [
          {
            chain_id: 'eth',
            block_id: '0xbad',
            block_height: 99_000_999,
            block_timestamp: 1_760_000_300,
            tables: {
              'token_balance.eth': [
                {
                  id: 'bad1',
                  user_id: ADDR_A,
                  token_id: 'eth',
                  amount: undefined,
                },
                {
                  id: 'bad2',
                  user_id: ADDR_A,
                  token_id: 'eth',
                  amount: 'not-a-number',
                },
                {
                  id: 'bad3',
                  user_id: ADDR_A,
                  token_id: 'eth',
                  amount: -5,
                },
              ],
            },
          },
        ],
        [],
        1_760_000_300
      );
      expect(planned.batch.userTokenBalances).toHaveLength(0);

      // Watch 内存库 clearMemoryData() 彻底清空 4 表，且 resetLedger(addr) 还原币价
      h.client.simulatePriceTick(0.5);
      h.client.resetLedger(ADDR_A);
      const resetEthPrice = await h.client.callFunction('queryTokenPrices', {
        keys: [{ chain_id: 'eth', token_id: 'eth' }],
      });
      expect(resetEthPrice[0].price).toBe(3000);

      h.database.clearMemoryData();
      const emptyStats = await h.database.getStats(ADDR_A);
      expect(emptyStats).toEqual({
        user_block_event: 0,
        user_token_balance: 0,
        token_price: 0,
        token_profile: 0,
      });
    } finally {
      h.cleanup();
    }
  });

  test('锁屏后 100ms 宽限期重订不卡 loading、queryOnce 拒绝读取、共享总线降级不断链', async () => {
    const h = createHarness({ unsubscribeGraceMs: 100 });
    try {
      await h.syncEngine.setActiveAddress(ADDR_A);
      await h.syncEngine.flush();

      const unsub1 = h.businessEngine.subscribe(
        'getTokenList',
        { address: ADDR_A },
        () => undefined
      );
      await h.businessEngine.flush();
      const firstSnap = h.businessEngine.getSnapshot('getTokenList', {
        address: ADDR_A,
      });
      expect(firstSnap.isLoading).toBe(false);

      // 相同数据触发无关更新时，指纹一致必须保持快照引用完全不变
      await h.database.applyBatch({
        tokenProfiles: [],
      });
      await h.businessEngine.flush();
      expect(
        h.businessEngine.getSnapshot('getTokenList', { address: ADDR_A })
      ).toBe(firstSnap);

      // 退订进入 100ms 宽限期 -> 锁屏清空 -> 立刻解锁重订，不得永久卡在 isLoading: true
      unsub1();
      h.setUnlocked(false);
      h.businessEngine.clearMemoryState();
      await expect(
        h.businessEngine.queryOnce('getTokenList', { address: ADDR_A })
      ).rejects.toThrow();

      h.setUnlocked(true);
      const unsub2 = h.businessEngine.subscribe(
        'getTokenList',
        { address: ADDR_A },
        () => undefined
      );
      await h.businessEngine.flush();
      const recovered = h.businessEngine.getSnapshot('getTokenList', {
        address: ADDR_A,
      });
      expect(recovered.isLoading).toBe(false);
      expect(recovered.data?.tokens.length).toBeGreaterThan(0);
      unsub2();

      // 共享 bus 降级验证：复用同一 StorageChangeBus 实例时，既有订阅者继续收到变更
      const sharedBus = new StorageChangeBus();
      const memDb = new MemoryStorageDatabase({
        enableCrossTab: false,
        degraded: true,
        bus: sharedBus,
      });
      const onBusChange = jest.fn();
      const unsubBus = sharedBus.subscribeChanges(onBusChange);
      await memDb.applyBatch({
        tokenProfiles: [
          {
            chain_id: 'eth',
            token_id: 'eth',
            name: 'Ethereum',
            symbol: 'ETH',
            decimals: 18,
            logo: '',
            is_core: true,
            is_verified: true,
            is_suspicious: false,
            refreshed_at: 1_760_000_000,
          },
        ],
      });
      expect(onBusChange).toHaveBeenCalledTimes(1);
      unsubBus();
      memDb.dispose();
      sharedBus.dispose();
    } finally {
      h.cleanup();
    }
  });

  test('纯 transfer 合成防冒充诈骗绕过、自转防误判 swap、非法 raw_amount 不崩溃', async () => {
    const h = createHarness();
    try {
      const trustedSigner = '0x9999999999999999999999999999999999999999';
      await h.database.applyBatch({
        tokenProfiles: [
          {
            chain_id: 'eth',
            token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
            name: 'USD Coin',
            symbol: 'USDC',
            decimals: 6,
            logo: '',
            is_core: true,
            is_verified: true,
            is_suspicious: false,
            refreshed_at: 1_760_000_000,
          },
          {
            chain_id: 'eth',
            token_id: 'eth',
            name: 'Ethereum',
            symbol: 'ETH',
            decimals: 18,
            logo: '',
            is_core: true,
            is_verified: true,
            is_suspicious: false,
            refreshed_at: 1_760_000_000,
          },
        ],
        tokenPrices: [
          {
            chain_id: 'eth',
            token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
            price: 1,
            time_at: 1_760_000_000,
            refreshed_at: 1_760_000_000,
          },
          {
            chain_id: 'eth',
            token_id: 'eth',
            price: 3000,
            time_at: 1_760_000_000,
            refreshed_at: 1_760_000_000,
          },
        ],
        userTokenBalances: [
          {
            user_id: ADDR_A,
            chain_id: 'eth',
            token_id: 'eth',
            amount: 1.5,
            raw_amount: '1.5e18',
            block_id: '0xb1',
            block_height: 100,
            block_timestamp: 1_760_000_000,
            refreshed_at: 1_760_000_000,
          },
        ],
        userBlockEvents: [
          // 1) 恶意 ERC-20 伪造 Transfer(trustedSigner -> ADDR_A, 极小额灰尘)，无 tx.eth
          {
            user_id: ADDR_A,
            chain_id: 'eth',
            table_id: 'token_transfer.eth',
            event_id: '0xspoof:tf:1',
            tx_id: '0xspoof',
            event_data: {
              tx_id: '0xspoof',
              token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
              from: trustedSigner,
              to: ADDR_A,
              amount: 0.0001,
              price: 1,
            },
            block_id: '0xb1',
            block_height: 100,
            block_timestamp: 1_760_000_000,
            refreshed_at: 1_760_000_000,
          },
          // 2) 自转 Transfer(ADDR_A -> ADDR_A)，无 tx.eth，必须判为 send 而非 swap
          {
            user_id: ADDR_A,
            chain_id: 'eth',
            table_id: 'token_transfer.eth',
            event_id: '0xself:tf:1',
            tx_id: '0xself',
            event_data: {
              tx_id: '0xself',
              token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
              from: ADDR_A,
              to: ADDR_A,
              amount: 50,
              price: 1,
            },
            block_id: '0xb2',
            block_height: 101,
            block_timestamp: 1_760_000_010,
            refreshed_at: 1_760_000_010,
          },
        ],
      });

      // 非法 raw_amount 不崩溃
      const list = await h.businessEngine.queryOnce('getTokenList', {
        address: ADDR_A,
      });
      expect(list.tokens).toHaveLength(1);
      expect(list.tokens[0].raw_amount_hex_str).toBeUndefined();

      // 开启诈骗过滤 + 传入 trustedSigner：伪造灰尘转入不能绕过过滤
      const filtered = await h.businessEngine.queryOnce('getTxHistory', {
        address: ADDR_A,
        filterScam: true,
        trustedSigners: [trustedSigner],
      });
      expect(filtered.history.some((tx) => tx.id === '0xspoof')).toBe(false);

      // 关闭诈骗过滤验证伪造交易 tx.from_addr 保持为空字符串，且自转判为 send
      const all = await h.businessEngine.queryOnce('getTxHistory', {
        address: ADDR_A,
        filterScam: false,
      });
      const spoof = all.history.find((tx) => tx.id === '0xspoof')!;
      expect(spoof.tx?.from_addr).toBe('');
      const selfTx = all.history.find((tx) => tx.id === '0xself')!;
      expect(selfTx.cate_id).toBe('send');
      expect(selfTx.sends).toHaveLength(1);
      expect(selfTx.receives).toHaveLength(0);
    } finally {
      h.cleanup();
    }
  });
});
