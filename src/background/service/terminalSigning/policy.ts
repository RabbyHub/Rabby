import { isBlockedTarget, lookupTerminalContract } from './allowlist';
import type { TerminalAllowlistConfig } from './allowlist';
import { getInternalSigningModule } from './moduleRegistry';
import { isSigningKind, SIGNING_REGISTRY } from './registry';
import type { TerminalPolicyEvaluation, TerminalSigningContext } from './types';

// The policy boundary also accepts unrecognized wire values so it can fail closed.
export interface TerminalPolicyInput extends TerminalSigningContext {
  readonly signingKind?: string;
  readonly payload?: unknown;
  readonly operation?: string;
  readonly action?: string;
}

export function evaluateSigningPolicy(
  input: TerminalPolicyInput,
  allowlist: TerminalAllowlistConfig
): TerminalPolicyEvaluation {
  const result = (
    decision: TerminalPolicyEvaluation['decision'],
    riskLevel: TerminalPolicyEvaluation['riskLevel'],
    reason: string,
    allowlistMatch: TerminalPolicyEvaluation['allowlistMatch'] = 'not_applicable'
  ): TerminalPolicyEvaluation => ({
    decision,
    riskLevel,
    reasons: [reason],
    allowlistMatch,
    policyVersion: allowlist.policyVersion,
  });
  const {
    signingKind: kind,
    scope,
    origin,
    chainId,
    operation,
    action,
  } = input;
  const actions = [operation, action];
  if (input.agentSelfSigning || actions.includes('agentSelfSigning')) {
    return result('unavailable', 'high', 'agentSelf');
  }

  // Batch 1 has no payload. Only its known display operations can reach review.
  const legacy =
    kind === undefined &&
    input.payload === undefined &&
    (operation === 'approveAgent' ||
      operation === 'signTypedData' ||
      operation === 'personalSign' ||
      operation === 'sendTransaction');
  if (!legacy && !isSigningKind(kind)) {
    return result('unavailable', 'high', 'unknownSigningKind');
  }
  if (
    scope === 'external' &&
    isSigningKind(kind) &&
    SIGNING_REGISTRY[kind].scopeConstraint === 'internalOnly'
  ) {
    return result('deny', 'critical', 'externalScopeForbidden');
  }
  if (scope === 'internal' && !allowlist.internalModules.includes(origin)) {
    return result('deny', 'critical', 'untrustedInternalModule');
  }
  if (scope !== 'external' && scope !== 'internal') {
    return result('deny', 'critical', 'invalidScope');
  }

  const grant =
    actions.includes('approveAgent') ||
    actions.includes('approve_agent') ||
    kind === 'approve_agent';
  if (!isSigningKind(kind)) {
    return grant
      ? result('review', 'high', 'agentGrant')
      : result('review', 'medium', 'verifyIntent');
  }
  const spec = SIGNING_REGISTRY[kind];
  const inspected = spec.inspect(input.payload);
  if (!inspected || inspected.payload.chainId !== chainId) {
    return result('unavailable', 'high', 'invalidPayload');
  }

  const { target, fastSignCapable } = inspected;
  if (
    Object.values(target).some(
      (address) => address && isBlockedTarget(allowlist, address)
    )
  ) {
    return result('deny', 'critical', 'blockedTarget', 'blocked');
  }

  // Enforce per-module closed signing capability boundary before any review/allowlist.
  const moduleManifest =
    scope === 'internal' ? getInternalSigningModule(origin) : undefined;
  if (
    moduleManifest?.allowedKinds &&
    !moduleManifest.allowedKinds.includes(kind)
  ) {
    return result('deny', 'critical', 'moduleCapabilityExceeded');
  }

  if (grant) return result('review', 'high', 'agentGrant');
  if (kind === 'eip7702_authorization')
    return result('review', 'high', 'delegationRisk');

  // Module-registered allowlist: requests inside a module's declared boundary
  // are classified as low-risk eligible (and may execute silently).
  if (moduleManifest?.matchAllowlist) {
    const moduleCheck = moduleManifest.matchAllowlist({
      origin,
      accountRef: input.accountRef,
      chainId,
      signingKind: kind,
      payload: inspected.payload,
    });
    if (moduleCheck.status === 'deny') {
      return result('deny', 'critical', moduleCheck.reason, 'blocked');
    }
    if (moduleCheck.status === 'matched') {
      return result('eligible', 'low', 'moduleAllowlisted', 'matched');
    }
    return result(
      'review',
      spec.defaultRiskLevel,
      moduleCheck.reason,
      'unmatched'
    );
  }

  // A known token must never vouch for an unknown spender.
  const address = target.spender ?? target.contractAddress;
  if (!address) return result('review', spec.defaultRiskLevel, 'verifyIntent');
  const rule = lookupTerminalContract(allowlist, chainId, address, kind);
  if (!rule)
    return result(
      'review',
      spec.defaultRiskLevel,
      'unmatchedTarget',
      'unmatched'
    );

  const trusted =
    scope === 'internal' || allowlist.trustedDappOrigins.includes(origin);
  if (trusted && fastSignCapable && rule.allowFastSign === true) {
    return result('eligible', 'low', 'allowlistedTarget', 'matched');
  }
  return result('review', spec.defaultRiskLevel, 'verifyIntent', 'matched');
}
