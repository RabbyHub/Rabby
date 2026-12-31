import type { TxCompletedReceipt } from './transaction';
import type { WalletControllerType } from './WalletContext';

/**
 * Builds an `onReceipt` for `waitForTxCompleted` that completes the tx in
 * local history as soon as its receipt is known.
 *
 * Flows that send the next tx right after the previous one is mined need this:
 * the next pre-exec reads pending txs from local history (`getPendingTxs`),
 * which otherwise stays pending until transactionWatcher's next poll, so the
 * mined tx would be replayed as pending.
 */
export const completeLocalTxOnReceipt =
  ({
    wallet,
    address,
    chainId,
  }: {
    wallet: WalletControllerType;
    address: string;
    chainId: number;
  }) =>
  async (receipt: TxCompletedReceipt) => {
    await wallet.completeTxByReceipt({
      address,
      chainId,
      hash: receipt.hash,
      success: receipt.success,
      gasUsed: receipt.gasUsed,
    });
  };
