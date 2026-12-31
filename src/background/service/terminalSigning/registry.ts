import { z } from 'zod';
import { inferTxTitleFromCalldata } from './txTitle';
import type { TerminalRiskLevel } from './types';

export type TerminalSigningKind =
  | 'eth_sendTransaction'
  | 'erc20_approve'
  | 'personal_sign'
  | 'eth_signTypedData_v1'
  | 'eth_signTypedData_v3'
  | 'eth_signTypedData_v4'
  | 'eip7702_authorization'
  | 'perps_order'
  | 'perps_cancel'
  | 'perps_withdraw'
  | 'approve_agent';

export interface TerminalSigningTarget {
  contractAddress?: string;
  spender?: string;
  delegateAddress?: string;
  agentAddress?: string;
}

const chainId = z.int().positive();
const nonce = z.int().nonnegative();
const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .toLowerCase();
const label = z.string().min(1).max(128).regex(/\S/);
const message = z.string().min(1).max(2048);
const decimal = z
  .string()
  .max(100)
  .regex(/^\d+(?:\.\d+)?$/);
const maxUint256 = (1n << 256n) - 1n;
const quantity = z
  .string()
  .max(78)
  .regex(/^(?:\d+|0x[0-9a-fA-F]+)$/)
  .pipe(z.string().refine((value) => BigInt(value) <= maxUint256));
const unlimited = (amount: string) =>
  amount === 'unlimited' || BigInt(amount) === maxUint256;

function defineKind<S extends z.ZodObject>(
  schema: S,
  spec: {
    scopeConstraint: 'any' | 'internalOnly';
    defaultRiskLevel: TerminalRiskLevel;
    fastSignCapable: boolean;
    formatSummary(payload: z.output<S>): { title: string; description: string };
    extractTarget(payload: z.output<S>): TerminalSigningTarget;
    isUnlimited?(payload: z.output<S>): boolean;
  }
) {
  return {
    schema,
    ...spec,
    // Keep the schema and all consumers of its output correlated at dispatch.
    inspect(raw: unknown) {
      const result = schema.safeParse(raw);
      if (!result.success) return;
      const payload = result.data;
      return {
        payload,
        summary: spec.formatSummary(payload),
        target: spec.extractTarget(payload),
        fastSignCapable: spec.fastSignCapable && !spec.isUnlimited?.(payload),
      };
    },
  };
}

const showNonce = (value?: number) =>
  value === undefined ? '' : ` · nonce ${value}`;

export const SIGNING_REGISTRY = {
  eth_sendTransaction: defineKind(
    z.strictObject({
      chainId,
      to: address,
      value: quantity,
      data: z
        .string()
        .regex(/^0x(?:[0-9a-fA-F]{2})*$/)
        .optional(),
      nonce: nonce.optional(),
      maxFeePerGas: quantity.optional(),
    }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'medium',
      fastSignCapable: true,
      formatSummary: ({ to, value, data, nonce, maxFeePerGas }) => ({
        title:
          inferTxTitleFromCalldata({ to, value, data }) ?? 'Send transaction',
        description:
          `${value} wei to ${to}${showNonce(nonce)}` +
          (maxFeePerGas ? ` · max fee per gas ${maxFeePerGas} wei` : '') +
          (data ? ` · data ${data}` : ''),
      }),
      extractTarget: ({ to }) => ({ contractAddress: to }),
    }
  ),
  erc20_approve: defineKind(
    z.strictObject({
      chainId,
      token: address,
      spender: address,
      amount: z.union([quantity, z.literal('unlimited')]),
      nonce: nonce.optional(),
    }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'high',
      fastSignCapable: true,
      isUnlimited: ({ amount }) => unlimited(amount),
      formatSummary: ({ token, spender, amount, nonce }) => ({
        title: unlimited(amount)
          ? 'Unlimited token approval'
          : 'Approve token spending',
        description: `Token ${token} · spender ${spender} · amount ${amount}${showNonce(
          nonce
        )}`,
      }),
      extractTarget: ({ token, spender }) => ({
        contractAddress: token,
        spender,
      }),
    }
  ),
  personal_sign: defineKind(z.strictObject({ chainId, message }), {
    scopeConstraint: 'any',
    defaultRiskLevel: 'medium',
    fastSignCapable: false,
    formatSummary: ({ message }) => ({
      title: 'Sign message',
      description: JSON.stringify(message),
    }),
    extractTarget: () => ({}),
  }),
  eth_signTypedData_v1: defineKind(
    z.strictObject({
      chainId,
      messageSummary: message,
    }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'medium',
      fastSignCapable: false,
      formatSummary: ({ messageSummary }) => ({
        title: 'Sign typed data (V1)',
        description: messageSummary,
      }),
      extractTarget: () => ({}),
    }
  ),
  eth_signTypedData_v3: defineKind(
    z.strictObject({
      chainId,
      primaryType: label,
      domainName: label.optional(),
      verifyingContract: address.optional(),
      messageSummary: message,
    }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'medium',
      fastSignCapable: true,
      formatSummary: ({
        primaryType,
        domainName,
        verifyingContract,
        messageSummary,
      }) => ({
        title: `Sign typed data · ${primaryType}`,
        description: `Domain ${domainName ?? 'unspecified'} · contract ${
          verifyingContract ?? 'unspecified'
        } · ${messageSummary}`,
      }),
      extractTarget: ({ verifyingContract }) => ({
        contractAddress: verifyingContract,
      }),
    }
  ),
  eth_signTypedData_v4: defineKind(
    z.strictObject({
      chainId,
      primaryType: label,
      domainName: label,
      verifyingContract: address.optional(),
      messageSummary: message,
    }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'medium',
      fastSignCapable: true,
      formatSummary: ({
        primaryType,
        domainName,
        verifyingContract,
        messageSummary,
      }) => ({
        title: `Sign typed data · ${primaryType}`,
        description: `Domain ${domainName} · contract ${
          verifyingContract ?? 'unspecified'
        } · ${messageSummary}`,
      }),
      extractTarget: ({ verifyingContract }) => ({
        contractAddress: verifyingContract,
      }),
    }
  ),
  eip7702_authorization: defineKind(
    z.strictObject({ chainId, delegateAddress: address, nonce }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'high',
      fastSignCapable: false,
      formatSummary: ({ delegateAddress, nonce }) => ({
        title: 'Delegate account code',
        description: `Delegate ${delegateAddress}${showNonce(nonce)}`,
      }),
      extractTarget: ({ delegateAddress }) => ({ delegateAddress }),
    }
  ),
  perps_order: defineKind(
    z.strictObject({
      chainId,
      market: label,
      side: z.enum(['buy', 'sell']),
      size: decimal,
      price: decimal,
      nonce,
    }),
    {
      scopeConstraint: 'internalOnly',
      defaultRiskLevel: 'medium',
      fastSignCapable: true,
      formatSummary: ({ market, side, size, price, nonce }) => ({
        title: 'Place perpetual order',
        description: `${side} ${size} ${market} at ${price}${showNonce(nonce)}`,
      }),
      extractTarget: () => ({}),
    }
  ),
  perps_cancel: defineKind(
    z.strictObject({ chainId, market: label, orderId: label, nonce }),
    {
      scopeConstraint: 'internalOnly',
      defaultRiskLevel: 'medium',
      fastSignCapable: true,
      formatSummary: ({ market, orderId, nonce }) => ({
        title: 'Cancel perpetual order',
        description: `${market} · order ${orderId}${showNonce(nonce)}`,
      }),
      extractTarget: () => ({}),
    }
  ),
  perps_withdraw: defineKind(
    z.strictObject({
      chainId,
      asset: label,
      amount: decimal,
      destination: address,
    }),
    {
      scopeConstraint: 'internalOnly',
      defaultRiskLevel: 'medium',
      fastSignCapable: false,
      formatSummary: ({ asset, amount, destination }) => ({
        title: 'Withdraw funds',
        description: `${amount} ${asset} to ${destination}`,
      }),
      extractTarget: ({ destination }) => ({ contractAddress: destination }),
    }
  ),
  approve_agent: defineKind(
    z.strictObject({
      chainId,
      agentAddress: address,
      agentName: label.optional(),
    }),
    {
      scopeConstraint: 'any',
      defaultRiskLevel: 'high',
      fastSignCapable: false,
      formatSummary: ({ agentAddress, agentName }) => ({
        title: 'Authorize agent',
        description: agentName
          ? `${agentAddress} · ${agentName}`
          : agentAddress,
      }),
      extractTarget: ({ agentAddress }) => ({ agentAddress }),
    }
  ),
} as const;

export type TerminalSigningData = {
  [K in TerminalSigningKind]: {
    readonly signingKind: K;
    readonly payload: z.input<typeof SIGNING_REGISTRY[K]['schema']>;
  };
}[TerminalSigningKind];

export function isSigningKind(value: unknown): value is TerminalSigningKind {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(SIGNING_REGISTRY, value)
  );
}

function assertNever(value: never): never {
  throw new Error(`Unsupported signing kind: ${value}`);
}

// Preserve the underlying operation alongside a protocol-specific action.
export function signingOperation(kind: keyof typeof SIGNING_REGISTRY) {
  switch (kind) {
    case 'eth_sendTransaction':
    case 'erc20_approve':
      return 'eth_sendTransaction';
    case 'personal_sign':
    case 'eth_signTypedData_v1':
    case 'eth_signTypedData_v3':
    case 'eip7702_authorization':
      return kind;
    case 'eth_signTypedData_v4':
    case 'perps_order':
    case 'perps_cancel':
    case 'perps_withdraw':
    case 'approve_agent':
      return 'eth_signTypedData_v4';
    default:
      return assertNever(kind);
  }
}
