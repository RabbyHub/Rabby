import {
  TransactionGroup,
  TransactionHistoryItem,
} from '@/background/service/transactionHistory';
import { maxBy, minBy, sortBy } from 'lodash';

const getGasPrice = (tx: TransactionHistoryItem) => {
  return Number(tx.rawTx.gasPrice || tx.rawTx.maxFeePerGas || 0);
};
export const findMaxGasTx = (txs: TransactionHistoryItem[]) => {
  const list = sortBy(
    txs,
    (tx) =>
      tx.isSubmitFailed && !tx.isWithdrawed ? 2 : tx.isWithdrawed ? 1 : -1,
    (tx) => -getGasPrice(tx)
  );

  return list[0];
};

export const checkIsPendingTxGroup = (txGroup: TransactionGroup) => {
  const maxGasTx = findMaxGasTx(txGroup.txs);

  const isSubmitFailed = txGroup.isSubmitFailed;

  return txGroup.isPending && !isSubmitFailed && !maxGasTx?.isWithdrawed;
};

export const checkIsSubmittedTxGroup = (txGroup: TransactionGroup) => {
  const maxGasTx = findMaxGasTx(txGroup.txs);

  const isSubmitFailed = txGroup.isSubmitFailed;

  return !txGroup.isPending && !isSubmitFailed && !maxGasTx.isWithdrawed;
};

export const getPendingGroupCategory = (pendings: TransactionGroup[]) => {
  const txs = pendings.reduce((res, pending) => {
    return res.concat(pending.txs);
  }, [] as TransactionHistoryItem[]);

  const unbroadcastedTxs = txs.filter(
    (tx) => tx && tx.reqId && !tx.hash && !tx.isSubmitFailed && !tx.isWithdrawed
  ) as (TransactionHistoryItem & { reqId: string })[];

  const broadcastedTxs = txs.filter(
    (tx) => tx && tx.hash && !tx.isSubmitFailed && !tx.isWithdrawed
  ) as (TransactionHistoryItem & { hash: string })[];

  return {
    unbroadcastedTxs,
    broadcastedTxs,
  };
};

/**
 * A tx that the user started rather than a speed-up / cancel: the first tx of
 * a group, or a new tx that reused the nonce of a pending one (e.g. a Swap
 * sent while a Send is pending; see `addTx`).
 */
export const isInitialTx = (
  tx: TransactionHistoryItem,
  txs: TransactionHistoryItem[]
) => !!tx.isReplacement || tx === findFirstTx(txs);

const findFirstTx = (txs: TransactionHistoryItem[]) =>
  minBy(txs, (tx) => tx.createdAt) || txs[0];

const isSameCall = (a: TransactionHistoryItem, b: TransactionHistoryItem) =>
  a.rawTx?.to?.toLowerCase() === b.rawTx?.to?.toLowerCase() &&
  (a.rawTx?.data || '0x') === (b.rawTx?.data || '0x') &&
  Number(a.rawTx?.value || 0) === Number(b.rawTx?.value || 0);

/**
 * The tx the group stands for. Once a tx has landed: the user-started tx it
 * comes from (itself or the one it sped up). Before that: the latest new tx
 * that reused the nonce, or else the first tx. Its rawTx is what a speed-up /
 * cancel resends.
 */
export const findOriginTx = (txs: TransactionHistoryItem[]) => {
  const landed = txs.find(
    (tx) => tx.isCompleted && !tx.isSubmitFailed && !tx.isWithdrawed
  );
  const landedOrigin =
    landed &&
    maxBy(
      txs.filter((tx) => isInitialTx(tx, txs) && isSameCall(tx, landed)),
      (tx) => tx.createdAt
    );
  return (
    landedOrigin ||
    maxBy(
      txs.filter((tx) => tx.isReplacement && !tx.isSubmitFailed),
      (tx) => tx.createdAt
    ) ||
    findFirstTx(txs)
  );
};

/**
 * Hands the group over to `tx`, a new tx that reused the group's nonce: the
 * group then shows it and counts for its feature. The previous owner keeps
 * its own `$ctx`, so `restoreGroupOwner` can hand the group back if it is the
 * one that lands.
 */
export const replaceGroupOwner = (
  group: TransactionGroup,
  tx: TransactionHistoryItem,
  {
    $ctx,
    explain,
    action,
  }: Pick<TransactionGroup, '$ctx' | 'explain' | 'action'>
) => {
  const prevOwner = findOriginTx(group.txs);
  // null, not undefined: it has to survive storage to mark the tx as an owner.
  if (prevOwner && prevOwner.$ctx === undefined) {
    prevOwner.$ctx = group.$ctx ?? null;
  }
  tx.isReplacement = true;
  tx.$ctx = $ctx ?? null;
  group.$ctx = $ctx;
  group.explain = explain;
  group.action = action;
};

/**
 * Once a tx of a replaced group lands, shows the tx it comes from: an older
 * tx can land instead of the one that replaced it.
 */
export const restoreGroupOwner = (group: TransactionGroup) => {
  const owner = findOriginTx(group.txs);
  if (!owner || owner.$ctx === undefined) {
    return;
  }
  group.$ctx = owner.$ctx;
  group.explain = owner.explain;
  group.action = owner.action;
};
