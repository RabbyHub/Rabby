import { getEIP7702MiniGasLimit } from '@/background/utils/7702';
import { resolve1559MaxPriorityFee } from '@/utils/transaction';
import type { Tx } from 'background/service/openapi';
import { intToHex } from 'ui/utils/number';

/** The gas limit an edit applies, raised to the revoke minimum for EIP-7702. */
export const toEditedGasLimit = (gasLimit: number, enable7702: boolean) =>
  enable7702 ? getEIP7702MiniGasLimit(intToHex(gasLimit)) : intToHex(gasLimit);

/**
 * The nonce to sign with after the user picks `nonce`. A Safe cannot go below
 * its on-chain nonce, so a lower pick falls back to the Safe's; before the
 * Safe info loads the current nonce is kept (`undefined`).
 */
export const resolveEditedRealNonce = ({
  nonce,
  isGnosisAccount,
  safeInfo,
}: {
  nonce: number;
  isGnosisAccount: boolean;
  safeInfo: { nonce: number } | null | undefined;
}): string | undefined => {
  if (!isGnosisAccount) return intToHex(nonce);
  if (safeInfo && safeInfo.nonce <= nonce) return intToHex(nonce);
  return safeInfo ? `0x${safeInfo.nonce.toString(16)}` : undefined;
};

/**
 * Apply a picked gas level to the transaction. For EIP-1559 the priority fee
 * is capped at the max fee, and the capped value is returned so the page can
 * keep it in sync.
 */
export const applyGasLevelToTx = <T extends Tx>({
  tx,
  price,
  maxPriorityFee,
  gasLimit,
  nonce,
  support1559,
}: {
  tx: T;
  price: number;
  maxPriorityFee: number;
  gasLimit: string;
  nonce: string;
  support1559: boolean;
}): { tx: T; maxPriorityFee?: number } => {
  if (support1559) {
    const nextMaxFeePerGas = Math.round(price);
    const nextMaxPriorityFee = resolve1559MaxPriorityFee(
      nextMaxFeePerGas,
      maxPriorityFee
    );
    return {
      tx: {
        ...tx,
        maxFeePerGas: intToHex(nextMaxFeePerGas),
        maxPriorityFeePerGas: intToHex(nextMaxPriorityFee),
        gas: gasLimit,
        nonce,
      },
      maxPriorityFee: nextMaxPriorityFee,
    };
  }
  return {
    tx: {
      ...tx,
      gasPrice: intToHex(Math.round(price)),
      gas: gasLimit,
      nonce,
    },
  };
};
