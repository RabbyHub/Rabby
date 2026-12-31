import isEqual from 'lodash/isEqual';
import { z } from 'zod';
import {
  cloneTerminalAllowlist,
  DEFAULT_TERMINAL_ALLOWLIST,
} from './allowlist';
import type {
  TerminalAllowlistConfig,
  TerminalContractRule,
} from './allowlist';
import { isSigningKind, SIGNING_REGISTRY } from './registry';
import type { TerminalSigningKind } from './registry';

const STORAGE_KEY = 'terminal_signing_allowlist_v1';

export interface TerminalAllowlistStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const positiveInt = z.int().positive();
const chainKey = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine((key) => Number.isSafeInteger(Number(key)));
const address = z
  .string()
  .toLowerCase()
  .regex(
    /^0x[0-9a-f]{40}$/,
    'Enter an address with 0x followed by 40 hexadecimal digits.'
  );
const unique = (values: string[]) => new Set(values).size === values.length;
const contractRule = z
  .strictObject({
    label: z.string().trim().min(1, 'Enter a contract label.').max(128),
    allowedKinds: z
      .array(z.custom<TerminalSigningKind>(isSigningKind))
      .min(1, 'Select at least one signing kind.')
      .refine(unique),
    allowFastSign: z.boolean().optional(),
  })
  .refine(
    ({ allowedKinds, allowFastSign }) =>
      !allowFastSign ||
      allowedKinds.every(
        (kind) =>
          kind !== 'approve_agent' && SIGNING_REGISTRY[kind].fastSignCapable
      ),
    'Fast signing is unavailable for the selected signing kinds.'
  );

// Check for case collisions before normalizing keys so one rule cannot replace another.
const contracts = z
  .record(z.string().regex(/^0x[0-9a-f]{40}$/i), contractRule)
  .refine((rules) => unique(Object.keys(rules).map((key) => key.toLowerCase())))
  .transform((rules) =>
    Object.fromEntries(
      Object.entries(rules).map(([key, rule]) => [key.toLowerCase(), rule])
    )
  );

// Local settings may narrow trust, but cannot introduce new callers.
const trustedSubset = (defaults: readonly string[]) =>
  z
    .array(z.string().refine((value) => defaults.includes(value)))
    .refine(unique);

const configSchema = z.strictObject({
  policyVersion: positiveInt.min(DEFAULT_TERMINAL_ALLOWLIST.policyVersion),
  // Only exact copies of compiled rules may cross the storage/UI boundary.
  websiteRules: z.record(z.string(), z.unknown()).transform((rules, ctx) => {
    const defaults = cloneTerminalAllowlist().websiteRules;
    for (const [origin, rule] of Object.entries(rules)) {
      if (
        !Object.prototype.hasOwnProperty.call(defaults, origin) ||
        !isEqual(rule, defaults[origin])
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Website policies are read-only.',
        });
        return z.NEVER;
      }
    }
    return Object.fromEntries(
      Object.keys(rules).map((origin) => [origin, defaults[origin]])
    );
  }),
  internalModules: trustedSubset(DEFAULT_TERMINAL_ALLOWLIST.internalModules),
  trustedDappOrigins: trustedSubset(
    DEFAULT_TERMINAL_ALLOWLIST.trustedDappOrigins
  ),
  contractsByChain: z.record(chainKey, contracts),
  blockedAddresses: z.array(address).refine(unique),
});

export function validateTerminalAllowlistConfig(
  value: unknown
): TerminalAllowlistConfig {
  return configSchema.parse(value);
}

// A wallet edit may update blocks, but removing a site would turn its
// hard denials into manual review. Only code changes can change that scope.
export function prepareTerminalAllowlistUpdate(
  current: TerminalAllowlistConfig,
  value: unknown
) {
  const next = validateTerminalAllowlistConfig(value);
  if (!isEqual(current.websiteRules, next.websiteRules))
    throw new Error('Website policies are read-only.');
  next.policyVersion = positiveInt.parse(
    Math.max(current.policyVersion + 1, next.policyVersion)
  );
  return next;
}

const LEGACY_DEFAULT_INTERNAL_MODULES = [
  'rabby://terminal/perps',
  'rabby://terminal/trade',
  'rabby://terminal/deposit',
] as const;

export async function loadTerminalAllowlist(
  storage?: TerminalAllowlistStorage
): Promise<TerminalAllowlistConfig> {
  try {
    const items = await (storage ?? chrome.storage.local).get(STORAGE_KEY);
    // Preserve user blocks and narrowed trust when migrating v3–v5 manifests.
    const stored = items[STORAGE_KEY];
    const config = validateTerminalAllowlistConfig(
      stored &&
        typeof stored === 'object' &&
        'policyVersion' in stored &&
        (stored.policyVersion === 3 ||
          stored.policyVersion === 4 ||
          stored.policyVersion === 5)
        ? { ...stored, policyVersion: DEFAULT_TERMINAL_ALLOWLIST.policyVersion }
        : stored
    );
    if (
      stored &&
      typeof stored === 'object' &&
      'policyVersion' in stored &&
      stored.policyVersion === 3 &&
      config.internalModules.length ===
        LEGACY_DEFAULT_INTERNAL_MODULES.length &&
      LEGACY_DEFAULT_INTERNAL_MODULES.every((mod) =>
        config.internalModules.includes(mod)
      )
    ) {
      config.internalModules = [...DEFAULT_TERMINAL_ALLOWLIST.internalModules];
    }
    // Startup only applies newer versions. A user edit can have the same
    // revision as the new compiled default, including after migration.
    if (
      config.policyVersion === DEFAULT_TERMINAL_ALLOWLIST.policyVersion &&
      !isEqual(config, DEFAULT_TERMINAL_ALLOWLIST)
    ) {
      return nextConfig(config);
    }
    return config;
  } catch {
    return cloneTerminalAllowlist(DEFAULT_TERMINAL_ALLOWLIST);
  }
}

// Persist the already-versioned snapshot. Let write failures reach the caller.
export async function saveTerminalAllowlist(
  config: TerminalAllowlistConfig,
  storage?: TerminalAllowlistStorage
): Promise<void> {
  const snapshot = validateTerminalAllowlistConfig(config);
  await (storage ?? chrome.storage.local).set({ [STORAGE_KEY]: snapshot });
}

function nextConfig(config: TerminalAllowlistConfig) {
  const next = validateTerminalAllowlistConfig(config);
  next.policyVersion = positiveInt.parse(next.policyVersion + 1);
  return next;
}

export function addContractRule(
  config: TerminalAllowlistConfig,
  chainId: number,
  contractAddress: string,
  rule: TerminalContractRule
): TerminalAllowlistConfig {
  const next = nextConfig(config);
  const chain = positiveInt.parse(chainId);
  const key = address.parse(contractAddress);
  const rules = next.contractsByChain[chain] ?? {};
  if (rules[key])
    throw new Error('This contract already has a rule on this chain.');
  rules[key] = contractRule.parse(rule);
  next.contractsByChain[chain] = rules;
  return next;
}

export function removeContractRule(
  config: TerminalAllowlistConfig,
  chainId: number,
  contractAddress: string
): TerminalAllowlistConfig {
  const next = nextConfig(config);
  const chain = positiveInt.parse(chainId);
  const key = address.parse(contractAddress);
  const rules = next.contractsByChain[chain];
  if (!rules?.[key]) throw new Error('Contract rule not found.');
  delete rules[key];
  if (!Object.keys(rules).length) delete next.contractsByChain[chain];
  return next;
}

export function addBlockedSpender(
  config: TerminalAllowlistConfig,
  spender: string
): TerminalAllowlistConfig {
  const next = nextConfig(config);
  const key = address.parse(spender);
  if (next.blockedAddresses.includes(key))
    throw new Error('This address is already blocked.');
  next.blockedAddresses = [...next.blockedAddresses, key];
  return next;
}

export function removeBlockedSpender(
  config: TerminalAllowlistConfig,
  spender: string
): TerminalAllowlistConfig {
  const next = nextConfig(config);
  const key = address.parse(spender);
  if (!next.blockedAddresses.includes(key))
    throw new Error('Blocked address not found.');
  next.blockedAddresses = next.blockedAddresses.filter((item) => item !== key);
  return next;
}

export function resetTerminalAllowlist(
  config: TerminalAllowlistConfig
): TerminalAllowlistConfig {
  const { policyVersion } = nextConfig(config);
  return {
    ...cloneTerminalAllowlist(DEFAULT_TERMINAL_ALLOWLIST),
    policyVersion,
  };
}
