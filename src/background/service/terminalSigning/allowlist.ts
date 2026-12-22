import type { TerminalSigningKind } from './registry';

export interface TerminalContractRule {
  label: string;
  allowedKinds: readonly TerminalSigningKind[];
  allowFastSign?: boolean;
}

export interface TerminalAllowlistConfig {
  policyVersion: number;
  internalModules: readonly string[];
  trustedDappOrigins: readonly string[];
  contractsByChain: Record<number, Record<string, TerminalContractRule>>;
  blockedAddresses: readonly string[];
}

// Synthetic targets only. No production contracts are approved here.
export const DEFAULT_TERMINAL_ALLOWLIST: TerminalAllowlistConfig = {
  policyVersion: 1,
  internalModules: [
    'rabby://terminal/perps',
    'rabby://terminal/trade',
    'rabby://terminal/deposit',
    'rabby://terminal/gas-account',
  ],
  trustedDappOrigins: [
    'https://app.uniswap.org',
    'https://app.hyperliquid.xyz',
  ],
  contractsByChain: {
    1: {
      '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa': {
        label: 'Synthetic router',
        allowedKinds: ['eth_sendTransaction', 'erc20_approve'],
        allowFastSign: true,
      },
      '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb': {
        label: 'Synthetic verifier',
        allowedKinds: ['eth_signTypedData_v4'],
      },
    },
  },
  blockedAddresses: ['0xdddddddddddddddddddddddddddddddddddddddd'],
};

export function cloneTerminalAllowlist(
  config: TerminalAllowlistConfig = DEFAULT_TERMINAL_ALLOWLIST
): TerminalAllowlistConfig {
  return {
    policyVersion: config.policyVersion,
    internalModules: [...config.internalModules],
    trustedDappOrigins: [...config.trustedDappOrigins],
    blockedAddresses: [...config.blockedAddresses],
    contractsByChain: Object.fromEntries(
      Object.entries(config.contractsByChain).map(([chain, contracts]) => [
        chain,
        Object.fromEntries(
          Object.entries(contracts).map(([address, rule]) => [
            address,
            { ...rule, allowedKinds: [...rule.allowedKinds] },
          ])
        ),
      ])
    ),
  };
}

export function lookupTerminalContract(
  config: TerminalAllowlistConfig,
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
