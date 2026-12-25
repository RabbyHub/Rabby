/** @jest-environment node */
import fs from 'fs';
import path from 'path';
import { getBridgeRouter, getBridgeSpender } from '@rabby-wallet/rabby-bridge';
import { L2_DEPOSIT_ADDRESS_MAP } from '@/constant/gas-account';
import * as chainUtils from '@/utils/chain';
import {
  DEFAULT_TERMINAL_ALLOWLIST,
  evaluateInternalModuleConstraints,
  evaluateSigningPolicy,
  getInternalSigningModule,
  INTERNAL_SIGNING_MODULES,
  REGISTERED_INTERNAL_MODULE_ORIGINS,
  SIGNING_REGISTRY,
} from '@/background/service/terminalSigning';
import type {
  InternalModuleConstraints,
  TerminalSigningKind,
} from '@/background/service/terminalSigning';

const ACCOUNT = '0x1111111111111111111111111111111111111111';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const RANDOM_ADDR = '0x9999999999999999999999999999999999999999';
const ETH_DEPOSIT = L2_DEPOSIT_ADDRESS_MAP.ETH;
const BASE_DEPOSIT = L2_DEPOSIT_ADDRESS_MAP.BASE;
const RELAY_ETH_ROUTER = getBridgeRouter('relay', 'ETH')!;
const RELAY_ETH_SPENDER = getBridgeSpender('relay', 'ETH')!;
const ACROSS_ETH_ROUTER = getBridgeRouter('across', 'ETH')!;

function encodeAddrUint(selector: string, addr: string, amountHex: string) {
  const paddedAddr = addr.replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const paddedAmount = amountHex.replace(/^0x/, '').padStart(64, '0');
  return `${selector}${paddedAddr}${paddedAmount}`;
}

const VALID_LOGIN_MSG = `Gas Account wants you to sign in with your \naddress:${ACCOUNT}\nnonce:42`;

describe('terminalSigning moduleRegistry (binary internal allow/deny + 7-dimension constraints)', () => {
  it('enforces binary allow (riskLevel: none) vs deny on Gas Account login & all 4 deposit shapes', () => {
    const evalGas = (overrides: Record<string, unknown>) =>
      evaluateSigningPolicy(
        {
          origin: 'rabby://terminal/gas-account',
          scope: 'internal',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          ...overrides,
        },
        DEFAULT_TERMINAL_ALLOWLIST
      );

    // 1. Login personal_sign on chain 1 -> allowed with riskLevel: 'none'
    expect(
      evalGas({
        signingKind: 'personal_sign',
        payload: { chainId: 1, message: VALID_LOGIN_MSG },
      })
    ).toEqual({
      decision: 'eligible',
      riskLevel: 'none',
      reasons: ['moduleAllowed'],
      allowlistMatch: 'matched',
      policyVersion: DEFAULT_TERMINAL_ALLOWLIST.policyVersion,
      actionTitle: 'Gas Account Login',
    });

    // Wrong chain for login -> denied
    expect(
      evalGas({
        chainId: 10,
        signingKind: 'personal_sign',
        payload: { chainId: 10, message: VALID_LOGIN_MSG },
      })
    ).toMatchObject({
      decision: 'deny',
      riskLevel: 'critical',
      reasons: ['moduleChainForbidden'],
    });

    // Wrong address in login message -> denied
    expect(
      evalGas({
        signingKind: 'personal_sign',
        payload: {
          chainId: 1,
          message: `Gas Account wants you to sign in with your \naddress:${RANDOM_ADDR}\nnonce:42`,
        },
      })
    ).toMatchObject({
      decision: 'deny',
      riskLevel: 'critical',
      reasons: ['invalidGasAccountSignText'],
    });

    // 2. Direct native deposit to official ETH / BASE deposit address -> allowed (riskLevel: 'none')
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 1, to: ETH_DEPOSIT, value: '0x100' },
      })
    ).toMatchObject({ decision: 'eligible', riskLevel: 'none' });
    expect(
      evalGas({
        chainId: 8453,
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 8453, to: BASE_DEPOSIT, value: '0x100' },
      })
    ).toMatchObject({ decision: 'eligible', riskLevel: 'none' });

    // Cross-chain recipient mismatch (BASE deposit address used on ETH) -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 1, to: BASE_DEPOSIT, value: '0x100' },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleRecipientNotAllowed'],
    });

    // Bare 0-value native transfer -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 1, to: ETH_DEPOSIT, value: '0x0' },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleInvalidTxValue'],
    });

    // 3. Direct ERC-20 transfer(address,uint256) to official deposit address -> allowed
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0xa9059cbb', ETH_DEPOSIT, 'f4240'),
        },
      })
    ).toMatchObject({ decision: 'eligible', riskLevel: 'none' });

    // ERC-20 transfer with unexpected ETH value -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x1',
          data: encodeAddrUint('0xa9059cbb', ETH_DEPOSIT, 'f4240'),
        },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleUnexpectedNativeValue'],
    });

    // ERC-20 transfer to non-official recipient -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0xa9059cbb', RANDOM_ADDR, 'f4240'),
        },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleRecipientNotAllowed'],
    });

    // 4a. Bridge ERC-20 approve to official Relay spender (finite amount) -> allowed
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0x095ea7b3', RELAY_ETH_SPENDER, 'f4240'),
        },
      })
    ).toMatchObject({ decision: 'eligible', riskLevel: 'none' });

    // Unlimited ERC-20 approve (MAX_UINT256) -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0x095ea7b3', RELAY_ETH_SPENDER, 'f'.repeat(64)),
        },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleUnlimitedApprovalForbidden'],
    });

    // Approve to unknown spender -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0x095ea7b3', RANDOM_ADDR, 'f4240'),
        },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleSpenderNotAllowed'],
    });

    // 4b. Bridge router calls (Relay / Across) with calldata -> allowed
    for (const router of [RELAY_ETH_ROUTER, ACROSS_ETH_ROUTER]) {
      expect(
        evalGas({
          chainId: 1,
          signingKind: 'eth_sendTransaction',
          payload: {
            chainId: 1,
            to: router,
            value: '0x10',
            data: '0xdeadbeef00',
          },
        })
      ).toMatchObject({ decision: 'eligible', riskLevel: 'none' });
    }

    // Call to unknown contract -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RANDOM_ADDR,
          value: '0x0',
          data: '0xdeadbeef00',
        },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleContractTargetNotAllowed'],
    });

    // Truncated calldata -> denied
    expect(
      evalGas({
        chainId: 1,
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x0',
          data: '0x1234',
        },
      })
    ).toMatchObject({
      decision: 'deny',
      reasons: ['moduleMalformedCalldata'],
    });
  });

  it('denies unregistered internal modules immediately', () => {
    expect(
      evaluateSigningPolicy(
        {
          origin: 'rabby://terminal/unregistered-feature',
          scope: 'internal',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'personal_sign',
          payload: { chainId: 1, message: VALID_LOGIN_MSG },
        },
        DEFAULT_TERMINAL_ALLOWLIST
      )
    ).toMatchObject({
      decision: 'deny',
      riskLevel: 'critical',
      reasons: ['untrustedInternalModule'],
    });
  });

  it('enforces all 7 generic constraint dimensions for custom module manifests', () => {
    const swapLike: InternalModuleConstraints = {
      allowedKinds: ['eth_sendTransaction', 'eth_signTypedData_v4'],
      allowedSignerKinds: ['software'],
      allowedChainIds: [1, 8453],
      typedData: {
        allowedPrimaryTypes: ['PermitSingle'],
        allowedDomainNames: ['Permit2'],
        allowedVerifyingContractsByChain: { 1: [RELAY_ETH_ROUTER] },
      },
      transaction: {
        allowContractCreation: false,
        maxNativeValueWei: 1_000n,
        allowedContractSelectors: ['0x12aa3caf'],
        allowedContractTargets: () => [RELAY_ETH_ROUTER],
      },
      customVerify: ({ payload }) =>
        'value' in payload && payload.value === '0x99'
          ? { allowed: false, reason: 'customBlockedValue' }
          : { allowed: true },
    };

    // Signer kind violation
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'hardware',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x1',
          data: '0x12aa3caf00',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleSignerKindForbidden' });

    // Chain violation
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 10,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 10,
          to: RELAY_ETH_ROUTER,
          value: '0x1',
          data: '0x12aa3caf00',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleChainForbidden' });

    // Value ceiling violation
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x500',
          data: '0x12aa3caf00',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleValueExceedsLimit' });

    // Selector violation
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x1',
          data: '0xdeadbeef00',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleSelectorNotAllowed' });

    // TypedData allowed vs denied
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 1,
          primaryType: 'PermitSingle',
          domainName: 'Permit2',
          verifyingContract: RELAY_ETH_ROUTER,
          messageSummary: '{}',
        },
      })
    ).toEqual({ allowed: true });
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 1,
          primaryType: 'SeaportOrder',
          domainName: 'Permit2',
          verifyingContract: RELAY_ETH_ROUTER,
          messageSummary: '{}',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleTypedDataForbidden' });

    // Custom verify hook
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x99',
          data: '0x12aa3caf00',
        },
      })
    ).toEqual({ allowed: false, reason: 'customBlockedValue' });

    // TypedData domainName, verifyingContract & missing chain rejections
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 1,
          primaryType: 'PermitSingle',
          domainName: 'WrongDomain',
          verifyingContract: RELAY_ETH_ROUTER,
          messageSummary: '{}',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleTypedDataForbidden' });
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 1,
          primaryType: 'PermitSingle',
          domainName: 'Permit2',
          verifyingContract: RANDOM_ADDR,
          messageSummary: '{}',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleTypedDataForbidden' });
    expect(
      evaluateInternalModuleConstraints(swapLike, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 8453,
        signerKind: 'software',
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 8453,
          primaryType: 'PermitSingle',
          domainName: 'Permit2',
          messageSummary: '{}',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleTypedDataForbidden' });
  });

  it('fails closed on ABI dirty padding, invalid tx values, contract creation, approve with ETH, agent grants, and incomplete manifests', () => {
    const gasConstraints = getInternalSigningModule(
      'rabby://terminal/gas-account'
    )!.constraints!;

    // Unknown module lookup
    expect(
      getInternalSigningModule('rabby://terminal/unknown')
    ).toBeUndefined();

    // Agent grants are always rejected inside binary internal modules
    for (const action of ['approveAgent', 'approve_agent']) {
      expect(
        evaluateInternalModuleConstraints(gasConstraints, {
          origin: 'rabby://terminal/gas-account',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'personal_sign',
          action,
          payload: { chainId: 1, message: VALID_LOGIN_MSG },
        })
      ).toEqual({ allowed: false, reason: 'moduleCapabilityExceeded' });
    }

    // Incomplete constraint manifests fail closed (moduleConstraintIncomplete)
    expect(
      evaluateInternalModuleConstraints(
        { allowedKinds: ['personal_sign'] },
        {
          origin: 'rabby://terminal/gas-account',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'personal_sign',
          payload: { chainId: 1, message: VALID_LOGIN_MSG },
        }
      )
    ).toEqual({ allowed: false, reason: 'moduleConstraintIncomplete' });
    expect(
      evaluateInternalModuleConstraints(
        { allowedKinds: ['eth_signTypedData_v4'] },
        {
          origin: 'rabby://terminal/trade',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_signTypedData_v4',
          payload: {
            chainId: 1,
            primaryType: 'Permit',
            domainName: 'USDC',
            messageSummary: '{}',
          },
        }
      )
    ).toEqual({ allowed: false, reason: 'moduleConstraintIncomplete' });
    expect(
      evaluateInternalModuleConstraints(
        { allowedKinds: ['eth_sendTransaction'] },
        {
          origin: 'rabby://terminal/trade',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: { chainId: 1, to: ETH_DEPOSIT, value: '0x1' },
        }
      )
    ).toEqual({ allowed: false, reason: 'moduleConstraintIncomplete' });

    // Contract creation forbidden by default, allowed only when explicitly enabled
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 1, to: '' as `0x${string}`, value: '0x0' },
      })
    ).toEqual({ allowed: false, reason: 'moduleContractCreationForbidden' });
    expect(
      evaluateInternalModuleConstraints(
        {
          allowedKinds: ['eth_sendTransaction'],
          transaction: { allowContractCreation: true },
        },
        {
          origin: 'rabby://terminal/trade',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: { chainId: 1, to: '' as `0x${string}`, value: '0x0' },
        }
      )
    ).toEqual({ allowed: true });

    // Invalid / negative tx values fail closed
    for (const badValue of ['not-a-number', '-1']) {
      expect(
        evaluateInternalModuleConstraints(gasConstraints, {
          origin: 'rabby://terminal/gas-account',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: { chainId: 1, to: ETH_DEPOSIT, value: badValue },
        })
      ).toEqual({ allowed: false, reason: 'moduleInvalidTxValue' });
    }

    // ERC-20 transfer ABI edge cases: dirty high 12 address bytes, wrong length, zero amount
    const dirtyAddrTransfer =
      '0xa9059cbb' +
      '0'.repeat(22) +
      'ff' +
      ETH_DEPOSIT.slice(2).toLowerCase() +
      '1'.padStart(64, '0');
    const zeroAmountTransfer = encodeAddrUint('0xa9059cbb', ETH_DEPOSIT, '0');
    const shortTransfer = '0xa9059cbb' + '00'.repeat(10);
    for (const badData of [
      dirtyAddrTransfer,
      zeroAmountTransfer,
      shortTransfer,
    ]) {
      expect(
        evaluateInternalModuleConstraints(gasConstraints, {
          origin: 'rabby://terminal/gas-account',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: { chainId: 1, to: USDC, value: '0x0', data: badData },
        })
      ).toEqual({ allowed: false, reason: 'moduleMalformedCalldata' });
    }

    // ERC-20 approve with ETH value or malformed calldata
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x1',
          data: encodeAddrUint('0x095ea7b3', RELAY_ETH_SPENDER, '10'),
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleUnexpectedNativeValue' });
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: '0x095ea7b3' + '00'.repeat(10),
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleMalformedCalldata' });

    // Unknown chainId returns empty whitelists and denies all Gas Account txs
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 999_999,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 999_999, to: ETH_DEPOSIT, value: '0x1' },
      })
    ).toEqual({ allowed: false, reason: 'moduleRecipientNotAllowed' });
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 999_999,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 999_999,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0x095ea7b3', RELAY_ETH_SPENDER, '10'),
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleSpenderNotAllowed' });
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 999_999,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 999_999,
          to: RELAY_ETH_ROUTER,
          value: '0x0',
          data: '0xdeadbeef00',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleContractTargetNotAllowed' });

    // Empty transaction rule ({}) fails closed across all 4 tx shapes
    const emptyTxRule: InternalModuleConstraints = {
      allowedKinds: ['eth_sendTransaction'],
      transaction: {},
    };
    expect(
      evaluateInternalModuleConstraints(emptyTxRule, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: { chainId: 1, to: ETH_DEPOSIT, value: '0x1' },
      })
    ).toEqual({ allowed: false, reason: 'moduleRecipientNotAllowed' });
    expect(
      evaluateInternalModuleConstraints(emptyTxRule, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0xa9059cbb', ETH_DEPOSIT, '1'),
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleRecipientNotAllowed' });
    expect(
      evaluateInternalModuleConstraints(emptyTxRule, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: USDC,
          value: '0x0',
          data: encodeAddrUint('0x095ea7b3', RELAY_ETH_SPENDER, '1'),
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleSpenderNotAllowed' });
    expect(
      evaluateInternalModuleConstraints(emptyTxRule, {
        origin: 'rabby://terminal/trade',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x0',
          data: '0xdeadbeef00',
        },
      })
    ).toEqual({ allowed: false, reason: 'moduleContractTargetNotAllowed' });

    // findChain throwing falls back cleanly to built-in chain enum map
    const spy = jest.spyOn(chainUtils, 'findChain').mockImplementation(() => {
      throw new Error('chain store not ready');
    });
    try {
      expect(
        evaluateInternalModuleConstraints(gasConstraints, {
          origin: 'rabby://terminal/gas-account',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: { chainId: 1, to: ETH_DEPOSIT, value: '0x1' },
        })
      ).toEqual({ allowed: true, actionTitle: 'Deposit to Gas Account' });
    } finally {
      spy.mockRestore();
    }

    // actionLabels map each verified branch (approve, revoke, bridge call, typedData, contractCreation, customVerify)
    const zeroApproveData = encodeAddrUint(
      '0x095ea7b3',
      RELAY_ETH_SPENDER,
      '0x0'
    );
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RANDOM_ADDR,
          value: '0x0',
          data: zeroApproveData,
        },
      })
    ).toEqual({ allowed: true, actionTitle: 'Revoke Token Approval' });

    const approveData = encodeAddrUint(
      '0x095ea7b3',
      RELAY_ETH_SPENDER,
      '0x1f4'
    );
    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RANDOM_ADDR,
          value: '0x0',
          data: approveData,
        },
      })
    ).toEqual({ allowed: true, actionTitle: 'Token Approval' });

    expect(
      evaluateInternalModuleConstraints(gasConstraints, {
        origin: 'rabby://terminal/gas-account',
        accountRef: ACCOUNT,
        chainId: 1,
        signerKind: 'software',
        signingKind: 'eth_sendTransaction',
        payload: {
          chainId: 1,
          to: RELAY_ETH_ROUTER,
          value: '0x0',
          data: '0x12345678',
        },
      })
    ).toEqual({ allowed: true, actionTitle: 'Bridge to Gas Account' });

    expect(
      evaluateInternalModuleConstraints(
        {
          allowedKinds: ['eth_sendTransaction'],
          transaction: { allowContractCreation: true },
          actionLabels: { contractCreation: 'Deploy Vault' },
          customVerify: () => ({ allowed: true }),
        },
        {
          origin: 'rabby://terminal/custom',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: {
            chainId: 1,
            to: '' as `0x${string}`,
            value: '0x0',
            data: '0x60806040',
          },
        }
      )
    ).toEqual({ allowed: true, actionTitle: 'Deploy Vault' });

    expect(
      evaluateInternalModuleConstraints(
        {
          allowedKinds: ['eth_sendTransaction'],
          transaction: {
            allowedApproveSpenders: () => [RELAY_ETH_SPENDER],
          },
          actionLabels: { erc20Approve: 'Approve Spender' },
          customVerify: () => ({ allowed: true, actionTitle: 'Custom Title' }),
        },
        {
          origin: 'rabby://terminal/custom',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: {
            chainId: 1,
            to: RANDOM_ADDR,
            value: '0x0',
            data: zeroApproveData,
          },
        }
      )
    ).toEqual({ allowed: true, actionTitle: 'Custom Title' });

    expect(
      evaluateInternalModuleConstraints(
        {
          allowedKinds: ['eth_signTypedData_v4'],
          typedData: { allowedPrimaryTypes: ['Order'] },
          actionLabels: { typedData: 'Place Perps Order' },
        },
        {
          origin: 'rabby://terminal/perps',
          accountRef: ACCOUNT,
          chainId: 1,
          signerKind: 'software',
          signingKind: 'eth_signTypedData_v4',
          payload: {
            chainId: 1,
            primaryType: 'Order',
            domainName: 'Exchange',
            messageSummary: '{}',
          },
        }
      )
    ).toEqual({ allowed: true, actionTitle: 'Place Perps Order' });
  });

  it('enforces automatic manifest contract gate across every registered module', () => {
    // 1. DEFAULT_TERMINAL_ALLOWLIST.internalModules must never drift from INTERNAL_SIGNING_MODULES
    expect(DEFAULT_TERMINAL_ALLOWLIST.internalModules).toEqual(
      REGISTERED_INTERNAL_MODULE_ORIGINS
    );

    const allKinds = Object.keys(SIGNING_REGISTRY) as TerminalSigningKind[];
    const dummyPayload: Record<TerminalSigningKind, Record<string, unknown>> = {
      eth_sendTransaction: { chainId: 1, to: RANDOM_ADDR, value: '0x1' },
      erc20_approve: {
        chainId: 1,
        token: USDC,
        spender: RANDOM_ADDR,
        amount: '1',
      },
      personal_sign: { chainId: 1, message: 'probe' },
      eth_signTypedData_v1: {
        chainId: 1,
        messageSummary: '[{"type":"string","name":"Message","value":"probe"}]',
      },
      eth_signTypedData_v3: {
        chainId: 1,
        primaryType: 'Probe',
        domainName: 'Probe',
        messageSummary: '{}',
      },
      eth_signTypedData_v4: {
        chainId: 1,
        primaryType: 'Probe',
        domainName: 'Probe',
        messageSummary: '{}',
      },
      eip7702_authorization: {
        chainId: 1,
        delegateAddress: RANDOM_ADDR,
        nonce: 1,
      },
      perps_order: {
        chainId: 1,
        market: 'ETH',
        side: 'buy',
        size: '1',
        price: '1000',
        nonce: 1,
      },
      perps_cancel: { chainId: 1, market: 'ETH', orderId: '1', nonce: 1 },
      perps_withdraw: {
        chainId: 1,
        asset: 'USDC',
        amount: '1',
        destination: RANDOM_ADDR,
      },
      approve_agent: { chainId: 1, agentAddress: RANDOM_ADDR },
    };

    for (const [origin, manifest] of Object.entries(INTERNAL_SIGNING_MODULES)) {
      expect(manifest.origin).toBe(origin);
      expect(manifest.label.trim().length).toBeGreaterThan(0);
      if (!manifest.constraints) continue;

      const { allowedKinds } = manifest.constraints;
      expect(allowedKinds.length).toBeGreaterThan(0);
      expect(new Set(allowedKinds).size).toBe(allowedKinds.length);

      // Every enabled kind MUST declare its corresponding constraint block
      if (allowedKinds.includes('personal_sign')) {
        expect(manifest.constraints.personalSign).toBeDefined();
      }
      if (allowedKinds.includes('eth_signTypedData_v4')) {
        expect(manifest.constraints.typedData).toBeDefined();
      }
      if (allowedKinds.includes('eth_sendTransaction')) {
        expect(manifest.constraints.transaction).toBeDefined();
      }

      // Every undeclared signing kind MUST be hard-denied
      for (const kind of allKinds) {
        if (allowedKinds.includes(kind)) continue;
        expect(
          evaluateInternalModuleConstraints(manifest.constraints, {
            origin,
            accountRef: ACCOUNT,
            chainId: 1,
            signerKind: 'software',
            signingKind: kind,
            payload: dummyPayload[kind] as never,
          })
        ).toEqual({ allowed: false, reason: 'moduleCapabilityExceeded' });
      }
    }
  });

  it('prevents src/ui/terminal from bypassing internalSigningBridge via legacy popup signing APIs', () => {
    const terminalRoot = path.resolve(__dirname, '../../src/ui/terminal');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(terminalRoot);
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns: { label: string; regex: RegExp }[] = [
      {
        label: 'legacy mini/direct sign import',
        regex: /\b(?:MiniApproval|MiniPersonalMessgae|MiniSignPersonalMessage|MiniSignTx|useMiniApproval|useMiniApprovalDirectSign|sendPersonalMessage|SignatureSteps)\b/,
      },
      {
        label: 'legacy direct wallet signing RPC',
        regex: /\bwallet\.(?:sendRequest|signPersonalMessage|signTypedData|signTransaction|sendToken|approveToken|dexSwap|bridgeToken|revokeNFTApprove|revokeTokenApprove)\s*\(/,
      },
    ];

    const stripComments = (source: string) =>
      source
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/\/\/[^\n]*/g, '');

    const violations: string[] = [];
    for (const file of files) {
      const rel = path.relative(path.resolve(__dirname, '../..'), file);
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const lines = code.split(/\r?\n/);

      lines.forEach((line, idx) => {
        for (const { label, regex } of forbiddenPatterns) {
          if (regex.test(line)) {
            violations.push(`${rel}:${idx + 1} [${label}] -> ${line.trim()}`);
          }
        }
      });

      if (
        rel
          .split(path.sep)
          .join('/')
          .startsWith('src/ui/terminal/pages/Perps/') &&
        /(?:views\/(?:DesktopPerps|Perps)|state\/perps|\bgetOrCreatePerpsAgentWallet\b)/.test(
          code
        )
      ) {
        violations.push(
          rel + ' imports legacy Perps state or uses an agent key'
        );
      }
      // Terminal wallet signing calls must explicitly opt in.
      for (const method of [
        'signGasAccount',
        'submitGasAccountDepositTxs',
        'signPerpsTypedData',
        'submitPerpsDepositTxs',
      ]) {
        const callRegex = new RegExp(`\\bwallet\\.${method}\\s*\\(`, 'g');
        let match: RegExpExecArray | null;
        while ((match = callRegex.exec(code)) !== null) {
          const slice = code.slice(match.index, match.index + 400);
          if (!/useTerminalSigning\s*:\s*true\b/.test(slice)) {
            const lineNum = code.slice(0, match.index).split(/\r?\n/).length;
            violations.push(
              `${rel}:${lineNum} [missing useTerminalSigning: true on wallet.${method}]`
            );
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('fails closed on wallet Perps Terminal signing methods for unsupported accounts', () => {
    const walletSource = fs.readFileSync(
      path.resolve(__dirname, '../../src/background/controller/wallet.ts'),
      'utf8'
    );
    const typedDataBlock = walletSource.slice(
      walletSource.indexOf('signPerpsTypedData = async'),
      walletSource.indexOf('submitPerpsDepositTxs = async')
    );
    const depositBlock = walletSource.slice(
      walletSource.indexOf('submitPerpsDepositTxs = async'),
      walletSource.indexOf('createPerpsAgentWallet = async')
    );
    expect(typedDataBlock).toContain(
      'if (!internalSigningBridge.canUseInternalTerminalSigning(account))'
    );
    expect(depositBlock).toMatch(
      /useTerminalSigning\s*&&\s*!internalSigningBridge\.canUseInternalTerminalSigning\(account\)/
    );
    expect(depositBlock).not.toContain('const routeThroughTerminal =');
  });
});
