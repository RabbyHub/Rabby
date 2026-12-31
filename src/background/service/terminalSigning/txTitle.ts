import type {
  TransactionGroup,
  TransactionHistoryItem,
} from '../transactionHistory';

const ERC20_APPROVE_SELECTOR = '0x095ea7b3';
const ERC20_TRANSFER_SELECTOR = '0xa9059cbb';
const ERC20_TRANSFER_FROM_SELECTOR = '0x23b872dd';
const NFT_SET_APPROVAL_FOR_ALL_SELECTOR = '0xa22cb465';
const WETH_DEPOSIT_SELECTOR = '0xd0e30db0';
const WETH_WITHDRAW_SELECTOR = '0x2e1a7d4d';
const ABI_TWO_WORD_HEX_LENGTH = 2 + 8 + 64 + 64;

function parseBigIntSafe(value?: string): bigint | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === '0x' || trimmed === '0X') return 0n;
  try {
    return BigInt(trimmed);
  } catch {
    return undefined;
  }
}

function decodeSecondWordUint(data: string): bigint | undefined {
  if (
    data.length !== ABI_TWO_WORD_HEX_LENGTH ||
    !/^0x[0-9a-fA-F]+$/.test(data)
  ) {
    return undefined;
  }
  try {
    return BigInt(`0x${data.slice(74, 138)}`);
  } catch {
    return undefined;
  }
}

/**
 * Offline, zero-RPC inference for standard EVM transaction actions.
 * Returns undefined when calldata is an unrecognized contract call so callers
 * can fall back to `'Send transaction'` or lazy `openapi.parseTx`.
 */
export function inferTxTitleFromCalldata(tx: {
  to?: string;
  value?: string;
  data?: string;
}): string | undefined {
  if (!tx.to?.trim()) {
    return 'Deploy a Contract';
  }
  const data = (tx.data ?? '').trim().toLowerCase();
  const value = parseBigIntSafe(tx.value);

  if (!data || data === '0x') {
    return value !== undefined && value > 0n ? 'Send Token' : undefined;
  }
  if (data.length < 10) {
    return undefined;
  }

  const selector = data.slice(0, 10);
  if (selector === ERC20_APPROVE_SELECTOR) {
    const amount = decodeSecondWordUint(data);
    return amount === 0n ? 'Revoke Token Approval' : 'Token Approval';
  }
  if (
    selector === ERC20_TRANSFER_SELECTOR ||
    selector === ERC20_TRANSFER_FROM_SELECTOR
  ) {
    return 'Send Token';
  }
  if (selector === NFT_SET_APPROVAL_FOR_ALL_SELECTOR) {
    const approved = decodeSecondWordUint(data);
    return approved === 0n
      ? 'Revoke NFT Collection Approval'
      : 'NFT Collection Approval';
  }
  if (selector === WETH_DEPOSIT_SELECTOR && value !== undefined && value > 0n) {
    return 'Wrap Token';
  }
  if (selector === WETH_WITHDRAW_SELECTOR) {
    return 'Unwrap Token';
  }
  return undefined;
}

const ACTION_DATA_TITLE_MAP: ReadonlyArray<
  readonly [key: string, title: string]
> = [
  ['swap', 'Swap Token'],
  ['multiSwap', 'Swap Token'],
  ['crossToken', 'Bridge Token'],
  ['crossSwapToken', 'Swap Token and Cross Chain'],
  ['wrapToken', 'Wrap Token'],
  ['unWrapToken', 'Unwrap Token'],
  ['swapLimitPay', 'Swap Token Limit Pay'],
  ['send', 'Send Token'],
  ['approveToken', 'Token Approval'],
  ['revokeToken', 'Revoke Token Approval'],
  ['revokePermit2', 'Revoke Permit2 Approval'],
  ['permit2BatchRevokeToken', 'Batch Revoke Permit2 Approval'],
  ['sendNFT', 'Send NFT'],
  ['approveNFT', 'NFT Approval'],
  ['revokeNFT', 'Revoke NFT Approval'],
  ['approveNFTCollection', 'NFT Collection Approval'],
  ['revokeNFTCollection', 'Revoke NFT Collection Approval'],
  ['deployContract', 'Deploy a Contract'],
  ['cancelTx', 'Cancel Pending Transaction'],
  ['pushMultiSig', 'Submit Multisig Transaction'],
  ['assetOrder', 'Asset Order'],
  ['transferOwner', 'Transfer Assets Ownership'],
  ['addLiquidity', 'Add Liquidity'],
];

export function extractTitleFromActionData(
  actionData: Record<string, unknown> | undefined
): string | undefined {
  if (!actionData || typeof actionData !== 'object') return undefined;
  for (const [field, title] of ACTION_DATA_TITLE_MAP) {
    if (actionData[field]) return title;
  }
  const common = actionData.common as { title?: unknown } | undefined;
  if (typeof common?.title === 'string' && common.title.trim()) {
    return common.title.trim();
  }
  return undefined;
}

/**
 * Resolves a human-readable title for a Popup `TransactionHistoryItem` using
 * its persisted `actionData` first, then offline calldata selector inference.
 */
export function resolvePopupTxTitle(
  tx: TransactionHistoryItem,
  group: TransactionGroup
): string {
  const txAction = (tx.action as
    | { actionData?: Record<string, unknown> }
    | undefined)?.actionData;
  const groupAction = (group.action as
    | { actionData?: Record<string, unknown> }
    | undefined)?.actionData;

  return (
    extractTitleFromActionData(txAction) ??
    extractTitleFromActionData(groupAction) ??
    inferTxTitleFromCalldata(tx.rawTx) ??
    'Send transaction'
  );
}
