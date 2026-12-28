import * as Sentry from '@sentry/browser';
import { normalizeTxParams as normalizeTransactionParams } from '@/utils/transaction';

/**
 * `normalizeTxParams` for the UI: reports params it cannot normalize and
 * returns them unchanged.
 *
 * Kept out of the SignTx page so that signing services can use it without
 * loading the approval UI, which imports those services back.
 */
export const normalizeTxParams = (tx, isDapp?: boolean) => {
  try {
    return normalizeTransactionParams(tx, isDapp);
  } catch (e) {
    Sentry.captureException(
      new Error(`normalizeTxParams failed, ${JSON.stringify(e)}`)
    );
    return tx;
  }
};
