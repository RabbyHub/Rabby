/** @jest-environment node */
import { getBridgeRouter, getBridgeSpender } from '@rabby-wallet/rabby-bridge';
import { L2_DEPOSIT_ADDRESS_MAP } from '@/constant/gas-account';
import {
  DEFAULT_TERMINAL_ALLOWLIST,
  evaluateInternalModuleConstraints,
  evaluateSigningPolicy,
} from '@/background/service/terminalSigning';
import type { InternalModuleConstraints } from '@/background/service/terminalSigning';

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
      policyVersion: 1,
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
  });
});
