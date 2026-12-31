import {
  GAS_ACCOUNT_RECEIVED_ADDRESS,
  GAS_ACCOUNT_WITHDRAWED_ADDRESSES,
  L2_DEPOSIT_ADDRESS_MAP,
} from '@/constant/gas-account';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { ellipsis } from '@/ui/utils/address';

export type TxActionKind =
  | 'receive'
  | 'send'
  | 'swap'
  | 'bridge'
  | 'approve'
  | 'revoke'
  | 'cancel'
  | 'deploy'
  | 'withdraw'
  | 'deposit'
  | 'claim'
  | 'gas_deposit'
  | 'gas_receive'
  | 'gas_withdraw'
  | 'contract';

export type AliasResolver = (address?: string | null) => string;

export interface ApproveSummary {
  isRevoke: boolean;
  isUnlimited: boolean;
  amount: number;
  symbol: string;
  logoUrl?: string;
  spender?: string;
}

const BRIDGE_METHOD_RE = /bridge|crosschain|depositforburn|sendfrom|sendandcall|oft|relay|across|stargate|wormhole|cbridge|socket|lifi|jumper/i;
const SWAP_METHOD_RE = /swap|exchange|trade|fillorder|fillquote|paraswap|odos|uniswap|kyber|openocean|1inch|zeroex|exactinput|exactoutput|sellto|buyfrom/i;
const DEFI_PORTFOLIO_METHOD_RE = /deposit|withdraw|stake|unstake|mint|burn|addliquidity|removeliquidity|claim|harvest|collect|borrow|repay|supply|redeem|lock|unlock|exit/i;
const WITHDRAW_METHOD_RE = /withdraw|unstake|redeem|removeliquidity|exit/i;
const DEPOSIT_METHOD_RE = /deposit|stake|supply|addliquidity|mint|lock/i;
const CLAIM_METHOD_RE = /claim|harvest|collect|getreward/i;
const PLAIN_TRANSFER_METHOD_RE = /^(?:transfer|transferfrom|safetransferfrom)$/i;

const isSameAddr = (a?: string | null, b?: string | null) =>
  Boolean(a && b && a.toLowerCase() === b.toLowerCase());

export const readHistoryTokenSymbol = (
  token?: {
    optimized_symbol?: string;
    display_symbol?: string | null;
    symbol?: string;
  } | null,
  fallbackId = ''
) =>
  token?.optimized_symbol ||
  token?.display_symbol ||
  token?.symbol ||
  fallbackId;

/**
 * Classifies a backend `TxHistoryItemRow` into a UI-ready semantic action kind.
 * Fixes DeBankCore's `CATE_DICT['approve'] = 'Authorize'` leak and detects
 * `cate_id === null` Swap/Bridge/DeFi actions plus Gas Account flows.
 */
export const resolveTxActionKind = (
  tx: TxHistoryItemRow,
  chainEnum?: string
): TxActionKind => {
  const cateId = (tx.cate_id || '').toLowerCase();
  const methodName = (tx.tx?.name || '').trim();
  const chainDepositAddr = chainEnum
    ? L2_DEPOSIT_ADDRESS_MAP[chainEnum]
    : undefined;

  if (
    cateId === 'send' &&
    chainDepositAddr &&
    isSameAddr(tx.other_addr, chainDepositAddr)
  ) {
    return 'gas_deposit';
  }
  if (
    cateId === 'receive' &&
    isSameAddr(tx.tx?.from_addr, GAS_ACCOUNT_RECEIVED_ADDRESS)
  ) {
    return 'gas_receive';
  }
  if (
    cateId === 'receive' &&
    GAS_ACCOUNT_WITHDRAWED_ADDRESSES.some((addr) =>
      isSameAddr(tx.tx?.from_addr, addr)
    )
  ) {
    return 'gas_withdraw';
  }

  if (cateId === 'approve') {
    if (tx.token_approve && tx.token_approve.value !== undefined) {
      const val = Number(tx.token_approve.value);
      if (Number.isFinite(val) && val === 0) {
        return 'revoke';
      }
    }
    return 'approve';
  }
  if (cateId === 'cancel') return 'cancel';
  if (cateId === 'deploy') return 'deploy';
  if (cateId === 'receive') return 'receive';
  if (cateId === 'send') return 'send';

  if (methodName) {
    if (BRIDGE_METHOD_RE.test(methodName)) return 'bridge';
    if (SWAP_METHOD_RE.test(methodName)) return 'swap';
    if (WITHDRAW_METHOD_RE.test(methodName)) return 'withdraw';
    if (DEPOSIT_METHOD_RE.test(methodName)) return 'deposit';
    if (CLAIM_METHOD_RE.test(methodName)) return 'claim';
    if (DEFI_PORTFOLIO_METHOD_RE.test(methodName)) return 'contract';
  }

  const hasSends = Boolean(tx.sends?.length);
  const hasReceives = Boolean(tx.receives?.length);
  if (hasSends && hasReceives) {
    return 'swap';
  }
  if (
    tx.project_id &&
    (!methodName || !PLAIN_TRANSFER_METHOD_RE.test(methodName))
  ) {
    return 'contract';
  }
  if (hasReceives && !hasSends) return 'receive';
  if (hasSends && !hasReceives) return 'send';
  return 'contract';
};

const humanizeMethodName = (raw?: string | null): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed || /^0x[0-9a-f]+$/i.test(trimmed)) {
    return 'Contract';
  }
  const spaced = trimmed
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  if (!spaced) return 'Contract';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const ACTION_TITLE_MAP: Record<Exclude<TxActionKind, 'contract'>, string> = {
  receive: 'Receive',
  send: 'Send',
  swap: 'Swap',
  bridge: 'Bridge',
  approve: 'Approve',
  revoke: 'Revoke',
  cancel: 'Cancel',
  deploy: 'Deploy',
  withdraw: 'Withdraw',
  deposit: 'Deposit',
  claim: 'Claim',
  gas_deposit: 'Deposit Gas',
  gas_receive: 'Receive Gas',
  gas_withdraw: 'Withdraw Gas',
};

export const getTxActionTitle = (
  tx: TxHistoryItemRow,
  kind: TxActionKind
): string => {
  if (kind !== 'contract') {
    return ACTION_TITLE_MAP[kind];
  }
  return humanizeMethodName(tx.tx?.name);
};

export const formatAddressWithAlias = (
  address: string | undefined | null,
  resolveAlias?: AliasResolver
): { alias: string; shortAddress: string; display: string } => {
  if (!address) {
    return { alias: '', shortAddress: '', display: '' };
  }
  const alias = resolveAlias?.(address)?.trim() || '';
  const shortAddress = ellipsis(address);
  return {
    alias,
    shortAddress,
    display: alias || shortAddress,
  };
};

export const getTxSubtitle = (
  tx: TxHistoryItemRow,
  kind: TxActionKind,
  chainName: string,
  resolveAlias?: AliasResolver
): string => {
  if (
    kind === 'gas_deposit' ||
    kind === 'gas_receive' ||
    kind === 'gas_withdraw'
  ) {
    return 'Gas Account';
  }
  if (kind === 'receive') {
    const sender = tx.other_addr || tx.tx?.from_addr;
    if (sender) {
      const { display } = formatAddressWithAlias(sender, resolveAlias);
      return `From ${display}`;
    }
    return chainName;
  }
  if (kind === 'send') {
    const recipient = tx.other_addr || tx.tx?.to_addr;
    if (recipient) {
      return formatAddressWithAlias(recipient, resolveAlias).display;
    }
    return chainName;
  }
  if (kind === 'approve' || kind === 'revoke') {
    if (tx.project_item?.name) return tx.project_item.name;
    const spender = tx.token_approve?.spender || tx.other_addr;
    if (spender) {
      return formatAddressWithAlias(spender, resolveAlias).display;
    }
    return chainName;
  }
  if (tx.project_item?.name) return tx.project_item.name;
  if (tx.other_addr) {
    return formatAddressWithAlias(tx.other_addr, resolveAlias).display;
  }
  return chainName;
};

export const getTxDetailRoleLabelKey = (kind: TxActionKind): string => {
  if (kind === 'receive') {
    return 'page.terminal.assets.txSender';
  }
  if (kind === 'send') {
    return 'page.terminal.assets.txRecipient';
  }
  if (kind === 'approve' || kind === 'revoke') {
    return 'page.terminal.assets.txSpender';
  }
  return 'page.signTx.interactContract';
};

export const getApproveSummary = (
  tx: TxHistoryItemRow
): ApproveSummary | null => {
  if (!tx.token_approve) {
    return null;
  }
  const amount = Number(tx.token_approve.value ?? 0);
  const safeAmount = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const symbol = readHistoryTokenSymbol(
    tx.approve_token,
    tx.token_approve.token_id
  );
  return {
    isRevoke: safeAmount === 0,
    isUnlimited: safeAmount >= 1e9,
    amount: safeAmount,
    symbol,
    logoUrl: tx.approve_token?.logo_url,
    spender: tx.token_approve.spender || tx.other_addr || undefined,
  };
};

export const formatTxDateTime = (timestampSec: number): string => {
  if (!Number.isFinite(timestampSec) || timestampSec <= 0) {
    return '—';
  }
  const d = new Date(timestampSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
};
