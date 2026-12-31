import type {
  BridgeHistory,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { BridgeTxHistoryItem } from '@/background/service/transactionHistory';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { findLocalBridgeTx } from '@/ui/views/Bridge/utils/historyRefresh';
import { resolveBridgeHistoryScene } from '@/ui/views/Bridge/utils/historyStatus';
import { mergeBridgeSourceStatus } from '@/ui/views/Bridge/utils/remoteFromTx';
import {
  historyTxKey,
  mergeHistoryWithBridge,
} from '@/ui/views/History/utils/mergeBridgeHistory';
import type { HistoryListRow } from '@/ui/views/History/utils/mergeBridgeHistory';
import { readHistoryTokenSymbol } from './historyFormatters';

export type TerminalHistoryTxRow = {
  kind: 'tx';
  key: string;
  item: TxHistoryItemRow;
};

export type TerminalHistoryBridgeRow = {
  kind: 'bridge';
  key: string;
  item: BridgeHistory;
  local?: BridgeTxHistoryItem;
  anchorKey: string;
  /** 目标链到账交易已加载时为到账时间，否则 undefined（回退源链/创建时间） */
  displayTime?: number;
  /** 当前列表里被替换掉的锚点交易（可能是 to_tx 也可能是 from_tx） */
  anchorTx?: TxHistoryItemRow;
  /** 源链原始交易（从全链历史匹配，用于发起地址、Gas 兜底与 Security review） */
  sourceTx?: TxHistoryItemRow;
};

export type TerminalHistoryRow =
  | TerminalHistoryTxRow
  | TerminalHistoryBridgeRow;

export type BridgeStatusKind = 'completed' | 'pending' | 'refunded' | 'failed';

export interface BridgeDisplayPresentation {
  merged: BridgeHistory;
  statusKind: BridgeStatusKind;
  isFailed: boolean;
  timestampSec: number;
  fromChainId: string;
  toChainId: string;
  payToken?: TokenItem;
  payAmount: number;
  paySymbol: string;
  hasSent: boolean;
  receiveToken?: TokenItem;
  receiveAmount: number;
  receiveSymbol: string;
  receiveApprox: boolean;
  hasReceived: boolean;
  fromTxId: string;
  toTxId: string;
  initiatorAddr: string;
  gasFee?: {
    amount: number;
    usdFee: number;
    symbol: string;
  };
  reviewTarget: {
    chain: string;
    txId: string;
  } | null;
}

/**
 * 复用 Popup 的 `mergeHistoryWithBridge` 对当前历史列表执行 Bridge 源链替换与跨链合并，
 * 并附带原始锚点/源链交易引用与本地跨链状态，供列表、详情弹窗与审核页消费。
 */
export const buildTerminalHistoryRows = (
  items: TxHistoryItemRow[],
  bridges: BridgeHistory[],
  allItems: TxHistoryItemRow[] = items,
  locals: BridgeTxHistoryItem[] = []
): {
  rows: TerminalHistoryRow[];
  rawRows: HistoryListRow<TxHistoryItemRow>[];
} => {
  const rawRows = mergeHistoryWithBridge(items, bridges);
  const txByKey = new Map<string, TxHistoryItemRow>();
  for (const tx of allItems) {
    txByKey.set(historyTxKey(tx.chain, tx.id), tx);
  }
  for (const tx of items) {
    txByKey.set(historyTxKey(tx.chain, tx.id), tx);
  }

  const rows: TerminalHistoryRow[] = rawRows.map((row) => {
    if (row.kind === 'tx') {
      return row;
    }
    const fromId = row.item.from_tx?.tx_id;
    const fromKey = fromId
      ? historyTxKey(row.item.from_token?.chain, fromId)
      : '';
    return {
      kind: 'bridge',
      key: row.key,
      item: row.item,
      local: findLocalBridgeTx(locals, fromId),
      anchorKey: row.anchorKey,
      displayTime: row.displayTime,
      anchorTx: txByKey.get(row.anchorKey),
      sourceTx: fromKey ? txByKey.get(fromKey) : undefined,
    };
  });

  return { rows, rawRows };
};

export const getHistoryRowTimestamp = (row: TerminalHistoryRow): number => {
  if (row.kind === 'tx') {
    return row.item.time_at;
  }
  return (
    row.displayTime ??
    row.item.from_tx?.time_at ??
    row.item.create_at ??
    row.anchorTx?.time_at ??
    0
  );
};

/**
 * 统一解析 Bridge 行的展示状态、时间、双边链与代币收支，
 * 确保 HistoryCard 列表行与 TxDetailDialog 弹窗口径完全一致。
 */
export const getBridgeDisplayPresentation = (
  row: TerminalHistoryBridgeRow,
  fallbackInitiatorAddr = ''
): BridgeDisplayPresentation => {
  const merged = mergeBridgeSourceStatus(row.item, row.local);
  const scene = resolveBridgeHistoryScene(merged, row.local);

  let statusKind: BridgeStatusKind;
  if (scene === 'succeeded') {
    statusKind = 'completed';
  } else if (
    scene === 'sourcePending' ||
    scene === 'destCountdown' ||
    scene === 'destStillBridging' ||
    scene === 'destDelayed'
  ) {
    statusKind = 'pending';
  } else if (scene === 'refundOriginal' || scene === 'refundOther') {
    statusKind = 'refunded';
  } else {
    statusKind = 'failed';
  }

  const isSourceFailed = scene === 'sourceFailed';
  const isFailed = statusKind === 'failed';
  const isPending = statusKind === 'pending';

  const fromChainId =
    merged.from_token?.chain ||
    merged.from_tx?.chain_id ||
    row.sourceTx?.chain ||
    '';
  const toChainId =
    (merged.to_actual_token?.chain && statusKind !== 'refunded'
      ? merged.to_actual_token.chain
      : merged.to_token?.chain) ||
    merged.to_actual_token?.chain ||
    '';

  const payToken = merged.from_token;
  const payAmount =
    merged.actual?.pay_token_amount || merged.quote?.pay_token_amount || 0;
  const paySymbol = readHistoryTokenSymbol(payToken, payToken?.id || '');
  const hasSent = !isSourceFailed && Boolean(payToken?.id) && payAmount > 0;

  const receiveToken = isPending
    ? merged.to_token
    : merged.to_actual_token?.id
    ? merged.to_actual_token
    : row.local?.actualToToken?.id
    ? row.local.actualToToken
    : merged.to_token;

  const receiveAmount = isPending
    ? merged.quote?.receive_token_amount || 0
    : merged.actual?.receive_token_amount ||
      row.local?.actualToAmount ||
      (statusKind === 'completed'
        ? merged.quote?.receive_token_amount || 0
        : 0);

  const receiveSymbol = readHistoryTokenSymbol(
    receiveToken,
    receiveToken?.id || ''
  );
  const receiveApprox = isPending;
  const hasReceived =
    Boolean(receiveToken?.id) &&
    receiveAmount > 0 &&
    (statusKind === 'completed' ||
      statusKind === 'pending' ||
      statusKind === 'refunded');

  const fromTxId =
    merged.from_tx?.tx_id ||
    row.local?.acceleratedHash ||
    row.local?.hash ||
    row.sourceTx?.id ||
    '';
  const toTxId =
    merged.to_tx?.tx_id ||
    row.local?.toTxId ||
    (row.anchorTx && row.anchorTx.id.toLowerCase() !== fromTxId.toLowerCase()
      ? row.anchorTx.id
      : '');

  const initiatorAddr =
    row.sourceTx?.tx?.from_addr ||
    row.anchorTx?.tx?.from_addr ||
    fallbackInitiatorAddr;

  let gasFee: BridgeDisplayPresentation['gasFee'];
  const remoteGasAmount = Number(merged.from_gas?.gas_amount ?? 0);
  if (Number.isFinite(remoteGasAmount) && remoteGasAmount > 0) {
    gasFee = {
      amount: remoteGasAmount,
      usdFee: Number(merged.from_gas?.usd_gas_fee ?? 0),
      symbol: readHistoryTokenSymbol(merged.from_gas?.native_token),
    };
  } else {
    const localGasAmount = Number(row.sourceTx?.tx?.eth_gas_fee ?? 0);
    if (Number.isFinite(localGasAmount) && localGasAmount > 0) {
      gasFee = {
        amount: localGasAmount,
        usdFee: Number(row.sourceTx?.tx?.usd_gas_fee ?? 0),
        symbol: '',
      };
    }
  }

  const reviewTarget =
    fromChainId && fromTxId
      ? { chain: fromChainId, txId: fromTxId }
      : row.anchorTx
      ? { chain: row.anchorTx.chain, txId: row.anchorTx.id }
      : null;

  return {
    merged,
    statusKind,
    isFailed,
    timestampSec: getHistoryRowTimestamp(row),
    fromChainId,
    toChainId,
    payToken,
    payAmount,
    paySymbol,
    hasSent,
    receiveToken,
    receiveAmount,
    receiveSymbol,
    receiveApprox,
    hasReceived,
    fromTxId,
    toTxId,
    initiatorAddr,
    gasFee,
    reviewTarget,
  };
};
