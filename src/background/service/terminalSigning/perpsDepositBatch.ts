import type { InternalSendTransactionRequest } from './internalSigningBridge';
import type { SigningScheduler } from './scheduler';

// Snapshot before joining the Perps FIFO. Acquire only when this job reaches its head.
export function preparePerpsDepositBatch(
  scheduler: SigningScheduler,
  account: InternalSendTransactionRequest['account'],
  txs: readonly Record<string, unknown>[],
  checkSession: () => void,
  submit: (input: InternalSendTransactionRequest) => Promise<string>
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
      for (const [index, { chainId, tx }] of plan.entries()) {
        checkSession();
        const hash = await submit({
          moduleOrigin: 'rabby://terminal/perps',
          account: owner,
          chainId,
          tx,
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
