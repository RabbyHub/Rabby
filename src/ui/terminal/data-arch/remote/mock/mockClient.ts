import { formatChainTableId } from '../types';
import type {
  BlockEventPayload,
  ChaintableClient,
  ChaintableFunctionMap,
  ChaintableFunctionName,
  ChaintableStreamHandle,
  ChaintableStreamHandlers,
  CreateSubscriptionResult,
  RemoteTokenKey,
  RemoteTokenPrice,
  RemoteTokenProfile,
  RemoteUserBlockEvent,
  RemoteUserTokenBalance,
  SubscribeFilter,
  TimeEventPayload,
} from '../types';
import {
  buildSeedBlockEvents,
  makeMockBlockId,
  MOCK_BASE_HEIGHTS,
  MOCK_INITIAL_BALANCES,
  MOCK_TOKEN_PRICES,
  MOCK_TOKEN_PROFILES,
  toMockRawAmount,
} from './seedData';

interface RegisteredSubscription {
  id: string;
  filter: SubscribeFilter;
  handlers: ChaintableStreamHandlers | null;
  closed: boolean;
}

interface AddressMockLedger {
  balances: Map<string, RemoteUserTokenBalance>;
  events: RemoteUserBlockEvent[];
  chainHeights: Record<string, number>;
  seq: number;
}

const makeKey = (chainId: string, tokenId: string): string =>
  `${chainId.toLowerCase()}:${tokenId.toLowerCase()}`;

export interface MockChaintableClientOptions {
  /** 自定义 Unix 秒时钟（便于单测稳定断言） */
  nowSec?: () => number;
  /** 可选模拟异步延迟（毫秒），默认 0 */
  latencyMs?: number;
}

/**
 * 纯本地 Mock Chaintable 客户端（零网络请求）。
 * 完整实现 Function 查询、两步式 SSE 以及 4 种推流模拟器。
 */
export class MockChaintableClient implements ChaintableClient {
  private readonly nowSec: () => number;
  private readonly latencyMs: number;
  private readonly profiles = new Map<string, RemoteTokenProfile>();
  private readonly prices = new Map<string, RemoteTokenPrice>();
  private readonly ledgers = new Map<string, AddressMockLedger>();
  private readonly subscriptions = new Map<string, RegisteredSubscription>();
  private nextSubSeq = 1;
  private priceTickSeq = 0;

  constructor(options: MockChaintableClientOptions = {}) {
    this.nowSec = options.nowSec ?? (() => Math.floor(Date.now() / 1000));
    this.latencyMs = options.latencyMs ?? 0;
    this.seedCatalog();
  }

  private resetPrices(): void {
    const now = this.nowSec();
    this.priceTickSeq = 0;
    this.prices.clear();
    for (const [key, item] of Object.entries(MOCK_TOKEN_PRICES)) {
      const [chainId, tokenId] = key.split(':');
      this.prices.set(key, {
        chain_id: chainId,
        token_id: tokenId,
        price: item.price,
        price_24h_ago: item.price_24h_ago,
        time_at: now,
      });
    }
  }

  private seedCatalog(): void {
    this.profiles.clear();
    for (const profile of MOCK_TOKEN_PROFILES) {
      const key = makeKey(profile.chain_id, profile.token_id);
      this.profiles.set(key, {
        ...profile,
        chain_id: profile.chain_id.toLowerCase(),
        token_id: profile.token_id.toLowerCase(),
      });
    }
    this.resetPrices();
  }

  private async maybeDelay(): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
  }

  private ensureLedger(address: string): AddressMockLedger {
    const userId = address.toLowerCase();
    const existing = this.ledgers.get(userId);
    if (existing) {
      return existing;
    }

    const now = this.nowSec();
    const chainHeights = { ...MOCK_BASE_HEIGHTS };
    const balances = new Map<string, RemoteUserTokenBalance>();

    for (const item of MOCK_INITIAL_BALANCES) {
      const key = makeKey(item.chain_id, item.token_id);
      const profile = this.profiles.get(key);
      const height = chainHeights[item.chain_id] ?? 100_000;
      balances.set(key, {
        user_id: userId,
        chain_id: item.chain_id,
        token_id: item.token_id.toLowerCase(),
        amount: item.amount,
        raw_amount: toMockRawAmount(item.amount, profile?.decimals ?? 18),
        block_id: makeMockBlockId(item.chain_id, height),
        block_height: height,
        block_timestamp: now - 300,
      });
    }

    const ledger: AddressMockLedger = {
      balances,
      events: buildSeedBlockEvents(userId, now, chainHeights),
      chainHeights,
      seq: 10,
    };
    this.ledgers.set(userId, ledger);
    return ledger;
  }

  async callFunction<K extends ChaintableFunctionName>(
    name: K,
    params: ChaintableFunctionMap[K]['params']
  ): Promise<ChaintableFunctionMap[K]['result']> {
    await this.maybeDelay();

    switch (name) {
      case 'queryUserTokenBalances': {
        const p = params as ChaintableFunctionMap['queryUserTokenBalances']['params'];
        const ledger = this.ensureLedger(p.address);
        // 快照仅返回当前余额 > 0 的币，用来真实模拟线下卖空时的快照对账场景
        return Array.from(ledger.balances.values())
          .filter((row) => row.amount > 0)
          .map((row) => ({ ...row })) as ChaintableFunctionMap[K]['result'];
      }
      case 'queryTokenProfiles': {
        const p = params as ChaintableFunctionMap['queryTokenProfiles']['params'];
        const out: RemoteTokenProfile[] = [];
        for (const key of p.keys) {
          const found = this.profiles.get(makeKey(key.chain_id, key.token_id));
          if (found) {
            out.push({ ...found });
          }
        }
        return out as ChaintableFunctionMap[K]['result'];
      }
      case 'queryTokenPrices': {
        const p = params as ChaintableFunctionMap['queryTokenPrices']['params'];
        const out: RemoteTokenPrice[] = [];
        for (const key of p.keys) {
          const found = this.prices.get(makeKey(key.chain_id, key.token_id));
          if (found) {
            out.push({ ...found });
          }
        }
        return out as ChaintableFunctionMap[K]['result'];
      }
      case 'queryUserBlockEvents': {
        const p = params as ChaintableFunctionMap['queryUserBlockEvents']['params'];
        const ledger = this.ensureLedger(p.address);
        const sorted = [...ledger.events].sort(
          (a, b) => b.block_timestamp - a.block_timestamp
        );
        const sliced =
          typeof p.limit === 'number' && p.limit > 0
            ? sorted.slice(0, p.limit)
            : sorted;
        return sliced.map((ev) => ({
          ...ev,
          event_data: { ...ev.event_data },
        })) as ChaintableFunctionMap[K]['result'];
      }
      default:
        throw new Error(`未知 Chaintable Function: ${String(name)}`);
    }
  }

  async createSubscription(
    filter: SubscribeFilter
  ): Promise<CreateSubscriptionResult> {
    await this.maybeDelay();
    const id = `sub_mock_${this.nextSubSeq++}`;
    this.subscriptions.set(id, {
      id,
      filter: this.cloneFilter(filter),
      handlers: null,
      closed: false,
    });
    return { subscription_id: id };
  }

  openEventStream(
    subscriptionId: string,
    handlers: ChaintableStreamHandlers
  ): ChaintableStreamHandle {
    const sub = this.subscriptions.get(subscriptionId);
    if (!sub || sub.closed) {
      throw new Error(`无效或已关闭的 subscription_id: ${subscriptionId}`);
    }
    sub.handlers = handlers;
    handlers.onStateChange?.('connected');

    return {
      subscriptionId,
      close: () => {
        if (sub.closed) {
          return;
        }
        sub.closed = true;
        sub.handlers = null;
        this.subscriptions.delete(subscriptionId);
        handlers.onStateChange?.('disconnected');
      },
    };
  }

  private cloneFilter(filter: SubscribeFilter): SubscribeFilter {
    return {
      block: filter.block
        ? {
            addresses: [...filter.block.addresses],
            tables: Object.fromEntries(
              Object.entries(filter.block.tables).map(([k, v]) => [
                k,
                { address_fields: [...v.address_fields] },
              ])
            ),
          }
        : undefined,
      time: filter.time
        ? {
            tables: Object.fromEntries(
              Object.entries(filter.time.tables).map(([k, v]) => [
                k,
                { ids: [...v.ids] },
              ])
            ),
          }
        : undefined,
    };
  }

  /** 查看当前已打开的活跃订阅（供单测与 Lab 观测） */
  getActiveSubscriptions(): Array<{ id: string; filter: SubscribeFilter }> {
    const out: Array<{ id: string; filter: SubscribeFilter }> = [];
    for (const sub of this.subscriptions.values()) {
      if (!sub.closed && sub.handlers) {
        out.push({ id: sub.id, filter: this.cloneFilter(sub.filter) });
      }
    }
    return out;
  }

  /** 重置指定地址或全部 Mock 账本（同步恢复初始币价基准） */
  resetLedger(address?: string): void {
    if (address) {
      this.ledgers.delete(address.toLowerCase());
      this.resetPrices();
    } else {
      this.ledgers.clear();
      this.seedCatalog();
    }
  }

  /** 按订阅条件过滤并投递原始 block_event */
  emitRawBlockEvent(payload: BlockEventPayload): number {
    let delivered = 0;
    for (const sub of this.subscriptions.values()) {
      if (sub.closed || !sub.handlers || !sub.filter.block) {
        continue;
      }
      const addrSet = new Set(
        sub.filter.block.addresses.map((a) => a.toLowerCase())
      );
      const matchedTables: BlockEventPayload['tables'] = {};
      let count = 0;

      for (const [tableId, rows] of Object.entries(payload.tables)) {
        const rule = sub.filter.block.tables[tableId];
        if (!rule) {
          continue;
        }
        const matchedRows = rows.filter((row) =>
          rule.address_fields.some((field) => {
            const val = row[field];
            return typeof val === 'string' && addrSet.has(val.toLowerCase());
          })
        );
        if (matchedRows.length > 0) {
          matchedTables[tableId] = matchedRows;
          count += matchedRows.length;
        }
      }

      if (count > 0) {
        sub.handlers.onBlockEvent({ ...payload, tables: matchedTables });
        delivered += 1;
      }
    }
    return delivered;
  }

  /** 按订阅条件过滤并投递原始 time_event */
  emitRawTimeEvent(payload: TimeEventPayload): number {
    let delivered = 0;
    for (const sub of this.subscriptions.values()) {
      if (sub.closed || !sub.handlers || !sub.filter.time) {
        continue;
      }
      const matchedTables: TimeEventPayload['tables'] = {};
      let count = 0;

      for (const [tableId, rows] of Object.entries(payload.tables)) {
        const rule = sub.filter.time.tables[tableId];
        if (!rule) {
          continue;
        }
        const allowed = new Set(rule.ids.map((id) => id.toLowerCase()));
        const matchedRows = rows.filter((row) =>
          allowed.has(row.id.toLowerCase())
        );
        if (matchedRows.length > 0) {
          matchedTables[tableId] = matchedRows;
          count += matchedRows.length;
        }
      }

      if (count > 0) {
        sub.handlers.onTimeEvent({ ...payload, tables: matchedTables });
        delivered += 1;
      }
    }
    return delivered;
  }

  /** 模拟一笔 ETH -> USDC Swap 的完整 block_event 推送 */
  simulateSwap(address: string, ethSold = 0.05): BlockEventPayload {
    const userId = address.toLowerCase();
    const ledger = this.ensureLedger(userId);
    const now = this.nowSec();
    const nextHeight = (ledger.chainHeights.eth ?? 22_140_500) + 1;
    ledger.chainHeights.eth = nextHeight;
    ledger.seq += 1;

    const blockId = makeMockBlockId('eth', nextHeight);
    const ethKey = makeKey('eth', 'eth');
    const usdcId = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
    const usdcKey = makeKey('eth', usdcId);

    const ethPrice = this.prices.get(ethKey)?.price ?? 3000;
    const usdcReceived = Number((ethSold * ethPrice).toFixed(2));
    const prevEth = ledger.balances.get(ethKey)?.amount ?? 1.8;
    const prevUsdc = ledger.balances.get(usdcKey)?.amount ?? 450;
    const nextEth = Math.max(0, Number((prevEth - ethSold).toFixed(6)));
    const nextUsdc = Number((prevUsdc + usdcReceived).toFixed(6));

    const ethBal: RemoteUserTokenBalance = {
      user_id: userId,
      chain_id: 'eth',
      token_id: 'eth',
      amount: nextEth,
      raw_amount: toMockRawAmount(nextEth, 18),
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
    };
    const usdcBal: RemoteUserTokenBalance = {
      user_id: userId,
      chain_id: 'eth',
      token_id: usdcId,
      amount: nextUsdc,
      raw_amount: toMockRawAmount(nextUsdc, 6),
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
    };
    ledger.balances.set(ethKey, ethBal);
    ledger.balances.set(usdcKey, usdcBal);

    const txId = `0x${ledger.seq.toString(16).padStart(64, 'a')}`;
    const txEventData: Record<string, unknown> = {
      id: `${txId}:tx`,
      tx_id: txId,
      tx_index: ledger.seq,
      from: userId,
      to: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
      cate_id: 'swap',
      project_id: 'uniswap3',
      project_name: 'Uniswap V3',
      other_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
      is_scam: false,
      tx: {
        from_addr: userId,
        to_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        name: 'exactInputSingle',
        status: 1,
        eth_gas_fee: 0.0011,
        usd_gas_fee: 3.3,
        value: ethSold,
        params: [],
      },
      sends: [
        {
          token_id: 'eth',
          amount: ethSold,
          price: ethPrice,
          to_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        },
      ],
      receives: [
        {
          token_id: usdcId,
          amount: usdcReceived,
          price: 1,
          from_addr: '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45',
        },
      ],
    };

    ledger.events.unshift({
      user_id: userId,
      chain_id: 'eth',
      table_id: 'tx.eth',
      event_id: `${txId}:tx`,
      event_data: txEventData,
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
    });

    const payload: BlockEventPayload = {
      chain_id: 'eth',
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
      tables: {
        'token_balance.eth': [
          { id: `${userId}:eth:eth`, ...ethBal },
          { id: `${userId}:eth:${usdcId}`, ...usdcBal },
        ],
        'tx.eth': [{ id: `${txId}:tx`, ...txEventData }],
      },
    };

    this.emitRawBlockEvent(payload);
    return payload;
  }

  /** 模拟收到未收录新币（默认 Arbitrum USDC），触发异步补查资料与币价 */
  simulateReceiveNewToken(
    address: string,
    tokenKey: RemoteTokenKey = {
      chain_id: 'arb',
      token_id: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    },
    receivedAmount = 250
  ): BlockEventPayload {
    const userId = address.toLowerCase();
    const chainId = tokenKey.chain_id.toLowerCase();
    const tokenId = tokenKey.token_id.toLowerCase();
    const ledger = this.ensureLedger(userId);
    const now = this.nowSec();
    const nextHeight = (ledger.chainHeights[chainId] ?? 100_000) + 1;
    ledger.chainHeights[chainId] = nextHeight;
    ledger.seq += 1;

    const blockId = makeMockBlockId(chainId, nextHeight);
    const key = makeKey(chainId, tokenId);
    const profile = this.profiles.get(key);
    const prevAmount = ledger.balances.get(key)?.amount ?? 0;
    const nextAmount = Number((prevAmount + receivedAmount).toFixed(6));

    const balRow: RemoteUserTokenBalance = {
      user_id: userId,
      chain_id: chainId,
      token_id: tokenId,
      amount: nextAmount,
      raw_amount: toMockRawAmount(nextAmount, profile?.decimals ?? 6),
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
    };
    ledger.balances.set(key, balRow);

    const txId = `0x${ledger.seq.toString(16).padStart(64, 'b')}`;
    const txTable = formatChainTableId('tx', chainId);
    const balTable = formatChainTableId('token_balance', chainId);

    const txEventData: Record<string, unknown> = {
      id: `${txId}:tx`,
      tx_id: txId,
      tx_index: ledger.seq,
      from: '0x28c6c06298d514db089934071355e5743bf21d60',
      to: userId,
      cate_id: 'receive',
      other_addr: '0x28c6c06298d514db089934071355e5743bf21d60',
      is_scam: false,
      tx: {
        from_addr: '0x28c6c06298d514db089934071355e5743bf21d60',
        to_addr: userId,
        name: 'transfer',
        status: 1,
        eth_gas_fee: 0.00002,
        usd_gas_fee: 0.06,
        value: 0,
        params: [],
      },
      sends: [],
      receives: [
        {
          token_id: tokenId,
          amount: receivedAmount,
          price: this.prices.get(key)?.price ?? 1,
          from_addr: '0x28c6c06298d514db089934071355e5743bf21d60',
        },
      ],
    };

    ledger.events.unshift({
      user_id: userId,
      chain_id: chainId,
      table_id: txTable,
      event_id: `${txId}:tx`,
      event_data: txEventData,
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
    });

    const payload: BlockEventPayload = {
      chain_id: chainId,
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
      tables: {
        [balTable]: [{ id: `${userId}:${chainId}:${tokenId}`, ...balRow }],
        [txTable]: [{ id: `${txId}:tx`, ...txEventData }],
      },
    };

    this.emitRawBlockEvent(payload);
    return payload;
  }

  /** 模拟定时推送一批币价 time_event（仅命中已订阅 Top-100 ID 才会投递） */
  simulatePriceTick(deltaRatio?: number): TimeEventPayload {
    const now = this.nowSec();
    this.priceTickSeq += 1;
    const ratio =
      typeof deltaRatio === 'number'
        ? deltaRatio
        : this.priceTickSeq % 2 === 1
        ? 0.015
        : -0.012;

    const tables: TimeEventPayload['tables'] = {};
    for (const [key, item] of this.prices.entries()) {
      const isStable =
        key.endsWith('0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48') ||
        key.endsWith('0xaf88d065e77c8cc2239327c5edb3a432268e5831') ||
        key.endsWith('0x6b175474e89094c44da98b954eedeac495271d0f');
      const offset = this.priceTickSeq % 2 === 1 ? 0.0002 : -0.0001;
      const nextPrice = isStable
        ? Number((1 + offset).toFixed(4))
        : Number((item.price * (1 + ratio)).toFixed(4));
      item.price = nextPrice;
      item.time_at = now;

      const tableId = formatChainTableId('token_price', item.chain_id);
      if (!tables[tableId]) {
        tables[tableId] = [];
      }
      tables[tableId].push({
        id: item.token_id,
        time_at: now,
        value: nextPrice,
      });
    }

    const payload: TimeEventPayload = {
      window_start: now - 5,
      window_end: now,
      tables,
    };

    this.emitRawTimeEvent(payload);
    return payload;
  }

  /**
   * 模拟离线期间发生新入账及某币清零，然后主动断开当前 SSE 流，
   * 触发同步组件退避重连并执行快照整批替换。
   */
  simulateDisconnectWithMissedBlock(
    address: string,
    drainTokenKey?: RemoteTokenKey
  ): RemoteUserBlockEvent {
    const userId = address.toLowerCase();
    const ledger = this.ensureLedger(userId);
    const now = this.nowSec();
    const nextHeight = (ledger.chainHeights.eth ?? 22_140_500) + 2;
    ledger.chainHeights.eth = nextHeight;
    ledger.seq += 1;

    const blockId = makeMockBlockId('eth', nextHeight);
    const txId = `0x${ledger.seq.toString(16).padStart(64, 'c')}`;
    const missed: RemoteUserBlockEvent = {
      user_id: userId,
      chain_id: 'eth',
      table_id: 'tx.eth',
      event_id: `${txId}:tx`,
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
      event_data: {
        id: `${txId}:tx`,
        tx_id: txId,
        tx_index: ledger.seq,
        from: '0x28c6c06298d514db089934071355e5743bf21d60',
        to: userId,
        cate_id: 'receive',
        other_addr: '0x28c6c06298d514db089934071355e5743bf21d60',
        is_scam: false,
        tx: {
          from_addr: '0x28c6c06298d514db089934071355e5743bf21d60',
          to_addr: userId,
          name: '',
          status: 1,
          eth_gas_fee: 0.0003,
          usd_gas_fee: 0.9,
          value: 0.1,
          params: [],
        },
        sends: [],
        receives: [
          {
            token_id: 'eth',
            amount: 0.1,
            price: 3000,
            from_addr: '0x28c6c06298d514db089934071355e5743bf21d60',
          },
        ],
      },
    };
    ledger.events.unshift(missed);

    const ethKey = makeKey('eth', 'eth');
    const prevEth = ledger.balances.get(ethKey)?.amount ?? 1.8;
    const nextEth = Number((prevEth + 0.1).toFixed(6));
    ledger.balances.set(ethKey, {
      user_id: userId,
      chain_id: 'eth',
      token_id: 'eth',
      amount: nextEth,
      raw_amount: toMockRawAmount(nextEth, 18),
      block_id: blockId,
      block_height: nextHeight,
      block_timestamp: now,
    });

    if (drainTokenKey) {
      const dk = makeKey(drainTokenKey.chain_id, drainTokenKey.token_id);
      ledger.balances.delete(dk);
    }

    // 主动断开全部活跃流，由同步引擎执行退避重连 + 零漏块重初始化
    for (const sub of Array.from(this.subscriptions.values())) {
      if (!sub.closed && sub.handlers) {
        const handlers = sub.handlers;
        sub.closed = true;
        sub.handlers = null;
        this.subscriptions.delete(sub.id);
        handlers.onStateChange?.('disconnected');
        handlers.onDisconnect?.('模拟网络断线');
      }
    }

    return missed;
  }
}
