import type { TxNetwork } from './txExecutor';
import type { Tx } from '@rabby-wallet/rabby-api/dist/types';
import { buildTransaction, parseTerminalTx } from './txExecutor';
import { toTerminalTx } from './gasPayment';
import { evaluateSigningPolicy } from './policy';

interface BatchInput {
  address: string;
  chainId: number;
  steps: readonly Record<string, unknown>[];
  network: TxNetwork;
  origin: 'rabby://terminal/perps' | 'rabby://terminal/trade';
  policy: Parameters<typeof evaluateSigningPolicy>[1];
  maxTotalGasWei?: bigint;
  checkSession(): void;
  /** The nonce for the first step, at least `chainNonce`. */
  nextNonce(chainNonce: number): number;
  pendingTxs(nonce: string): Tx[];
  simulate(input: {
    address: string;
    tx: Tx;
    pending_tx_list: Tx[];
    updateNonce: false;
  }): Promise<{
    pre_exec: { success: boolean };
    gas: { success?: boolean; gas_limit?: number; gas_used: number };
  }>;
}

const hex = (n: number) => '0x' + n.toString(16);

// Hold the scheduler reservation, but never let a stalled RPC hold it indefinitely.
// Only the caller can sign, and only after the entire promise resolves.
export async function preExecBatch(input: BatchInput) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const check = () => {
    if (stopped) throw new Error('Batch pre-execution stopped');
    input.checkSession();
  };
  try {
    return await Promise.race([
      prepare(input, check),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Batch pre-execution timed out')),
          20000
        );
      }),
    ]);
  } finally {
    stopped = true;
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

async function prepare(
  {
    address,
    chainId,
    steps,
    network,
    origin,
    policy,
    maxTotalGasWei,
    nextNonce,
    pendingTxs,
    simulate,
  }: BatchInput,
  check: () => void
) {
  check();
  if (steps.length < 2 || steps.length > 3)
    throw new Error('Invalid transaction batch length');
  const parsed = steps.map((raw, index) => {
    const tx = parseTerminalTx(raw, chainId);
    const expectsApproval = index < steps.length - 1;
    const approval =
      tx.payload.data?.toLowerCase().startsWith('0x095ea7b3') ?? false;
    if (
      tx.from !== address ||
      approval !== expectsApproval ||
      (!network.supports1559 &&
        (tx.type === 2 ||
          tx.payload.maxFeePerGas !== undefined ||
          tx.maxPriorityFeePerGas !== undefined))
    )
      throw new Error('Invalid transaction batch');
    return tx;
  });
  async function nonce() {
    const raw = await network.requestETHRpc('eth_getTransactionCount', [
      address,
      'pending',
    ]);
    check();
    if (typeof raw !== 'string' || !/^0x[0-9a-f]+$/i.test(raw))
      throw new Error('Invalid pending nonce');
    const chainNonce = Number(raw);
    // Swap steps carry reviewed nonces; below we enforce tx.payload.nonce === base + index
    // so consecutive batches queue behind local work without rewriting stale quotes.
    const base = nextNonce(chainNonce);
    if (!Number.isSafeInteger(base + steps.length) || base < chainNonce)
      throw new Error('Invalid pending nonce');
    return base;
  }
  const base = await nonce();
  const pending = pendingTxs(hex(base));
  // Resolve fees using the signing executor. The temporary gas ceiling avoids
  // estimating a dependent call against state without its approval.
  const wires = await Promise.all(
    parsed.map(async (tx, index) => {
      if (tx.payload.nonce !== undefined && tx.payload.nonce !== base + index)
        throw new Error('Conflicting batch nonce');
      const unsigned = await buildTransaction(
        {
          ...tx,
          payload: { ...tx.payload, nonce: base + index },
          gas: tx.gas ?? '30000000',
        },
        network
      );
      const wire: Tx = toTerminalTx(unsigned, address);
      if (!tx.gas) delete wire.gas;
      const result = evaluateSigningPolicy(
        {
          origin,
          scope: 'internal',
          accountRef: address,
          chainId,
          signerKind: 'software',
          signingKind: 'eth_sendTransaction',
          payload: parseTerminalTx(wire, chainId).payload,
        },
        policy
      );
      if (
        result.decision !== 'eligible' ||
        result.riskLevel !== 'none' ||
        result.allowlistMatch !== 'matched'
      )
        throw new Error('Batch policy denied');
      return wire;
    })
  );
  check();
  const prepared: (Omit<Tx, 'gas'> & { gas: string })[] = [];
  const prefix = [...pending];
  for (const [index, wire] of wires.entries()) {
    const response = await simulate({
      address,
      tx: { ...wire },
      pending_tx_list: [...prefix],
      updateNonce: false,
    });
    check();
    const gas = response?.gas;
    if (response?.pre_exec?.success !== true || gas?.success !== true)
      throw new Error('Pre-execution failed at step ' + (index + 1));
    const used = gas.gas_used;
    const estimate =
      gas.gas_limit === undefined || gas.gas_limit === 0
        ? Math.ceil(used * 1.5)
        : gas.gas_limit;
    const limit = wire.gas === undefined ? estimate : Number(wire.gas);
    if (
      !Number.isSafeInteger(used) ||
      used <= 0 ||
      !Number.isSafeInteger(estimate) ||
      estimate < used ||
      !Number.isSafeInteger(limit) ||
      limit < used ||
      limit > 30000000
    )
      throw new Error('Invalid batch gas estimate');
    const step = { ...wire, gas: hex(limit) };
    // Fixed limits were already checked when constructing the simulation envelope.
    if (wire.gas === undefined)
      await buildTransaction(parseTerminalTx(step, chainId), network);
    check();
    prepared.push(step);
    prefix.push({ ...step });
  }
  if (maxTotalGasWei !== undefined) {
    const totalGasWei = prepared.reduce((sum, step) => {
      const fee = BigInt(step.maxFeePerGas ?? step.gasPrice ?? '0x0');
      return sum + BigInt(step.gas) * fee;
    }, 0n);
    if (totalGasWei > maxTotalGasWei) {
      throw new Error('Batch gas exceeds reviewed budget');
    }
  }
  if ((await nonce()) !== base) throw new Error('Batch nonce changed');
  return prepared;
}
