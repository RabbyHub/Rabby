import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { isHiddenByScamFilter, judgeIsSmallUsdTx } from '@/utils/history';
import { matchesHistoryToken } from '../../../assets-engine/state/balanceDiagnostics';
import { makeTokenKey } from '../../storage/schema';
import type {
  StorageReadStore,
  TokenPriceRow,
  TokenProfileRow,
  UserBlockEventRow,
} from '../../storage/schema';
import type { GetTxHistoryParams, GetTxHistoryResult } from '../types';

/**
 * 交易历史域纯计算接口（零 React / 零 Redux / 零 i18n）。
 * 规则：
 * 1. 同一 (chain_id, tx_id) 下若 tx.<chain> 已有 sends/receives，以其为准防双算；
 * 2. 仅当缺 tx.<chain> 或其流为空时，才由 token_transfer.<chain> 按 event_id 去重合成；
 * 3. JOIN token_profile 并计算 is_small_tx 后再执行诈骗过滤，且不订阅高频 token_price。
 */

interface RawLeg {
  token_id?: string;
  amount?: number;
  to_addr?: string;
  from_addr?: string;
  price?: number;
}

interface RawApprove {
  spender?: string;
  token_id?: string;
  value?: number;
}

interface RawTxMeta {
  from_addr?: string;
  to_addr?: string;
  name?: string;
  status?: number;
  eth_gas_fee?: number;
  usd_gas_fee?: number;
  value?: number;
  params?: unknown[];
  message?: string | null;
}

const buildTokenSnapshot = (
  chainId: string,
  tokenId: string,
  legPrice: number | undefined,
  profiles: Map<string, TokenProfileRow>,
  prices: Map<string, TokenPriceRow>
): TokenItem => {
  const chain = chainId.toLowerCase();
  const id = tokenId.toLowerCase();
  const key = makeTokenKey(chain, id);
  const profile = profiles.get(key);
  const priceRow = prices.get(key);
  const fallbackSymbol =
    id === chain ? chain.toUpperCase() : `${id.slice(0, 6)}...`;
  const price =
    typeof legPrice === 'number' && Number.isFinite(legPrice)
      ? legPrice
      : priceRow?.price ?? 0;

  return {
    id,
    chain,
    name: profile?.name ?? fallbackSymbol,
    symbol: profile?.symbol ?? fallbackSymbol,
    display_symbol: profile?.symbol ?? fallbackSymbol,
    optimized_symbol: profile?.symbol ?? fallbackSymbol,
    decimals: profile?.decimals ?? 18,
    logo_url: profile?.logo ?? '',
    protocol_id: profile?.protocol_id ?? '',
    price,
    price_24h_change: null,
    is_verified: profile?.is_verified ?? false,
    is_core: profile?.is_core ?? false,
    is_suspicious: profile?.is_suspicious ?? false,
    is_wallet: true,
    time_at: 0,
    amount: 0,
  };
};

const isTxTable = (tableId: string): boolean =>
  tableId === 'tx' || tableId.startsWith('tx.');

const isTransferTable = (tableId: string): boolean =>
  tableId === 'token_transfer' || tableId.startsWith('token_transfer.');

/** 将同一 (chain_id, tx_id) 下的多条区块事件安全聚合为 1 条 TxHistoryItemRow */
const aggregateTxGroup = (
  ownerAddress: string,
  events: UserBlockEventRow[],
  profiles: Map<string, TokenProfileRow>,
  prices: Map<string, TokenPriceRow>
): TxHistoryItemRow => {
  const ordered = [...events].sort((a, b) =>
    a.event_id.localeCompare(b.event_id)
  );
  const txRows = ordered.filter((e) => isTxTable(e.table_id));
  const transferRows = ordered.filter((e) => isTransferTable(e.table_id));
  const otherRows = ordered.filter(
    (e) => !isTxTable(e.table_id) && !isTransferTable(e.table_id)
  );
  const primary = txRows[0] ?? ordered[0];
  const chainId = primary.chain_id;
  const txId = primary.tx_id || primary.event_id;

  let cateId: string | null = null;
  let projectId: string | null = null;
  let projectName = '';
  let otherAddr = '';
  let isScam = false;
  let txIndex = 0;
  let txMeta: RawTxMeta | null = null;
  let tokenApprove: RawApprove | null = null;

  const sends: TxHistoryItemRow['sends'] = [];
  const receives: TxHistoryItemRow['receives'] = [];

  // 第一步：优先从 tx.<chain>（及其他非 transfer 事件行）提取权威元数据与收发流
  for (const ev of [...txRows, ...otherRows]) {
    const data = ev.event_data || {};
    if (!cateId && typeof data.cate_id === 'string' && data.cate_id) {
      cateId = data.cate_id;
    }
    if (!projectId && typeof data.project_id === 'string' && data.project_id) {
      projectId = data.project_id;
    }
    if (
      !projectName &&
      typeof data.project_name === 'string' &&
      data.project_name
    ) {
      projectName = data.project_name;
    }
    if (!otherAddr && typeof data.other_addr === 'string' && data.other_addr) {
      otherAddr = data.other_addr;
    }
    if (data.is_scam === true) {
      isScam = true;
    }
    if (!txIndex && typeof data.tx_index === 'number') {
      txIndex = data.tx_index;
    }
    if (!txMeta && data.tx && typeof data.tx === 'object') {
      txMeta = data.tx as RawTxMeta;
    }
    if (
      !tokenApprove &&
      data.token_approve &&
      typeof data.token_approve === 'object'
    ) {
      tokenApprove = data.token_approve as RawApprove;
    }

    if (Array.isArray(data.sends)) {
      for (const leg of data.sends as RawLeg[]) {
        if (!leg || typeof leg.token_id !== 'string') continue;
        const token = buildTokenSnapshot(
          chainId,
          leg.token_id,
          leg.price,
          profiles,
          prices
        );
        sends.push({
          amount: Number(leg.amount) || 0,
          to_addr: leg.to_addr || otherAddr || '',
          token_id: leg.token_id.toLowerCase(),
          price: token.price,
          token,
        });
      }
    }

    if (Array.isArray(data.receives)) {
      for (const leg of data.receives as RawLeg[]) {
        if (!leg || typeof leg.token_id !== 'string') continue;
        const token = buildTokenSnapshot(
          chainId,
          leg.token_id,
          leg.price,
          profiles,
          prices
        );
        receives.push({
          amount: Number(leg.amount) || 0,
          from_addr: leg.from_addr || otherAddr || '',
          token_id: leg.token_id.toLowerCase(),
          price: token.price,
          token,
        });
      }
    }
  }

  // 第二步：仅当 tx.<chain> 未提供任何收发流时，才由 token_transfer.<chain> 按 event_id 去重合成
  if (sends.length === 0 && receives.length === 0 && transferRows.length > 0) {
    const seenEventIds = new Set<string>();
    for (const ev of transferRows) {
      if (seenEventIds.has(ev.event_id)) {
        continue;
      }
      seenEventIds.add(ev.event_id);
      const data = ev.event_data || {};
      const tokenId =
        typeof data.token_id === 'string' ? data.token_id.toLowerCase() : '';
      const amount = Number(data.amount) || 0;
      const from = typeof data.from === 'string' ? data.from.toLowerCase() : '';
      const to = typeof data.to === 'string' ? data.to.toLowerCase() : '';
      const legPrice = typeof data.price === 'number' ? data.price : undefined;
      if (data.is_scam === true) {
        isScam = true;
      }
      if (!txIndex && typeof data.tx_index === 'number') {
        txIndex = data.tx_index;
      }
      if (!tokenId) {
        continue;
      }
      const token = buildTokenSnapshot(
        chainId,
        tokenId,
        legPrice,
        profiles,
        prices
      );
      if (from === ownerAddress && to === ownerAddress) {
        // 自转仅记为 send，避免同时进入 sends/receives 被误判成 swap
        sends.push({
          amount,
          to_addr: to,
          token_id: tokenId,
          price: token.price,
          token,
        });
        if (!otherAddr && to) {
          otherAddr = to;
        }
      } else {
        if (from === ownerAddress) {
          sends.push({
            amount,
            to_addr: to,
            token_id: tokenId,
            price: token.price,
            token,
          });
          if (!otherAddr && to) {
            otherAddr = to;
          }
        }
        if (to === ownerAddress) {
          receives.push({
            amount,
            from_addr: from,
            token_id: tokenId,
            price: token.price,
            token,
          });
          if (!otherAddr && from) {
            otherAddr = from;
          }
        }
      }
    }

    if (!cateId) {
      if (sends.length > 0 && receives.length > 0) {
        cateId = 'swap';
      } else if (receives.length > 0) {
        cateId = 'receive';
      } else if (sends.length > 0) {
        cateId = 'send';
      }
    }
  }

  const approveToken =
    tokenApprove && typeof tokenApprove.token_id === 'string'
      ? buildTokenSnapshot(
          chainId,
          tokenApprove.token_id,
          undefined,
          profiles,
          prices
        )
      : undefined;

  // 兜底非空 from_addr，避免 judgeIsSmallUsdTx 中 from_addr.toLowerCase() 空指针抛错
  const normalizedTx: TxHistoryItemRow['tx'] = txMeta
    ? {
        from_addr: txMeta.from_addr || '',
        to_addr: txMeta.to_addr || otherAddr || '',
        name: txMeta.name || '',
        status: txMeta.status === 0 ? 0 : 1,
        eth_gas_fee: Number(txMeta.eth_gas_fee) || 0,
        usd_gas_fee: Number(txMeta.usd_gas_fee) || 0,
        value: Number(txMeta.value) || 0,
        params: Array.isArray(txMeta.params) ? txMeta.params : [],
        message: txMeta.message ?? null,
      }
    : {
        // 无 tx.<chain> 元数据时严禁拿不可信 transfer.from 充当 tx.from_addr，防止绕过诈骗过滤
        from_addr: '',
        to_addr: sends[0]?.to_addr || ownerAddress,
        name: '',
        status: 1,
        eth_gas_fee: 0,
        usd_gas_fee: 0,
        value: 0,
        params: [],
        message: null,
      };

  const row: TxHistoryItemRow = {
    _id: `${ownerAddress}-${chainId}-${txId}`,
    _updated_at: primary.block_timestamp * 1000,
    owner_addr: ownerAddress,
    id: txId,
    chain: chainId,
    cate_id: cateId,
    debt_liquidated: null,
    project_id: projectId,
    other_addr: otherAddr || normalizedTx.to_addr || '',
    time_at: primary.block_timestamp,
    idx: txIndex,
    is_scam: isScam,
    sends,
    receives,
    token_approve:
      tokenApprove && typeof tokenApprove.token_id === 'string'
        ? {
            spender: tokenApprove.spender || otherAddr || '',
            token_id: tokenApprove.token_id.toLowerCase(),
            value: Number(tokenApprove.value) || 0,
          }
        : null,
    approve_token: approveToken,
    project_item: projectId
      ? {
          id: projectId,
          name: projectName || projectId,
          chain: chainId,
          logo_url: '',
        }
      : undefined,
    tx: normalizedTx,
  };

  row.is_small_tx = judgeIsSmallUsdTx(row);
  return row;
};

/** 从历史事件行提取需要 JOIN 的币种键，避免全表扫描 token_profile/token_price */
const collectHistoryTokenKeys = (
  events: UserBlockEventRow[]
): Array<{ chain_id: string; token_id: string }> => {
  const map = new Map<string, { chain_id: string; token_id: string }>();
  const push = (chainId: string, rawTokenId: unknown) => {
    if (typeof rawTokenId === 'string' && rawTokenId.trim()) {
      const c = chainId.toLowerCase();
      const t = rawTokenId.trim().toLowerCase();
      map.set(makeTokenKey(c, t), { chain_id: c, token_id: t });
    }
  };
  for (const ev of events) {
    const data = ev.event_data || {};
    push(ev.chain_id, data.token_id);
    if (Array.isArray(data.sends)) {
      for (const leg of data.sends as RawLeg[]) {
        push(ev.chain_id, leg?.token_id);
      }
    }
    if (Array.isArray(data.receives)) {
      for (const leg of data.receives as RawLeg[]) {
        push(ev.chain_id, leg?.token_id);
      }
    }
    if (data.token_approve && typeof data.token_approve === 'object') {
      push(ev.chain_id, (data.token_approve as RawApprove).token_id);
    }
  }
  return Array.from(map.values());
};

/** 业务接口：getTxHistory（按 tx_id 聚合去重 + 算 is_small_tx + 单币与诈骗过滤） */
export const computeTxHistory = async (
  store: StorageReadStore,
  params: GetTxHistoryParams
): Promise<GetTxHistoryResult> => {
  const address = params.address.toLowerCase();
  const chainId = params.chainId?.toLowerCase();
  const tokenId = params.tokenId?.toLowerCase();
  const filterScam = params.filterScam ?? true;
  const limit = params.limit ?? 120;

  const rawEvents = await store.queryUserBlockEvents(address, { chainId });
  if (!rawEvents.length) {
    return { history: [] };
  }

  const referencedKeys = collectHistoryTokenKeys(rawEvents);
  const [profiles, prices] =
    referencedKeys.length > 0
      ? await Promise.all([
          store.queryTokenProfiles(referencedKeys),
          store.queryTokenPrices(referencedKeys),
        ])
      : [new Map<string, TokenProfileRow>(), new Map<string, TokenPriceRow>()];

  const groups = new Map<string, UserBlockEventRow[]>();
  for (const ev of rawEvents) {
    const groupKey = `${ev.chain_id}:${ev.tx_id || ev.event_id}`;
    const list = groups.get(groupKey);
    if (list) {
      list.push(ev);
    } else {
      groups.set(groupKey, [ev]);
    }
  }

  const aggregated: TxHistoryItemRow[] = [];
  for (const groupEvents of groups.values()) {
    aggregated.push(aggregateTxGroup(address, groupEvents, profiles, prices));
  }

  aggregated.sort((a, b) => {
    if (b.time_at !== a.time_at) {
      return b.time_at - a.time_at;
    }
    return (b.idx ?? 0) - (a.idx ?? 0);
  });

  const trustedSet =
    params.trustedSigners && params.trustedSigners.length > 0
      ? new Set(params.trustedSigners.map((a) => a.toLowerCase()))
      : undefined;

  const filtered = aggregated.filter((item) => {
    if (tokenId && !matchesHistoryToken(item, tokenId)) {
      return false;
    }
    if (filterScam && isHiddenByScamFilter(item, trustedSet)) {
      return false;
    }
    return true;
  });

  return {
    history: limit > 0 ? filtered.slice(0, limit) : filtered,
  };
};
