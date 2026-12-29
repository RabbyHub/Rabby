import { formatChainTableId } from '../remote/types';
import type { RemoteTokenKey } from '../remote/types';

/**
 * 固定同步清单（属于 Sync 层固定策略，与用户持仓和 UI 状态完全无关）。
 * 币价只订阅固定主流 Top-100 Token，不随用户持仓或切换地址变化。
 */

export const SUPPORTED_BLOCK_CHAINS = [
  'eth',
  'arb',
  'base',
  'op',
  'matic',
] as const;

export const TOP_100_PRICE_TOKENS: readonly RemoteTokenKey[] = [
  { chain_id: 'eth', token_id: 'eth' },
  {
    chain_id: 'eth',
    token_id: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
  },
  {
    chain_id: 'eth',
    token_id: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  },
  {
    chain_id: 'eth',
    token_id: '0x514910771af9ca656af840dff83e8264ecf986ca',
  },
  {
    chain_id: 'eth',
    token_id: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984',
  },
  {
    chain_id: 'eth',
    token_id: '0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9',
  },
  {
    chain_id: 'eth',
    token_id: '0x6b175474e89094c44da98b954eedeac495271d0f',
  },
  {
    chain_id: 'eth',
    token_id: '0x5a98fcbea516cf06857215779fd812ca3bef1b32',
  },
  {
    chain_id: 'arb',
    token_id: '0x912ce59144191c1204e64559fe8253a0e49e6548',
  },
  {
    chain_id: 'arb',
    token_id: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
  },
  {
    chain_id: 'base',
    token_id: '0x940181a94a35a4569e4529a3cdfb74e38fd98631',
  },
  {
    chain_id: 'base',
    token_id: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
  },
  {
    chain_id: 'op',
    token_id: '0x4200000000000000000000000000000000000042',
  },
  { chain_id: 'matic', token_id: 'matic' },
];

/** 按 token_price.<chain> 分组构造 time 订阅表 */
export const buildFixedTopPriceTables = (
  tokens: readonly RemoteTokenKey[] = TOP_100_PRICE_TOKENS
): Record<string, { ids: string[] }> => {
  const grouped = new Map<string, Set<string>>();
  for (const item of tokens) {
    const tableId = formatChainTableId('token_price', item.chain_id);
    const idSet = grouped.get(tableId) ?? new Set<string>();
    idSet.add(item.token_id.toLowerCase());
    grouped.set(tableId, idSet);
  }
  const tables: Record<string, { ids: string[] }> = {};
  for (const [tableId, idSet] of grouped.entries()) {
    tables[tableId] = { ids: Array.from(idSet).sort() };
  }
  return tables;
};
