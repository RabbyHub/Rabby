import { INTERNAL_REQUEST_ORIGIN } from '@/constant';
import type { TransactionGroup } from '@/background/service/transactionHistory';
import { hasTempoNonceKey } from './tempo';
import { findMaxGasTx, findOriginTx } from './tx';

/**
 * The built-in feature a transaction belongs to. It decides two things:
 *
 * - Pre-exec only replays the local pending txs of the same feature: a Swap
 *   pre-exec replays the pending Swap approval in front of it, but never a
 *   pending Send. Dapp transactions replay nothing.
 * - The recommended nonce (`getRecommendNonce`) always follows the local txs
 *   of the same feature. Pending txs of other features and of dapps only count
 *   while they are recent (`RECENT_PENDING_TX_MS`), so a dropped one does not
 *   hold up everything else for good.
 *
 * Every tx of one flow (approve, main tx, retries, the per-tx SignTx
 * fallback) must resolve to the same scope.
 *
 * Entry points whose analytics tags (`ga.category` / `ga.source`) cannot tell
 * the feature apart pass it explicitly as `ga.preExecScope`.
 */
export const PRE_EXEC_SCOPE = {
  Swap: 'swap',
  Bridge: 'bridge',
  SendToken: 'sendToken',
  SendNFT: 'sendNFT',
  Perps: 'perps',
  GasAccount: 'gasAccount',
  Revoke: 'revoke',
  Staking: 'staking',
  DappActions: 'dappActions',
  SmallSwap: 'smallSwap',
  NftTrade: 'nftTrade',
} as const;

export type PreExecScope = (typeof PRE_EXEC_SCOPE)[keyof typeof PRE_EXEC_SCOPE];

/**
 * `ga` of the NFT trade txs (accept offer, listing, cancel listing). Only
 * declares the feature, so a later tx of the same trade queues behind the
 * pending ones before it.
 */
export const NFT_TRADE_GA = { preExecScope: PRE_EXEC_SCOPE.NftTrade };

/** `ga` of a single approval revoke; batch revokes already use `tokenApproval`. */
export const REVOKE_GA = { preExecScope: PRE_EXEC_SCOPE.Revoke };

/**
 * Which local txs a tx follows, for its pre-exec pending list and its
 * recommended nonce (which also follows completed and recent pending txs of
 * any scope, see `getNextLocalNonce`):
 * - `null`: none (dapp txs, built-in txs without a known feature).
 * - `'all'`: every local tx (speed up / cancel; account-wide nonces such as
 *   an EIP-7702 revoke).
 * - a feature: only Rabby's own txs of that same feature.
 */
export type PendingTxScope = PreExecScope | 'all' | null;

const SCOPES = new Set<string>(Object.values(PRE_EXEC_SCOPE));

// `ga.source`, or its flow prefix for multi-step sources such as
// `approvalAndSwap|tokenApproval`.
const SCOPE_BY_SOURCE = new Map<string, PreExecScope>([
  ['swap', PRE_EXEC_SCOPE.Swap],
  ['approvalAndSwap', PRE_EXEC_SCOPE.Swap],
  ['bridge', PRE_EXEC_SCOPE.Bridge],
  ['approvalAndBridge', PRE_EXEC_SCOPE.Bridge],
  ['sendToken', PRE_EXEC_SCOPE.SendToken],
  ['sendNFT', PRE_EXEC_SCOPE.SendNFT],
  ['Perps', PRE_EXEC_SCOPE.Perps],
  ['tokenApproval', PRE_EXEC_SCOPE.Revoke],
  ['Staking', PRE_EXEC_SCOPE.Staking],
]);

// For entry points that only set `ga.category`.
const SCOPE_BY_CATEGORY = new Map<string, PreExecScope>([
  ['Swap', PRE_EXEC_SCOPE.Swap],
  ['Bridge', PRE_EXEC_SCOPE.Bridge],
  ['Perps', PRE_EXEC_SCOPE.Perps],
  ['GasAccount', PRE_EXEC_SCOPE.GasAccount],
  ['Staking', PRE_EXEC_SCOPE.Staking],
  ['DappActions', PRE_EXEC_SCOPE.DappActions],
]);

const readString = (value: unknown) => (typeof value === 'string' ? value : '');

export function resolvePreExecScope(
  ga?: Record<string, unknown> | null
): PreExecScope | null {
  if (!ga || typeof ga !== 'object') {
    return null;
  }

  const explicit = readString(ga.preExecScope);
  if (SCOPES.has(explicit)) {
    return explicit as PreExecScope;
  }

  const source = readString(ga.source);
  const bySource =
    SCOPE_BY_SOURCE.get(source) ?? SCOPE_BY_SOURCE.get(source.split('|')[0]);
  if (bySource) {
    return bySource;
  }

  return SCOPE_BY_CATEGORY.get(readString(ga.category)) ?? null;
}

/**
 * Scope of a tx Rabby builds for itself (MiniSign, `sendTransaction`).
 * Speed up / cancel replay every pending tx below their nonce, as before.
 */
export function resolveInternalPendingScope({
  ga,
  isSpeedUp,
  isCancel,
}: {
  ga?: Record<string, unknown> | null;
  isSpeedUp?: boolean;
  isCancel?: boolean;
}): PendingTxScope {
  if (isSpeedUp || isCancel) {
    return 'all';
  }
  return resolvePreExecScope(ga);
}

/**
 * Scope of a tx signed on the SignTx page.
 *
 * `isSpeedUp` / `isCancel` are stripped from dapp requests
 * (`normalizeTxParams`), so they only come from Rabby's own history page,
 * which sends a dapp tx's speed up / cancel under the dapp's origin.
 * Otherwise only a request Rabby sent for itself may claim a feature: a dapp
 * request's `$ctx` comes from the dapp.
 */
export function resolveSignTxPendingScope({
  origin,
  ga,
  isSpeedUp,
  isCancel,
}: {
  origin?: string;
  ga?: Record<string, unknown> | null;
  isSpeedUp?: boolean;
  isCancel?: boolean;
}): PendingTxScope {
  if (isSpeedUp || isCancel) {
    return 'all';
  }
  // Dapps usually wait for the previous tx to land before sending the next
  // one, so replaying local pending txs only skews their simulation.
  if (origin !== INTERNAL_REQUEST_ORIGIN) {
    return null;
  }
  return resolvePreExecScope(ga);
}

export const isTxGroupInScope = (
  group: Pick<TransactionGroup, 'txs' | '$ctx'>,
  scope: PendingTxScope
) => {
  if (!scope) {
    return false;
  }
  if (scope === 'all') {
    return true;
  }
  // The group's `$ctx` belongs to its origin tx (the first one, or the new
  // tx that reused its nonce); speed-ups / cancels of a dapp tx are sent from
  // Rabby but keep the dapp's `$ctx`.
  return (
    findOriginTx(group.txs)?.site?.origin === INTERNAL_REQUEST_ORIGIN &&
    resolvePreExecScope(group.$ctx?.ga) === scope
  );
};

/**
 * How long a pending tx holds up the txs of other features and dapps. The
 * nonce is shared by the whole account, so a tx has to queue behind one that
 * was just sent, whatever sent it. One still pending after this long may have
 * been dropped, and then only holds up its own feature.
 */
export const RECENT_PENDING_TX_MS = 10 * 60 * 1000;

const isRecentTxGroup = (group: Pick<TransactionGroup, 'txs'>, now: number) =>
  group.txs.some(
    (tx) =>
      !tx.isSubmitFailed &&
      !tx.isWithdrawed &&
      now - tx.createdAt < RECENT_PENDING_TX_MS
  );

type NonceTxGroup = Pick<
  TransactionGroup,
  'chainId' | 'nonce' | 'txs' | '$ctx' | 'isPending' | 'isSubmitFailed'
>;

/**
 * Drops the Tempo txs with a nonce key, which keep a nonce sequence of their
 * own. History groups txs by nonce alone, so a group can mix them with
 * ordinary txs: it then stands for the ordinary ones only, and its state is
 * worked out from them again.
 */
export const omitKeyedNonceTxs = <T extends NonceTxGroup>(groups: T[]): T[] =>
  groups.flatMap((group) => {
    const txs = group.txs.filter((tx) => !hasTempoNonceKey(tx.rawTx));
    if (txs.length === group.txs.length) {
      return [group];
    }
    if (!txs.length) {
      return [];
    }
    const owner = findOriginTx(txs);
    return [
      {
        ...group,
        txs,
        isPending: !txs.some((tx) => tx.isCompleted),
        isSubmitFailed: txs.every((tx) => tx.isSubmitFailed),
        $ctx: owner?.$ctx === undefined ? group.$ctx : owner.$ctx,
      },
    ];
  });

/**
 * The nonce for a new tx of `scope`, at least `chainNonce`. It goes after:
 * - every completed local tx: right after a receipt the RPC may still report
 *   the old count;
 * - every pending tx of the same scope;
 * - the recent pending txs of other scopes, up to the first nonce that has
 *   none (missing, or its tx is not recent): that nonce is used, as queueing
 *   behind a gap or a dropped tx would leave the new one stuck too.
 *
 * Txs that never went out (submit failed, withdrawn) are ignored.
 */
export const getNextLocalNonce = (
  groups: NonceTxGroup[],
  {
    chainId,
    chainNonce,
    scope,
    now = Date.now(),
  }: {
    chainId: number;
    chainNonce: number;
    scope: PendingTxScope;
    now?: number;
  }
) => {
  const sent = groups.filter(
    (group) =>
      group.chainId === chainId &&
      !group.isSubmitFailed &&
      !findMaxGasTx(group.txs)?.isWithdrawed
  );

  let next = chainNonce;
  sent.forEach((group) => {
    if (!group.isPending || isTxGroupInScope(group, scope)) {
      next = Math.max(next, group.nonce + 1);
    }
  });

  const others = sent
    .filter((group) => group.nonce >= next)
    .sort((a, b) => a.nonce - b.nonce);
  for (const group of others) {
    if (group.nonce !== next || !isRecentTxGroup(group, now)) {
      break;
    }
    next = group.nonce + 1;
  }
  return next;
};
