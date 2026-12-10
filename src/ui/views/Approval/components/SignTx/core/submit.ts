import type { TxPushType } from '@rabby-wallet/rabby-api/dist/types';
import type { GasLevel, Tx } from 'background/service/openapi';
import type { ChainGas } from 'background/service/preference';
import { KEYRING_TYPE } from 'consts';
import {
  buildTempoTransaction,
  isTempoChain,
  shouldUseTempoTransaction,
  TxWithTempoExtras,
} from '@/utils/tempo';
import { resolve1559MaxPriorityFee } from '@/utils/transaction';
import { intToHex } from 'ui/utils/number';
import type { ApprovalGasMethod } from '../../TxComponents/GasSelector/approvalGasDisplay';

/** The gas choice remembered for the chain's next transaction. */
export const buildLastTimeGasSelection = ({
  selectedGas,
  tx,
  support1559,
  maxPriorityFee,
}: {
  selectedGas: Pick<GasLevel, 'level'>;
  tx: Tx;
  support1559: boolean;
  maxPriorityFee: number;
}): ChainGas => {
  const selected: ChainGas = {
    lastTimeSelect: selectedGas.level === 'custom' ? 'gasPrice' : 'gasLevel',
  };
  if (selectedGas.level === 'custom') {
    if (support1559) {
      selected.gasPrice = parseInt(tx.maxFeePerGas!);
      selected.maxPriorityFee = Math.round(maxPriorityFee);
    } else {
      selected.gasPrice = parseInt(tx.gasPrice!);
      selected.maxPriorityFee = null;
    }
  } else {
    selected.gasLevel = selectedGas.level;
  }
  return selected;
};

/**
 * The transaction handed to the signer: only the fields that are signed, with
 * the fee fields for the chain's fee model. Tempo transactions (and Tempo
 * gas-account payment from a local key) become a calls transaction; every
 * other transaction drops the Tempo-only fields.
 */
export const buildSubmitTransaction = ({
  tx,
  chainServerId,
  support1559,
  maxPriorityFee,
  gasMethod,
  accountType,
}: {
  tx: Tx;
  chainServerId: string;
  support1559: boolean;
  maxPriorityFee: number;
  gasMethod: ApprovalGasMethod | undefined;
  accountType: string;
}): TxWithTempoExtras<Tx> => {
  const tempoTx = tx as TxWithTempoExtras<Tx>;
  const shouldUseTempoCallsForGasAccount =
    gasMethod === 'gasAccount' &&
    isTempoChain(chainServerId) &&
    (accountType === KEYRING_TYPE.SimpleKeyring ||
      accountType === KEYRING_TYPE.HdKeyring);
  const transaction: TxWithTempoExtras<Tx> = {
    from: tempoTx.from,
    to: tempoTx.to,
    data: tempoTx.data,
    nonce: tempoTx.nonce,
    value: tempoTx.value,
    chainId: tempoTx.chainId,
    gas: '',
    type: tempoTx.type,
    calls: tempoTx.calls,
    feeToken: tempoTx.feeToken,
    feePayer: tempoTx.feePayer,
    feePayerSignature:
      tempoTx.feePayerSignature === null
        ? undefined
        : tempoTx.feePayerSignature,
    nonceKey: tempoTx.nonceKey,
    keyAuthorization: tempoTx.keyAuthorization,
    validBefore: tempoTx.validBefore,
    validAfter: tempoTx.validAfter,
  };
  // Decided on the signed fields alone, before the fee fields are added.
  const shouldUseTempoTx = shouldUseTempoTransaction({
    tx: (transaction as unknown) as Record<string, unknown>,
    chainServerId,
    isGasAccount: shouldUseTempoCallsForGasAccount,
    accountType,
  });

  if (support1559) {
    transaction.maxFeePerGas = tx.maxFeePerGas;
    transaction.maxPriorityFeePerGas = intToHex(
      resolve1559MaxPriorityFee(tx.maxFeePerGas, maxPriorityFee)
    );
  } else {
    (transaction as Tx).gasPrice = tx.gasPrice;
  }
  const submitTransaction: TxWithTempoExtras<Tx> = shouldUseTempoTx
    ? (buildTempoTransaction(transaction as any, {
        stripTopLevelData: true,
        feePayer: shouldUseTempoCallsForGasAccount,
      }) as any)
    : transaction;
  if (!shouldUseTempoTx) {
    delete submitTransaction.calls;
    delete submitTransaction.feePayer;
    delete submitTransaction.feePayerSignature;
    delete submitTransaction.nonceKey;
    delete submitTransaction.keyAuthorization;
    delete submitTransaction.validBefore;
    delete submitTransaction.validAfter;
  }
  return submitTransaction;
};

/** The reviewed state recorded on the signing tx before it is signed. */
export const buildSigningTxUpdate = <
  TExplain extends object,
  TActionData,
  TRequiredData
>({
  nonce,
  explain,
  approvalId,
  calcSuccess,
  actionData,
  requiredData,
}: {
  nonce: string | undefined;
  explain: TExplain;
  approvalId: string;
  calcSuccess: boolean;
  actionData: TActionData;
  requiredData: TRequiredData;
}) => ({
  rawTx: { nonce },
  explain: { ...explain, approvalId, calcSuccess },
  action: { actionData, requiredData },
});

export type SignTxResolveFields = {
  nonce: string | undefined;
  gas: string | undefined;
  isSend: boolean | undefined;
  traceId: string | undefined;
  signingTxId: string | undefined;
  pushType: TxPushType;
  lowGasDeadline: number | undefined;
  reqId: string | undefined;
  logId: string;
};

/**
 * What `resolveApproval` receives for a signed transaction: the transaction
 * with the nonce and gas limit the user confirmed, plus how to broadcast it.
 */
export const buildSignTxResolveParams = <T extends object>(
  transaction: T,
  {
    nonce,
    gas,
    isSend,
    traceId,
    signingTxId,
    pushType,
    lowGasDeadline,
    reqId,
    logId,
  }: SignTxResolveFields
) => ({
  ...transaction,
  nonce,
  gas,
  isSend,
  traceId,
  signingTxId,
  pushType,
  lowGasDeadline,
  reqId,
  logId,
});
