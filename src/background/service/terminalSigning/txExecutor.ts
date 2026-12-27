import { toTerminalTx } from './gasPayment';
import type { createGasPayment, BackendSubmit } from './gasPayment';
import type { TerminalDecideOptions } from './types';
import { Common } from '@ethereumjs/common';
import { TransactionFactory } from '@ethereumjs/tx';
import type { TypedTransaction } from '@ethereumjs/tx';
import { bytesToHex, hexToBytes } from '@ethereumjs/util';
import { z } from 'zod';
import type keyringService from '../keyring';
import { SIGNING_REGISTRY } from './registry';
import type { TerminalGasOverride, TerminalSignerExecutor } from './types';

const kind = 'eth_sendTransaction';
const spec = SIGNING_REGISTRY[kind];
const quantity = spec.schema.shape.value;
const MAX_OVERRIDE_GAS_LIMIT = 30_000_000n;
const MIN_OVERRIDE_GAS_LIMIT = 21_000n;

export const terminalGasOverrideSchema = z
  .strictObject({
    gasLimit: quantity.optional(),
    gasPrice: quantity.optional(),
    maxFeePerGas: quantity.optional(),
    maxPriorityFeePerGas: quantity.optional(),
  })
  .refine(
    (o) =>
      o.gasPrice === undefined ||
      (o.maxFeePerGas === undefined && o.maxPriorityFeePerGas === undefined),
    'Conflicting legacy and EIP-1559 gas override fields'
  )
  .refine(
    (o) =>
      o.gasLimit === undefined ||
      (BigInt(o.gasLimit) >= MIN_OVERRIDE_GAS_LIMIT &&
        BigInt(o.gasLimit) <= MAX_OVERRIDE_GAS_LIMIT),
    'Gas limit out of valid range'
  )
  .refine(
    (o) => o.gasPrice === undefined || BigInt(o.gasPrice) > 0n,
    'Gas price must be positive'
  )
  .refine(
    (o) => o.maxFeePerGas === undefined || BigInt(o.maxFeePerGas) > 0n,
    'Max fee per gas must be positive'
  )
  .refine(
    (o) =>
      o.maxFeePerGas === undefined ||
      o.maxPriorityFeePerGas === undefined ||
      BigInt(o.maxPriorityFeePerGas) <= BigInt(o.maxFeePerGas),
    'Max priority fee cannot exceed max fee'
  );

export function validateTerminalGasOverride(
  raw: unknown
): TerminalGasOverride | undefined {
  const parsed = terminalGasOverrideSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}
const txType = z.union([z.literal(0), z.literal(2)]);
const wireQuantity = z.union([
  quantity,
  z.int().nonnegative().transform(String),
]);
const wireTx = z.strictObject({
  from: spec.schema.shape.to,
  to: spec.schema.shape.to,
  chainId: wireQuantity.optional(),
  nonce: wireQuantity.optional(),
  value: z.union([wireQuantity, z.literal('0x'), z.literal('')]).optional(),
  data: z.string().optional(),
  input: z.string().optional(),
  gas: wireQuantity.optional(),
  gasLimit: wireQuantity.optional(),
  gasPrice: wireQuantity.optional(),
  maxFeePerGas: wireQuantity.optional(),
  maxPriorityFeePerGas: wireQuantity.optional(),
  type: wireQuantity.transform(Number).pipe(txType).optional(),
});

// Parse before detaching the popup. Unsupported envelopes and conflicting
// aliases must never silently become a different transaction.
export function parseTerminalTx(raw: unknown, chainId: number) {
  const tx = wireTx.parse(raw);
  if (
    (tx.chainId !== undefined && Number(tx.chainId) !== chainId) ||
    (tx.data !== undefined && tx.input !== undefined && tx.data !== tx.input) ||
    (tx.gas !== undefined &&
      tx.gasLimit !== undefined &&
      BigInt(tx.gas) !== BigInt(tx.gasLimit))
  )
    throw new Error('Conflicting transaction fields');
  const payload = spec.schema.parse({
    chainId,
    to: tx.to,
    value: !tx.value || tx.value === '0x' ? '0x0' : tx.value,
    data: (tx.data ?? tx.input) || undefined,
    nonce: tx.nonce === undefined ? undefined : Number(tx.nonce),
    maxFeePerGas: tx.maxFeePerGas,
  });
  return {
    payload,
    from: tx.from,
    gas: tx.gas ?? tx.gasLimit,
    gasPrice: tx.gasPrice,
    maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
    type: tx.type,
  };
}

const binding = z.strictObject({
  signingKind: z.literal(kind),
  requestId: z.string().min(1),
  revision: z.int().positive(),
  accountRef: z.string().regex(/^0x[0-9a-f]{40}$/),
  keyringType: z.enum(['Simple Key Pair', 'HD Key Tree']),
  payload: spec.schema,
  from: spec.schema.shape.to,
  gas: quantity.optional(),
  gasPrice: quantity.optional(),
  maxPriorityFeePerGas: quantity.optional(),
  type: txType.optional(),
});
export type KeyringTxPayload = z.input<typeof binding>;

export async function preparePayment(
  network: TxNetwork,
  tx: TypedTransaction,
  options?: TerminalDecideOptions & { approvalId?: string }
) {
  if (!options?.payment) {
    if (network.nativeSubmit)
      throw new Error('Explicit native payment required');
    return;
  }
  if (!network.payment || !options.approvalId)
    throw new Error('Unsupported gas payment');
  if (options.payment.method === 'native') return network.nativeSubmit;
  const submit = await network.payment.prepare(
    tx,
    options.payment,
    options.approvalId
  );
  if (typeof submit !== 'function') throw new Error('Missing gas submission');
  return submit;
}
export interface TxNetwork {
  beforeSign?(): void;
  beforeBroadcast?(): void;
  nativeSubmit?: BackendSubmit;
  payment?: ReturnType<typeof createGasPayment>;
  supports1559: boolean;
  requestETHRpc(method: string, params: unknown[]): Promise<unknown>;
  isBlocked(tx: { from: string; to: string; data?: string }): Promise<boolean>;
}

export interface SubmittedRawTx {
  from: string;
  to: string;
  value: string;
  data: string;
  nonce: string;
  gas: string;
  chainId: number;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
}

interface Dependencies {
  keyringService: Pick<
    typeof keyringService,
    'getKeyringForAccount' | 'isUnlocked' | 'signTransaction'
  >;
  resolvePayload(requestId: string): KeyringTxPayload | undefined;
  resolveNetwork(chainId: number): TxNetwork;
  onVerifiedTxHash(hash: string, rawTx?: SubmittedRawTx): void;
}

const rpcQuantity = z
  .string()
  .regex(/^0x[0-9a-fA-F]{1,64}$/)
  .transform(BigInt);
const latestBlock = z.object({ baseFeePerGas: rpcQuantity });

export async function buildTransaction(
  input: Pick<
    KeyringTxPayload,
    'payload' | 'from' | 'gas' | 'gasPrice' | 'maxPriorityFeePerGas' | 'type'
  >,
  network: TxNetwork,
  rawGasOverride?: TerminalGasOverride
) {
  const override =
    rawGasOverride !== undefined
      ? terminalGasOverrideSchema.parse(rawGasOverride)
      : undefined;
  const { from, gas, gasPrice, maxPriorityFeePerGas, type, payload } = input;
  const { chainId, to, value, data = '0x', maxFeePerGas } = payload;
  const effectiveGas = override?.gasLimit ?? gas;
  const hasFeeOverride =
    override?.gasPrice !== undefined ||
    override?.maxFeePerGas !== undefined ||
    override?.maxPriorityFeePerGas !== undefined;
  const legacy = !hasFeeOverride && (type === 0 || gasPrice !== undefined);
  const dynamic =
    !hasFeeOverride &&
    (type === 2 ||
      maxFeePerGas !== undefined ||
      maxPriorityFeePerGas !== undefined);
  if (legacy && dynamic) throw new Error('Conflicting transaction fees');
  const rpc = network.requestETHRpc;
  const read = async (method: string, params: unknown[] = []) =>
    rpcQuantity.parse(await rpc(method, params));
  const call = { from, to, data, value: '0x' + BigInt(value).toString(16) };
  const fees = async () => {
    if (override?.gasPrice !== undefined) {
      return {
        type: 0 as const,
        gasPrice: BigInt(override.gasPrice),
      };
    }
    if (
      override?.maxFeePerGas !== undefined ||
      override?.maxPriorityFeePerGas !== undefined
    ) {
      if (!network.supports1559) {
        return {
          type: 0 as const,
          gasPrice: BigInt(
            override.maxFeePerGas ?? override.maxPriorityFeePerGas!
          ),
        };
      }
      const priority =
        override.maxPriorityFeePerGas !== undefined
          ? BigInt(override.maxPriorityFeePerGas)
          : await read('eth_maxPriorityFeePerGas');
      const max =
        override.maxFeePerGas !== undefined
          ? BigInt(override.maxFeePerGas)
          : 2n *
              latestBlock.parse(
                await rpc('eth_getBlockByNumber', ['latest', false])
              ).baseFeePerGas +
            priority;
      if (priority > max) {
        throw new Error('Max priority fee cannot exceed max fee');
      }
      return {
        type: 2 as const,
        maxFeePerGas: max,
        maxPriorityFeePerGas: priority,
      };
    }
    if (legacy || (!dynamic && !network.supports1559)) {
      return {
        type: 0 as const,
        gasPrice:
          gasPrice === undefined
            ? await read('eth_gasPrice')
            : BigInt(gasPrice),
      };
    }
    const priority =
      maxPriorityFeePerGas === undefined
        ? await read('eth_maxPriorityFeePerGas')
        : BigInt(maxPriorityFeePerGas);
    let max: bigint;
    if (maxFeePerGas === undefined) {
      const block = await rpc('eth_getBlockByNumber', ['latest', false]);
      max = 2n * latestBlock.parse(block).baseFeePerGas + priority;
    } else {
      max = BigInt(maxFeePerGas);
    }
    return {
      type: 2 as const,
      maxFeePerGas: max,
      maxPriorityFeePerGas: priority,
    };
  };
  const [nonce, gasLimit, fee, blocked] = await Promise.all([
    payload.nonce ?? read('eth_getTransactionCount', [from, 'pending']),
    effectiveGas === undefined
      ? ((await read('eth_estimateGas', [call])) * 3n) / 2n
      : BigInt(effectiveGas),
    fees(),
    network.isBlocked(call),
  ]);
  if (blocked !== false) throw new Error('Blocked transaction');
  const common = Common.custom({ chainId });
  const tx = TransactionFactory.fromTxData(
    {
      ...fee,
      chainId,
      nonce,
      gasLimit,
      to: hexToBytes(to),
      data: hexToBytes(data),
      value: BigInt(value),
    },
    { common }
  );
  if (tx.gasLimit < tx.getBaseFee())
    throw new Error('Insufficient intrinsic gas');
  return tx;
}

export async function broadcastVerifiedTransaction(
  result: TypedTransaction,
  tx: TypedTransaction,
  digest: string,
  accountRef: string,
  network: TxNetwork,
  active: () => boolean,
  submit?: BackendSubmit
) {
  // Verify the exact bytes that will be sent, including fees, nonce and chain.
  if (!active()) return;
  const raw = result.serialize();
  const signed = TransactionFactory.fromSerializedData(raw, {
    common: tx.common,
  });
  if (
    !signed.isSigned() ||
    bytesToHex(signed.getHashedMessageToSign()) !== digest ||
    signed.getSenderAddress().toString().toLowerCase() !== accountRef ||
    !active()
  )
    return;
  const expected = bytesToHex(signed.hash());
  network.beforeBroadcast?.();
  const hash = submit
    ? await submit(signed)
    : await network.requestETHRpc('eth_sendRawTransaction', [bytesToHex(raw)]);
  if (
    typeof hash !== 'string' ||
    !/^0x[0-9a-fA-F]{64}$/.test(hash) ||
    hash.toLowerCase() !== expected ||
    !active()
  )
    return;
  return hash;
}

export function createKeyringTxExecutor({
  keyringService: service,
  resolvePayload,
  resolveNetwork,
  onVerifiedTxHash,
}: Dependencies): TerminalSignerExecutor {
  return {
    async execute(request, options) {
      let signing = false;
      try {
        const { requestId, accountRef, chainId, summary } = request;
        const record = resolvePayload(requestId);
        const input = binding.parse(record);
        const rendered = spec.formatSummary(input.payload);
        const active = () =>
          service.isUnlocked() === true && resolvePayload(requestId) === record;
        if (
          request.status !== 'signing' ||
          request.activeApproval ||
          (request.scope !== 'external' && request.scope !== 'internal') ||
          request.signerKind !== 'software' ||
          request.signingKind !== kind ||
          request.operation !== kind ||
          request.action !== kind ||
          (request.policyDecision !== 'review' &&
            request.policyDecision !== 'eligible') ||
          input.requestId !== requestId ||
          input.revision !== request.revision ||
          input.accountRef !== accountRef ||
          input.from !== accountRef ||
          input.payload.chainId !== chainId ||
          rendered.title !== summary.title ||
          rendered.description !== summary.description ||
          !active()
        )
          return 'rejected';

        const network = resolveNetwork(chainId);
        const tx = await buildTransaction(input, network, options?.gasOverride);
        if (!active()) return 'rejected';
        if (options?.payment && request.scope !== 'external') return 'rejected';
        const submit =
          request.scope === 'internal' &&
          request.origin === 'rabby://terminal/trade'
            ? network.nativeSubmit
            : await preparePayment(network, tx, options);
        if (!active()) return 'rejected';
        const keyring = await service.getKeyringForAccount(
          accountRef,
          input.keyringType
        );
        if (keyring?.type !== input.keyringType || !active()) return 'rejected';

        const digest = bytesToHex(tx.getHashedMessageToSign());
        network.beforeSign?.();
        signing = true;
        const result: TypedTransaction = await service.signTransaction(
          keyring,
          tx,
          accountRef
        );
        const hash = await broadcastVerifiedTransaction(
          result,
          tx,
          digest,
          accountRef,
          network,
          active,
          submit
        );
        if (!hash || !active()) return 'uncertain';
        onVerifiedTxHash(hash, toTerminalTx(tx, accountRef));
        options?.onBatchHash?.(hash);
        return 'signed';
      } catch {
        return signing ? 'uncertain' : 'rejected';
      }
    },
  };
}
