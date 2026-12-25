import {
  getBridgeAltContracts,
  getBridgeRouter,
  getBridgeSpender,
} from '@rabby-wallet/rabby-bridge';
import {
  ARB_USDC_TOKEN_ID,
  HYPE_USDC_TOKEN_ID,
  HYPE_CORE_DEPOSIT_WALLET,
  HYPE_CORE_DEPOSIT_PERPS_DEX,
  HYPE_CORE_DEPOSIT_SELECTOR,
  PERPS_BUILD_FEE_RECEIVE_ADDRESS,
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
  PERPS_SEND_ARB_USDC_ADDRESS,
  DELETE_AGENT_EMPTY_ADDRESS,
} from '@/constant/perps';
import { swapChains, swapSpenders, swapTargets, verifySwap } from './swap';
import { isPlainRecord } from './perpsTypedData';
import { L2_DEPOSIT_ADDRESS_MAP } from '@/constant/gas-account';
import { findChain } from '@/utils/chain';
import { assertGasAccountSignText } from '@/utils/gasAccount';
import type { TerminalSigningData, TerminalSigningKind } from './registry';

export type InternalSigningModuleOrigin =
  | 'rabby://terminal/perps'
  | 'rabby://terminal/trade'
  | 'rabby://terminal/deposit'
  | 'rabby://terminal/gas-account';

export interface InternalModuleConstraintContext {
  readonly origin: string;
  readonly accountRef: string;
  readonly chainId: number;
  readonly signerKind: 'software' | 'hardware';
  readonly signingKind: TerminalSigningKind;
  readonly payload: TerminalSigningData['payload'];
  readonly action?: string;
}

export type InternalModuleConstraintResult =
  | { readonly allowed: true; readonly actionTitle?: string }
  | { readonly allowed: false; readonly reason: string };

/**
 * Declarative human-readable action titles for each verified signing branch of
 * an internal module. The title is chosen only from the constraint branch that
 * actually passed verification, then persisted in `view.summary.title`.
 */
export interface InternalModuleActionLabels {
  readonly personalSign?: string;
  readonly typedData?: string;
  readonly nativeTransfer?: string;
  readonly erc20Transfer?: string;
  readonly erc20Approve?: string;
  readonly erc20Revoke?: string;
  readonly contractCall?: string;
  readonly contractCreation?: string;
}

/**
 * Declarative, deterministic pre-execution constraints for an internal Rabby
 * business module. Every registered internal module is strictly binary:
 * - Passes all constraints -> allowed (`eligible`, `riskLevel: 'none'`).
 * - Violates any constraint -> denied (`deny`, `riskLevel: 'critical'`).
 */
export interface InternalModuleConstraints {
  /** 1. Closed signing kind set. Undeclared kinds are denied. */
  readonly allowedKinds: readonly TerminalSigningKind[];
  /** 2. Optional signer kind restriction (defaults to software + hardware). */
  readonly allowedSignerKinds?: readonly ('software' | 'hardware')[];
  /** 3. Optional chain allowlist (module-wide and/or per signing kind). */
  readonly allowedChainIds?: readonly number[];
  readonly allowedChainIdsByKind?: Partial<
    Record<TerminalSigningKind, readonly number[]>
  >;
  /** 4. Required personal_sign message & address-binding validator. */
  readonly personalSign?: {
    readonly validateMessage: (message: string, accountRef: string) => boolean;
    readonly errorReason: string;
  };
  /** 5. Optional EIP-712 typed data structural constraints. */
  readonly typedData?: {
    readonly allowedPrimaryTypes?: readonly string[];
    readonly allowedDomainNames?: readonly string[];
    readonly allowedVerifyingContractsByChain?: Readonly<
      Record<number, readonly string[]>
    >;
  };
  /** 6. Deterministic eth_sendTransaction calldata, value, recipient & target rules. */
  readonly transaction?: {
    /** Default false: contract deployment (`to` missing) is denied. */
    readonly allowContractCreation?: boolean;
    /** Default false: ERC-20 `approve` with MAX_UINT256 is denied. */
    readonly allowUnlimitedApproval?: boolean;
    /** Allowed recipients for bare native transfers (`data` empty / `0x`, `value > 0`). */
    readonly allowedNativeRecipients?: (chainId: number) => readonly string[];
    /** Allowed recipients for ERC-20 `transfer(address,uint256)` (`value === 0`). */
    readonly allowedErc20TransferRecipients?: (
      chainId: number
    ) => readonly string[];
    /** Allowed spenders for ERC-20 `approve(address,uint256)` (`value === 0`). */
    readonly allowedApproveSpenders?: (chainId: number) => readonly string[];
    /** Allowed contract call targets (`data.length >= 10`). */
    readonly allowedContractTargets?: (chainId: number) => readonly string[];
    /** Optional 4-byte selector allowlist (`0x` + 8 hex chars) for contract calls. */
    readonly allowedContractSelectors?: readonly string[];
    /** Optional single-tx native value ceiling in wei. */
    readonly maxNativeValueWei?: bigint;
  };
  /** 7. Optional synchronous protocol-level validator for extra module invariants. */
  readonly customVerify?: (
    context: InternalModuleConstraintContext
  ) => InternalModuleConstraintResult;
  /**
   * Optional declarative action titles bound to each verified constraint branch.
   * Stored in `view.summary.title` so Signature Requests shows semantic actions
   * immediately without waiting for network parsing.
   */
  readonly actionLabels?: InternalModuleActionLabels;
}

export interface InternalSigningModuleManifest {
  readonly origin: InternalSigningModuleOrigin;
  readonly label: string;
  /**
   * Closed constraint specification for implemented modules.
   * Leave undefined only for unimplemented placeholder modules.
   */
  readonly constraints?: InternalModuleConstraints;
}

const ERC20_TRANSFER_SELECTOR = '0xa9059cbb';
const ERC20_APPROVE_SELECTOR = '0x095ea7b3';
const MAX_UINT256 = (1n << 256n) - 1n;
const ABI_ADDR_UINT_HEX_LENGTH = 2 + 8 + 64 + 64; // 0x + 4B selector + 32B addr + 32B uint256
const DEPOSIT_BRIDGE_AGGREGATORS = ['relay', 'across'] as const;

const FALLBACK_CHAIN_ENUM_BY_ID: Readonly<Record<number, string>> = {
  1: 'ETH',
  10: 'OP',
  56: 'BSC',
  137: 'POLYGON',
  999: 'HYPER',
  8453: 'BASE',
  42161: 'ARBITRUM',
  43114: 'AVAX',
};

function resolveChainEnum(chainId: number): string | undefined {
  try {
    const chain = findChain({ id: chainId });
    if (chain?.enum) return chain.enum;
  } catch {
    // Fallback below when chain list is uninitialized in isolated unit tests.
  }
  return FALLBACK_CHAIN_ENUM_BY_ID[chainId];
}

function normalizeAddresses(
  addresses: readonly (string | undefined)[]
): string[] {
  const unique = new Set<string>();
  for (const addr of addresses) {
    if (typeof addr === 'string' && /^0x[0-9a-fA-F]{40}$/.test(addr)) {
      unique.add(addr.toLowerCase());
    }
  }
  return Array.from(unique);
}

function getGasAccountDirectDepositAddresses(chainId: number): string[] {
  const chainEnum = resolveChainEnum(chainId);
  if (!chainEnum) return [];
  return normalizeAddresses([L2_DEPOSIT_ADDRESS_MAP[chainEnum]]);
}

function getGasAccountBridgeSpenders(chainId: number): string[] {
  const chainEnum = resolveChainEnum(chainId);
  if (!chainEnum) return [];
  const spenders: (string | undefined)[] = [];
  for (const agg of DEPOSIT_BRIDGE_AGGREGATORS) {
    spenders.push(getBridgeSpender(agg, chainEnum));
    spenders.push(...getBridgeAltContracts(agg));
  }
  return normalizeAddresses(spenders);
}

function getGasAccountBridgeRouters(chainId: number): string[] {
  const chainEnum = resolveChainEnum(chainId);
  if (!chainEnum) return [];
  const routers: (string | undefined)[] = [];
  for (const agg of DEPOSIT_BRIDGE_AGGREGATORS) {
    routers.push(getBridgeRouter(agg, chainEnum));
    routers.push(...getBridgeAltContracts(agg));
  }
  return normalizeAddresses(routers);
}

function perpsTargets(chainId: number, resolve: typeof getBridgeRouter) {
  const chain = resolveChainEnum(chainId);
  if (!chain) return [];
  const addresses: (string | undefined)[] =
    chainId === 999 ? [HYPE_CORE_DEPOSIT_WALLET] : [];
  for (const agg of ['relay', 'across', 'lifi', 'mayan'] as const) {
    addresses.push(resolve(agg, chain), ...getBridgeAltContracts(agg));
  }
  return normalizeAddresses(addresses);
}

function verifyPerps({
  signingKind,
  payload,
  chainId,
  accountRef,
}: InternalModuleConstraintContext): InternalModuleConstraintResult {
  if (signingKind === 'eth_signTypedData_v4' && 'primaryType' in payload) {
    const deny = {
      allowed: false,
      reason: 'moduleTypedDataForbidden',
    } as const;
    const { primaryType, domainName, messageSummary } = payload;
    let msg: unknown;
    try {
      msg = JSON.parse(messageSummary);
    } catch {
      return deny;
    }
    if (!isPlainRecord(msg)) return deny;
    if (primaryType === 'Agent') {
      return chainId === 1337 &&
        domainName === 'Exchange' &&
        msg.source === 'a' &&
        typeof msg.connectionId === 'string' &&
        /^0x[0-9a-f]{64}$/i.test(msg.connectionId)
        ? { allowed: true, actionTitle: 'Perps Order Action' }
        : deny;
    }
    if (
      chainId !== 42161 ||
      domainName !== 'HyperliquidSignTransaction' ||
      msg.hyperliquidChain !== 'Mainnet'
    )
      return deny;
    const self = accountRef.toLowerCase();
    const destination =
      typeof msg.destination === 'string'
        ? msg.destination.toLowerCase()
        : undefined;
    switch (primaryType) {
      case 'HyperliquidTransaction:ApproveBuilderFee':
        return typeof msg.builder === 'string' &&
          msg.builder.toLowerCase() === PERPS_BUILD_FEE_RECEIVE_ADDRESS
          ? { allowed: true, actionTitle: 'Approve Perps Builder Fee' }
          : deny;
      case 'HyperliquidTransaction:Withdraw':
        return destination === self
          ? { allowed: true, actionTitle: 'Withdraw from Perps' }
          : deny;
      case 'HyperliquidTransaction:SendAsset':
        if (destination === self)
          return { allowed: true, actionTitle: 'Transfer Perps Asset' };
        return destination &&
          Object.values(HYPE_EVM_BRIDGE_ADDRESS_MAP).includes(destination)
          ? { allowed: true, actionTitle: 'Withdraw from Perps' }
          : deny;
      case 'HyperliquidTransaction:UserSetAbstraction':
        return typeof msg.user === 'string' &&
          msg.user.toLowerCase() === self &&
          typeof msg.abstraction === 'string' &&
          ['unifiedAccount', 'portfolioMargin', 'disabled'].includes(
            msg.abstraction
          )
          ? { allowed: true, actionTitle: 'Switch Perps Account Mode' }
          : deny;
      default:
        return deny;
    }
  }
  if (
    signingKind !== 'eth_sendTransaction' ||
    !('to' in payload) ||
    !payload.to
  ) {
    return { allowed: false, reason: 'moduleContractCreationForbidden' };
  }
  const data = (payload.data ?? '').toLowerCase();
  const to = payload.to.toLowerCase();
  const selector = data.slice(0, 10);
  const deposit = { allowed: true, actionTitle: 'Deposit to Perps' } as const;
  const deny = {
    allowed: false,
    reason: 'moduleContractTargetNotAllowed',
  } as const;
  if (selector === ERC20_TRANSFER_SELECTOR) {
    return chainId === 42161 && to === ARB_USDC_TOKEN_ID ? deposit : deny;
  }
  if (to === HYPE_CORE_DEPOSIT_WALLET) {
    if (
      chainId !== 999 ||
      parseWei(payload.value) !== 0n ||
      selector !== HYPE_CORE_DEPOSIT_SELECTOR ||
      data.length !== ABI_ADDR_UINT_HEX_LENGTH ||
      !/^0x[0-9a-f]+$/.test(data)
    ) {
      return deny;
    }
    const depositAmount = BigInt(`0x${data.slice(10, 74)}`);
    const destinationDex = BigInt(`0x${data.slice(74, 138)}`);
    return depositAmount > 0n &&
      destinationDex === BigInt(HYPE_CORE_DEPOSIT_PERPS_DEX)
      ? deposit
      : deny;
  }
  if (
    selector === ERC20_APPROVE_SELECTOR &&
    chainId === 999 &&
    decodeAbiAddressAndAmount(data)?.address === HYPE_CORE_DEPOSIT_WALLET &&
    to !== HYPE_USDC_TOKEN_ID
  )
    return deny;
  return { allowed: true };
}

function decodeAbiAddressAndAmount(
  data: string
): { readonly address: string; readonly amount: bigint } | undefined {
  if (
    data.length !== ABI_ADDR_UINT_HEX_LENGTH ||
    !/^0x[0-9a-fA-F]+$/.test(data)
  ) {
    return undefined;
  }
  const addrSlot = data.slice(10, 74);
  // High 12 bytes (24 hex chars) of an ABI-encoded address MUST be zero.
  if (!/^0{24}[0-9a-fA-F]{40}$/.test(addrSlot)) {
    return undefined;
  }
  const address = `0x${addrSlot.slice(24).toLowerCase()}`;
  const amount = BigInt(`0x${data.slice(74, 138)}`);
  return { address, amount };
}

function parseWei(value: string): bigint | undefined {
  try {
    return BigInt(value);
  } catch {
    return undefined;
  }
}

export function evaluateInternalModuleConstraints(
  constraints: InternalModuleConstraints,
  context: InternalModuleConstraintContext
): InternalModuleConstraintResult {
  const {
    accountRef,
    chainId,
    signerKind,
    signingKind,
    payload,
    action,
  } = context;
  let matchedTitle: string | undefined;

  // 1. Closed signing kind allowlist
  if (!constraints.allowedKinds.includes(signingKind)) {
    return { allowed: false, reason: 'moduleCapabilityExceeded' };
  }

  // Never permit agent grants inside binary internal modules unless explicitly registered.
  if (action === 'approveAgent' || action === 'approve_agent') {
    return { allowed: false, reason: 'moduleCapabilityExceeded' };
  }

  // 2. Signer kind allowlist
  if (
    constraints.allowedSignerKinds &&
    !constraints.allowedSignerKinds.includes(signerKind)
  ) {
    return { allowed: false, reason: 'moduleSignerKindForbidden' };
  }

  // 3. Chain allowlist (module-wide & per-kind)
  if (
    constraints.allowedChainIds &&
    !constraints.allowedChainIds.includes(chainId)
  ) {
    return { allowed: false, reason: 'moduleChainForbidden' };
  }
  const kindChains = constraints.allowedChainIdsByKind?.[signingKind];
  if (kindChains && !kindChains.includes(chainId)) {
    return { allowed: false, reason: 'moduleChainForbidden' };
  }

  // 4. personal_sign constraints
  if (signingKind === 'personal_sign' && 'message' in payload) {
    if (!constraints.personalSign) {
      return { allowed: false, reason: 'moduleConstraintIncomplete' };
    }
    if (
      !constraints.personalSign.validateMessage(payload.message, accountRef)
    ) {
      return { allowed: false, reason: constraints.personalSign.errorReason };
    }
    matchedTitle = constraints.actionLabels?.personalSign;
  }

  // 5. eth_signTypedData_v1 / v3 / v4 constraints
  if (signingKind === 'eth_signTypedData_v1') {
    if (!constraints.customVerify) {
      return { allowed: false, reason: 'moduleConstraintIncomplete' };
    }
    matchedTitle = constraints.actionLabels?.typedData;
  }
  if (
    (signingKind === 'eth_signTypedData_v3' ||
      signingKind === 'eth_signTypedData_v4') &&
    'primaryType' in payload
  ) {
    const td = constraints.typedData;
    if (!td) {
      return { allowed: false, reason: 'moduleConstraintIncomplete' };
    }
    if (
      td.allowedPrimaryTypes &&
      !td.allowedPrimaryTypes.includes(payload.primaryType)
    ) {
      return { allowed: false, reason: 'moduleTypedDataForbidden' };
    }
    if (
      td.allowedDomainNames &&
      (!payload.domainName ||
        !td.allowedDomainNames.includes(payload.domainName))
    ) {
      return { allowed: false, reason: 'moduleTypedDataForbidden' };
    }
    if (td.allowedVerifyingContractsByChain) {
      const allowed = normalizeAddresses(
        td.allowedVerifyingContractsByChain[chainId] ?? []
      );
      const contract = payload.verifyingContract?.toLowerCase();
      if (!contract || !allowed.includes(contract)) {
        return { allowed: false, reason: 'moduleTypedDataForbidden' };
      }
    }
    matchedTitle = constraints.actionLabels?.typedData;
  }

  // 6. eth_sendTransaction constraints
  if (signingKind === 'eth_sendTransaction' && 'to' in payload) {
    const txRule = constraints.transaction;
    if (!txRule) {
      return { allowed: false, reason: 'moduleConstraintIncomplete' };
    }
    const to = payload.to?.toLowerCase();
    if (!to) {
      if (!txRule.allowContractCreation) {
        return { allowed: false, reason: 'moduleContractCreationForbidden' };
      }
      matchedTitle = constraints.actionLabels?.contractCreation;
    } else {
      const value = parseWei(payload.value);
      if (value === undefined || value < 0n) {
        return { allowed: false, reason: 'moduleInvalidTxValue' };
      }
      if (
        txRule.maxNativeValueWei !== undefined &&
        value > txRule.maxNativeValueWei
      ) {
        return { allowed: false, reason: 'moduleValueExceedsLimit' };
      }

      const data = (payload.data ?? '0x').toLowerCase();
      if (data === '0x' || data === '') {
        // Case A: Bare native transfer
        if (value <= 0n) {
          return { allowed: false, reason: 'moduleInvalidTxValue' };
        }
        const allowedRecipients = normalizeAddresses(
          txRule.allowedNativeRecipients?.(chainId) ?? []
        );
        if (!allowedRecipients.includes(to)) {
          return { allowed: false, reason: 'moduleRecipientNotAllowed' };
        }
        matchedTitle = constraints.actionLabels?.nativeTransfer;
      } else if (data.length < 10 || data.length % 2 !== 0) {
        // Case E: Truncated or malformed calldata
        return { allowed: false, reason: 'moduleMalformedCalldata' };
      } else {
        const selector = data.slice(0, 10);
        if (selector === ERC20_TRANSFER_SELECTOR) {
          // Case B: ERC-20 transfer(address,uint256)
          if (value !== 0n) {
            return { allowed: false, reason: 'moduleUnexpectedNativeValue' };
          }
          const decoded = decodeAbiAddressAndAmount(data);
          if (!decoded || decoded.amount <= 0n) {
            return { allowed: false, reason: 'moduleMalformedCalldata' };
          }
          const allowedRecipients = normalizeAddresses(
            txRule.allowedErc20TransferRecipients?.(chainId) ?? []
          );
          if (!allowedRecipients.includes(decoded.address)) {
            return { allowed: false, reason: 'moduleRecipientNotAllowed' };
          }
          matchedTitle = constraints.actionLabels?.erc20Transfer;
        } else if (selector === ERC20_APPROVE_SELECTOR) {
          // Case C: ERC-20 approve(address,uint256)
          if (value !== 0n) {
            return { allowed: false, reason: 'moduleUnexpectedNativeValue' };
          }
          const decoded = decodeAbiAddressAndAmount(data);
          if (!decoded) {
            return { allowed: false, reason: 'moduleMalformedCalldata' };
          }
          if (
            decoded.amount === MAX_UINT256 &&
            !txRule.allowUnlimitedApproval
          ) {
            return {
              allowed: false,
              reason: 'moduleUnlimitedApprovalForbidden',
            };
          }
          const allowedSpenders = normalizeAddresses(
            txRule.allowedApproveSpenders?.(chainId) ?? []
          );
          if (!allowedSpenders.includes(decoded.address)) {
            return { allowed: false, reason: 'moduleSpenderNotAllowed' };
          }
          matchedTitle =
            decoded.amount === 0n
              ? constraints.actionLabels?.erc20Revoke ??
                constraints.actionLabels?.erc20Approve
              : constraints.actionLabels?.erc20Approve;
        } else {
          // Case D: General contract call (e.g. Bridge / Swap router)
          if (txRule.allowedContractSelectors) {
            const allowedSelectors = txRule.allowedContractSelectors.map((s) =>
              s.toLowerCase()
            );
            if (!allowedSelectors.includes(selector)) {
              return { allowed: false, reason: 'moduleSelectorNotAllowed' };
            }
          }
          const allowedTargets = normalizeAddresses(
            txRule.allowedContractTargets?.(chainId) ?? []
          );
          if (!allowedTargets.includes(to)) {
            return { allowed: false, reason: 'moduleContractTargetNotAllowed' };
          }
          matchedTitle = constraints.actionLabels?.contractCall;
        }
      }
    }
  }

  // 7. Module-specific custom protocol check
  if (constraints.customVerify) {
    const custom = constraints.customVerify(context);
    if (!custom.allowed) return custom;
    const actionTitle = custom.actionTitle ?? matchedTitle;
    return actionTitle ? { allowed: true, actionTitle } : { allowed: true };
  }

  return matchedTitle
    ? { allowed: true, actionTitle: matchedTitle }
    : { allowed: true };
}

/**
 * Single auditable manifest of all internal Secure Terminal signing modules.
 *
 * PR / AI review checklist:
 * - Every new internal business module (Swap, Bridge, Send, Perps, Approvals…)
 *   MUST register here with closed `constraints` before calling `internalSigningBridge`.
 * - Internal modules are strictly binary: passing all constraints -> allowed
 *   with `riskLevel: 'none'`; any violation or unregistered module -> denied.
 */
export const INTERNAL_SIGNING_MODULES: Readonly<
  Record<InternalSigningModuleOrigin, InternalSigningModuleManifest>
> = {
  'rabby://terminal/perps': {
    origin: 'rabby://terminal/perps',
    label: 'Perps',
    constraints: {
      allowedKinds: ['eth_signTypedData_v4', 'eth_sendTransaction'],
      allowedSignerKinds: ['software'],
      allowedChainIdsByKind: { eth_signTypedData_v4: [1337, 42161] },
      typedData: {
        allowedPrimaryTypes: [
          'Agent',
          'HyperliquidTransaction:ApproveBuilderFee',
          'HyperliquidTransaction:Withdraw',
          'HyperliquidTransaction:SendAsset',
          'HyperliquidTransaction:UserSetAbstraction',
        ],
        allowedDomainNames: ['Exchange', 'HyperliquidSignTransaction'],
        allowedVerifyingContractsByChain: {
          1337: [DELETE_AGENT_EMPTY_ADDRESS],
          42161: [DELETE_AGENT_EMPTY_ADDRESS],
        },
      },
      transaction: {
        allowContractCreation: false,
        allowUnlimitedApproval: false,
        allowedErc20TransferRecipients: (chainId) =>
          chainId === 42161 ? [PERPS_SEND_ARB_USDC_ADDRESS] : [],
        allowedApproveSpenders: (chainId) =>
          perpsTargets(chainId, getBridgeSpender),
        allowedContractTargets: (chainId) =>
          perpsTargets(chainId, getBridgeRouter),
      },
      customVerify: verifyPerps,
      actionLabels: {
        typedData: 'Perps Action',
        erc20Transfer: 'Deposit to Perps',
        erc20Approve: 'Token Approval',
        erc20Revoke: 'Revoke Token Approval',
        contractCall: 'Bridge to Perps',
      },
    },
  },
  'rabby://terminal/trade': {
    origin: 'rabby://terminal/trade',
    label: 'Swap',
    constraints: {
      allowedKinds: ['eth_sendTransaction'],
      allowedSignerKinds: ['software'],
      allowedChainIds: swapChains,
      transaction: {
        allowContractCreation: false,
        allowUnlimitedApproval: false,
        allowedApproveSpenders: swapSpenders,
        allowedContractTargets: swapTargets,
      },
      customVerify: verifySwap,
      actionLabels: {
        erc20Approve: 'Swap Token Approval',
        erc20Revoke: 'Reset Swap Approval',
        contractCall: 'Swap',
      },
    },
  },
  'rabby://terminal/deposit': {
    origin: 'rabby://terminal/deposit',
    label: 'Deposit (placeholder)',
  },
  'rabby://terminal/gas-account': {
    origin: 'rabby://terminal/gas-account',
    label: 'Gas Account',
    constraints: {
      allowedKinds: ['personal_sign', 'eth_sendTransaction'],
      allowedChainIdsByKind: {
        personal_sign: [1],
      },
      personalSign: {
        validateMessage: (message, accountRef) => {
          try {
            assertGasAccountSignText(message, accountRef);
            return true;
          } catch {
            return false;
          }
        },
        errorReason: 'invalidGasAccountSignText',
      },
      transaction: {
        allowContractCreation: false,
        allowUnlimitedApproval: false,
        allowedNativeRecipients: getGasAccountDirectDepositAddresses,
        allowedErc20TransferRecipients: getGasAccountDirectDepositAddresses,
        allowedApproveSpenders: getGasAccountBridgeSpenders,
        allowedContractTargets: getGasAccountBridgeRouters,
      },
      actionLabels: {
        personalSign: 'Gas Account Login',
        nativeTransfer: 'Deposit to Gas Account',
        erc20Transfer: 'Deposit to Gas Account',
        erc20Approve: 'Token Approval',
        erc20Revoke: 'Revoke Token Approval',
        contractCall: 'Bridge to Gas Account',
      },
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
