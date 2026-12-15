import { INTERNAL_REQUEST_ORIGIN } from '@/constant';
import type { TransactionGroup } from '@/background/service/transactionHistory';

/**
 * The built-in feature a transaction belongs to. Pre-exec only replays the
 * local pending transactions of the same feature: a Swap pre-exec replays the
 * pending Swap approval in front of it, but never a pending Send. Dapp
 * transactions replay nothing.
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
} as const;

export type PreExecScope = typeof PRE_EXEC_SCOPE[keyof typeof PRE_EXEC_SCOPE];

/**
 * Which local pending txs a pre-exec replays:
 * - `null`: none (dapp txs, built-in txs without a known feature).
 * - `'all'`: every local pending tx (speed up / cancel).
 * - a feature: only Rabby's own pending txs of that same feature.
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

export const isPendingTxInScope = (
  group: Pick<TransactionGroup, 'txs' | '$ctx'>,
  scope: PendingTxScope
) => {
  if (!scope) {
    return false;
  }
  if (scope === 'all') {
    return true;
  }
  // The first tx of a group is the original one; speed-ups / cancels of a
  // dapp tx are sent from Rabby but keep the dapp's `$ctx`.
  return (
    group.txs[0]?.site?.origin === INTERNAL_REQUEST_ORIGIN &&
    resolvePreExecScope(group.$ctx?.ga) === scope
  );
};
