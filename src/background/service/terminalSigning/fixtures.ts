import { cloneTerminalAllowlist } from './allowlist';
import type { TerminalAllowlistConfig } from './allowlist';
import type { TerminalSigningData } from './registry';
import type {
  TerminalPolicyDecision,
  TerminalRiskLevel,
  TerminalSigningContext,
  TypedTerminalSigningInput,
} from './types';

export interface TerminalSigningFixture {
  readonly id: string;
  readonly label: string;
  readonly category:
    | 'transaction'
    | 'message'
    | 'perps'
    | 'permission'
    | 'policy';
  readonly expectedDecision: TerminalPolicyDecision;
  readonly expectedRiskLevel: TerminalRiskLevel;
  readonly input: TypedTerminalSigningInput;
}

const external = {
  origin: 'https://app.uniswap.org',
  scope: 'external',
  chainId: 1,
  accountRef: 'account-1',
  signerKind: 'software',
} as const;
const internal = {
  ...external,
  scope: 'internal',
  origin: 'rabby://terminal/perps',
} as const;
const router = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const verifier = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const unknownAddress = '0xcccccccccccccccccccccccccccccccccccccccc';
const blocked = '0xdddddddddddddddddddddddddddddddddddddddd';
export const TERMINAL_FIXTURE_ALLOWLIST: TerminalAllowlistConfig = {
  ...cloneTerminalAllowlist(),
  trustedDappOrigins: [external.origin, 'https://app.hyperliquid.xyz'],
  contractsByChain: {
    1: {
      [router]: {
        label: 'Synthetic router',
        allowedKinds: ['eth_sendTransaction', 'erc20_approve'],
        allowFastSign: true,
      },
      [verifier]: {
        label: 'Synthetic verifier',
        allowedKinds: ['eth_signTypedData_v3', 'eth_signTypedData_v4'],
      },
    },
  },
  blockedAddresses: [blocked],
};

const transaction = {
  chainId: 1,
  to: router,
  value: '1000',
  nonce: 5,
  maxFeePerGas: '2000000000',
  data: '0x',
};
const approval = {
  chainId: 1,
  token: verifier,
  spender: router,
  amount: '1000000',
};
const order = {
  chainId: 1,
  market: 'ETH-USD',
  side: 'buy',
  size: '0.1',
  price: '2000',
  nonce: 41,
} as const;

export const TERMINAL_SIGNING_FIXTURES: readonly TerminalSigningFixture[] = [
  {
    id: 'matched-transaction',
    label: 'Trusted router transaction',
    category: 'transaction',
    expectedDecision: 'review',
    expectedRiskLevel: 'medium',
    input: {
      ...external,
      signingKind: 'eth_sendTransaction',
      payload: transaction,
    },
  },
  {
    id: 'matched-approval',
    label: 'Limited router allowance',
    category: 'permission',
    expectedDecision: 'review',
    expectedRiskLevel: 'high',
    input: { ...external, signingKind: 'erc20_approve', payload: approval },
  },
  {
    id: 'unknown-spender',
    label: 'Unknown token spender',
    category: 'permission',
    expectedDecision: 'review',
    expectedRiskLevel: 'high',
    input: {
      ...external,
      signingKind: 'erc20_approve',
      payload: { ...approval, spender: unknownAddress },
    },
  },
  {
    id: 'unlimited-approval',
    label: 'Unlimited router allowance',
    category: 'permission',
    expectedDecision: 'review',
    expectedRiskLevel: 'high',
    input: {
      ...external,
      signingKind: 'erc20_approve',
      payload: { ...approval, amount: 'unlimited' },
    },
  },
  {
    id: 'personal-message',
    label: 'Personal message',
    category: 'message',
    expectedDecision: 'review',
    expectedRiskLevel: 'medium',
    input: {
      ...external,
      signingKind: 'personal_sign',
      payload: { chainId: 1, message: 'Synthetic login request #1' },
    },
  },
  {
    id: 'typed-data-v1',
    label: 'Legacy typed data (V1)',
    category: 'message',
    expectedDecision: 'review',
    expectedRiskLevel: 'medium',
    input: {
      ...external,
      signingKind: 'eth_signTypedData_v1',
      payload: {
        chainId: 1,
        messageSummary: JSON.stringify([
          { type: 'string', name: 'Message', value: 'Synthetic V1 login #1' },
        ]),
      },
    },
  },
  {
    id: 'typed-data-v3',
    label: 'Allowlisted verifier (V3) with manual review',
    category: 'message',
    expectedDecision: 'review',
    expectedRiskLevel: 'medium',
    input: {
      ...external,
      signingKind: 'eth_signTypedData_v3',
      payload: {
        chainId: 1,
        primaryType: 'Login',
        domainName: 'Terminal Demo',
        verifyingContract: verifier,
        messageSummary: 'Authenticate session #1',
      },
    },
  },
  {
    id: 'typed-data',
    label: 'Allowlisted verifier with manual review',
    category: 'message',
    expectedDecision: 'review',
    expectedRiskLevel: 'medium',
    input: {
      ...external,
      signingKind: 'eth_signTypedData_v4',
      payload: {
        chainId: 1,
        primaryType: 'Login',
        domainName: 'Terminal Demo',
        verifyingContract: verifier,
        messageSummary: 'Authenticate session #1',
      },
    },
  },
  {
    id: 'delegation',
    label: 'EIP-7702 account delegation',
    category: 'permission',
    expectedDecision: 'review',
    expectedRiskLevel: 'high',
    input: {
      ...external,
      signingKind: 'eip7702_authorization',
      payload: { chainId: 1, delegateAddress: router, nonce: 7 },
    },
  },
  {
    id: 'perps-order',
    label: 'Place a perpetual order',
    category: 'perps',
    expectedDecision: 'deny',
    expectedRiskLevel: 'critical',
    input: { ...internal, signingKind: 'perps_order', payload: order },
  },
  {
    id: 'perps-cancel',
    label: 'Cancel a perpetual order',
    category: 'perps',
    expectedDecision: 'deny',
    expectedRiskLevel: 'critical',
    input: {
      ...internal,
      signingKind: 'perps_cancel',
      payload: {
        chainId: 1,
        market: order.market,
        orderId: 'demo-41',
        nonce: 42,
      },
    },
  },
  {
    id: 'perps-withdraw',
    label: 'Withdraw synthetic funds',
    category: 'perps',
    expectedDecision: 'deny',
    expectedRiskLevel: 'critical',
    input: {
      ...internal,
      signingKind: 'perps_withdraw',
      payload: {
        chainId: 1,
        asset: 'USDC',
        amount: '25',
        destination: unknownAddress,
      },
    },
  },
  {
    id: 'approve-agent',
    label: 'Grant agent access',
    category: 'permission',
    expectedDecision: 'review',
    expectedRiskLevel: 'high',
    input: {
      ...external,
      signingKind: 'approve_agent',
      payload: { chainId: 1, agentAddress: router, agentName: 'Demo agent' },
    },
  },
  {
    id: 'agent-self',
    label: 'Agent self-signing',
    category: 'policy',
    expectedDecision: 'unavailable',
    expectedRiskLevel: 'high',
    input: {
      ...internal,
      signingKind: 'perps_order',
      payload: order,
      agentSelfSigning: true,
    },
  },
  {
    id: 'blocked-target',
    label: 'Blocked recipient',
    category: 'policy',
    expectedDecision: 'deny',
    expectedRiskLevel: 'critical',
    input: {
      ...external,
      signingKind: 'eth_sendTransaction',
      payload: { ...transaction, to: blocked },
    },
  },
  {
    id: 'external-perps',
    label: 'External caller requests internal order',
    category: 'policy',
    expectedDecision: 'deny',
    expectedRiskLevel: 'critical',
    input: { ...external, signingKind: 'perps_order', payload: order },
  },
  {
    id: 'untrusted-module',
    label: 'Unrecognized internal module',
    category: 'policy',
    expectedDecision: 'deny',
    expectedRiskLevel: 'critical',
    input: {
      ...internal,
      origin: 'rabby://terminal/unknown',
      signingKind: 'perps_order',
      payload: order,
    },
  },
];

export type TerminalFixtureOverrides = Partial<TerminalSigningContext> & {
  payload?: Partial<TerminalSigningData['payload']>;
};

export function buildFixtureInput(
  id: string,
  overrides: TerminalFixtureOverrides = {}
): TypedTerminalSigningInput {
  const fixture = TERMINAL_SIGNING_FIXTURES.find((item) => item.id === id);
  if (!fixture) throw new Error(`Unknown terminal signing fixture: ${id}`);
  const { input } = fixture;
  const { payload, ...context } = overrides;
  // Payloads contain primitives only. The registry validates overrides at submission.
  return {
    ...input,
    ...context,
    payload: {
      ...input.payload,
      chainId: context.chainId ?? input.chainId,
      ...payload,
    },
  } as TypedTerminalSigningInput;
}
