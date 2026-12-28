import type { InternalSendTransactionRequest } from './internalSigningBridge';
import type { SigningScheduler } from './scheduler';

// Snapshot before joining the Perps FIFO. Acquire only when this job reaches its head.
export function preparePerpsDepositBatch(
  scheduler: SigningScheduler,
  account: InternalSendTransactionRequest['account'],
  txs: readonly Record<string, unknown>[],
  checkSession: () => void,
  submit: (input: InternalSendTransactionRequest) => Promise<string>,
  prepare: (
    address: string,
    chainId: number,
    txs: readonly Record<string, unknown>[]
  ) => Promise<{
    txs: readonly Record<string, unknown>[];
    network: NonNullable<InternalSendTransactionRequest['perpsNetwork']>;
  }>
) {
  const owner = Object.freeze({ ...account });
  const plan = txs.map((tx) => {
    const chainId = Number(tx.chainId);
    if (!Number.isSafeInteger(chainId) || chainId <= 0)
      throw new Error('Invalid Perps deposit chain');
    return { chainId, tx: Object.freeze({ ...tx }) };
  });
  return async () => {
    checkSession();
    const batch = scheduler.reserve(plan.length);
    const hashes: string[] = [];
    try {
      if (plan.some((step) => step.chainId !== plan[0].chainId))
        throw new Error('Mixed Perps deposit chains');
      const prepared =
        plan.length > 1
          ? await prepare(
              owner.address.toLowerCase(),
              plan[0].chainId,
              plan.map((step) => step.tx)
            )
          : undefined;
      for (const [index, { chainId, tx }] of plan.entries()) {
        checkSession();
        const hash = await submit({
          moduleOrigin: 'rabby://terminal/perps',
          account: owner,
          chainId,
          tx: prepared ? prepared.txs[index] : tx,
          perpsNetwork: prepared?.network,
          silent: true,
          batch,
          index,
        });
        if (!hash) throw new Error('Missing Perps deposit hash');
        hashes.push(hash);
      }
      return hashes;
    } catch (error) {
      if (hashes.length)
        throw new Error(
          'Perps deposit incomplete. Check transaction history before retrying. Submitted: ' +
            hashes.join(', ')
        );
      throw error;
    } finally {
      scheduler.release(batch);
    }
  };
}
