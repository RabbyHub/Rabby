import { assertGasAccountSignText } from '@/utils/gasAccount';
import type { TerminalSigningData, TerminalSigningKind } from './registry';

export type InternalSigningModuleOrigin =
  | 'rabby://terminal/perps'
  | 'rabby://terminal/trade'
  | 'rabby://terminal/deposit'
  | 'rabby://terminal/gas-account';

export interface InternalModuleAllowlistContext {
  readonly origin: string;
  readonly accountRef: string;
  readonly chainId: number;
  readonly signingKind: TerminalSigningKind;
  readonly payload: TerminalSigningData['payload'];
}

export type InternalModuleAllowlistResult =
  | { readonly status: 'matched' }
  | { readonly status: 'review'; readonly reason: string }
  | { readonly status: 'deny'; readonly reason: string };

export interface InternalSigningModuleManifest {
  readonly origin: InternalSigningModuleOrigin;
  readonly label: string;
  /**
   * Closed capability set for this module. Any signing kind not listed here
   * is denied with `critical / moduleCapabilityExceeded`.
   * Leave undefined only for unimplemented placeholder modules.
   */
  readonly allowedKinds?: readonly TerminalSigningKind[];
  /**
   * Module-specific allowlist predicate. Matching requests are classified as
   * `decision: 'eligible', riskLevel: 'low', allowlistMatch: 'matched'`
   * (and may execute silently for software wallets).
   * Requests outside this allowlist never execute silently.
   */
  readonly matchAllowlist?: (
    context: InternalModuleAllowlistContext
  ) => InternalModuleAllowlistResult;
}

/**
 * Single auditable manifest of all internal Secure Terminal signing modules.
 *
 * PR / AI review checklist:
 * - Every new internal business module (Swap, Bridge, Send, Perps, Approvals…)
 *   MUST register here with the minimal `allowedKinds` and a concrete
 *   `matchAllowlist` boundary before invoking `internalSigningBridge`.
 * - Diffing this file alone reveals the complete internal signing surface.
 */
export const INTERNAL_SIGNING_MODULES: Readonly<
  Record<InternalSigningModuleOrigin, InternalSigningModuleManifest>
> = {
  'rabby://terminal/perps': {
    origin: 'rabby://terminal/perps',
    label: 'Perps (placeholder)',
  },
  'rabby://terminal/trade': {
    origin: 'rabby://terminal/trade',
    label: 'Trade / Swap / Bridge (placeholder)',
  },
  'rabby://terminal/deposit': {
    origin: 'rabby://terminal/deposit',
    label: 'Deposit (placeholder)',
  },
  'rabby://terminal/gas-account': {
    origin: 'rabby://terminal/gas-account',
    label: 'Gas Account',
    allowedKinds: ['personal_sign', 'eth_sendTransaction'],
    matchAllowlist({ accountRef, signingKind, payload }) {
      if (signingKind === 'personal_sign' && 'message' in payload) {
        try {
          assertGasAccountSignText(payload.message, accountRef);
          return { status: 'matched' };
        } catch {
          return {
            status: 'deny',
            reason: 'invalidGasAccountSignText',
          };
        }
      }
      if (signingKind === 'eth_sendTransaction' && 'to' in payload) {
        if (payload.to) {
          return { status: 'matched' };
        }
        return {
          status: 'review',
          reason: 'unmatchedModuleTarget',
        };
      }
      return { status: 'review', reason: 'unmatchedModuleTarget' };
    },
  },
};

export const REGISTERED_INTERNAL_MODULE_ORIGINS: readonly InternalSigningModuleOrigin[] = Object.keys(
  INTERNAL_SIGNING_MODULES
) as InternalSigningModuleOrigin[];

export function getInternalSigningModule(
  origin: string
): InternalSigningModuleManifest | undefined {
  return (INTERNAL_SIGNING_MODULES as Record<
    string,
    InternalSigningModuleManifest | undefined
  >)[origin];
}
