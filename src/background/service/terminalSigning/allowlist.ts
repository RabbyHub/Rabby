import cloneDeep from 'lodash/cloneDeep';
import { REGISTERED_INTERNAL_MODULE_ORIGINS } from './moduleRegistry';
import type { TerminalSigningKind } from './registry';

export interface TerminalContractRule {
  label: string;
  allowedKinds: readonly TerminalSigningKind[];
  allowFastSign?: boolean;
}

export interface TerminalWebsiteRule {
  readonly label: string;
  readonly allowedKinds: readonly TerminalSigningKind[];
  readonly allowedChainIds?: readonly number[];
  readonly contractsByChain?: Record<
    number,
    Record<string, TerminalContractRule>
  >;
  /** Reserved for scoped fast-sign eligibility. Never relaxes agent review. */
  readonly allowFastSign?: boolean;
}

export interface TerminalAllowlistConfig {
  websiteRules: Record<string, TerminalWebsiteRule>;
  policyVersion: number;
  internalModules: readonly string[];
  trustedDappOrigins: readonly string[];
  contractsByChain: Record<number, Record<string, TerminalContractRule>>;
  blockedAddresses: readonly string[];
}

/**
 * Code example for a per-website Guard Mode rule (NOT active by default).
 * Copy verified entries into `DEFAULT_TERMINAL_ALLOWLIST.websiteRules` only
 * when ready to enforce site-specific signing restrictions in production.
 */
export const EXAMPLE_TERMINAL_WEBSITE_RULES: Record<
  string,
  TerminalWebsiteRule
> = {
  'https://app.hyperliquid.xyz': {
    label: 'Hyperliquid',
    allowedKinds: ['eth_signTypedData_v4', 'eth_sendTransaction'],
    allowFastSign: false,
  },
};

export const DEFAULT_TERMINAL_ALLOWLIST: TerminalAllowlistConfig = {
  policyVersion: 6,
  internalModules: [...REGISTERED_INTERNAL_MODULE_ORIGINS],
  trustedDappOrigins: [],
  contractsByChain: {},
  blockedAddresses: [],
  websiteRules: {},
};

export function cloneTerminalAllowlist(
  config: TerminalAllowlistConfig = DEFAULT_TERMINAL_ALLOWLIST
): TerminalAllowlistConfig {
  return cloneDeep(config);
}

export function lookupTerminalContract(
  config: Pick<TerminalAllowlistConfig, 'contractsByChain'>,
  chainId: number,
  address: string,
  kind: TerminalSigningKind
) {
  const rule = config.contractsByChain[chainId]?.[address.toLowerCase()];
  return rule?.allowedKinds.includes(kind) ? rule : undefined;
}

export function isBlockedTarget(
  config: TerminalAllowlistConfig,
  address: string
) {
  return config.blockedAddresses.includes(address.toLowerCase());
}
