import type { TFunction } from 'i18next';
import type {
  Spender,
  TokenApproval,
} from '@rabby-wallet/rabby-api/dist/types';
import type { SignTextHistoryItem } from '@/background/service/signTextHistory';
import { resolvePopupTxTitle } from '@/background/service/terminalSigning/txTitle';
import type { TransactionGroup } from '@/background/service/transactionHistory';
import type { TxHistoryItemRow } from '@/db/schema/history';
import { formatTokenAmount } from '@/ui/utils/number';
import { findChainByID, findChainByServerID } from '@/utils/chain';
import {
  formatPendingValue,
  pickLatestTx,
} from '../../pages/Assets/components/Activity/pendingTx';
import {
  getApproveSummary,
  getTxActionTitle,
  readHistoryTokenSymbol,
  resolveTxActionKind,
} from '../../pages/Assets/components/History/historyFormatters';

/**
 * A transaction, an approval or a signature the user attaches to a question.
 * This is all that goes with it: no address, no hash and no signed text.
 */
export type SupportRecord = {
  kind: 'transaction' | 'approval' | 'signature';
  status: 'pending' | 'success' | 'failed' | 'active' | 'signed';
  title: string;
  /** The network's name. */
  chain?: string;
  amounts: string[];
  /** The app it was made with, or the one allowed to spend. */
  protocol?: string;
  /** Set where the app allowed to spend is known to be risky. */
  risk?: 'warning' | 'danger';
  /** In milliseconds. */
  at?: number;
};

/** The key tells records apart in the list. It stays there. */
export type RecordOption = { key: string; record: SupportRecord };

const key = 'page.terminal.support.record';
/** From here on an allowance counts as unlimited, as in the history. */
const UNLIMITED = 1e9;
const RISK_ORDER = { danger: 0, warning: 1 };

const newestFirst = (a: RecordOption, b: RecordOption) =>
  (b.record.at ?? 0) - (a.record.at ?? 0);

const fromIndexed = (row: TxHistoryItemRow, t: TFunction): RecordOption => {
  const chain = findChainByServerID(row.chain);
  const kind = resolveTxActionKind(row, chain?.enum);
  const approve = getApproveSummary(row);
  const amountsOf = (
    sign: string,
    list: Pick<
      TxHistoryItemRow['sends'][number],
      'amount' | 'token' | 'token_id'
    >[]
  ) =>
    list.map(
      ({ amount, token, token_id }) =>
        `${sign}${formatTokenAmount(Math.abs(amount))} ${readHistoryTokenSymbol(
          token,
          token_id
        )}`
    );
  const amounts = [
    ...amountsOf('-', row.sends),
    ...amountsOf('+', row.receives),
  ];
  if (!amounts.length && approve && !approve.isRevoke) {
    amounts.push(
      `${
        approve.isUnlimited
          ? t(`${key}.unlimited`)
          : formatTokenAmount(approve.amount)
      } ${approve.symbol}`
    );
  }
  return {
    key: `${row.chain}:${row.id}`,
    record: {
      kind: 'transaction',
      status: row.tx?.status === 0 ? 'failed' : 'success',
      title: getTxActionTitle(row, kind),
      chain: chain?.name ?? row.chain,
      amounts,
      protocol: row.project_item?.name,
      at: row.time_at * 1000,
    },
  };
};

const fromLocal = (group: TransactionGroup): RecordOption | null => {
  const tx = pickLatestTx(group);
  if (!tx || tx.isWithdrawed) return null;
  const chain = findChainByID(group.chainId);
  const amount = formatPendingValue(tx, group, chain?.nativeTokenSymbol);
  const failed = group.isFailed || group.isSubmitFailed;
  return {
    key: tx.hash
      ? `${chain?.serverId}:${tx.hash}`
      : `${group.chainId}:${group.nonce}:${group.createdAt}`,
    record: {
      kind: 'transaction',
      status: failed ? 'failed' : group.isPending ? 'pending' : 'success',
      title: resolvePopupTxTitle(tx, group),
      chain: chain?.name,
      amounts: amount ? [amount] : [],
      protocol: tx.site?.name,
      at: group.createdAt,
    },
  };
};

/**
 * The wallet's own list knows a transaction from the moment it is sent; the
 * indexed history knows more about it, later. One found in both is taken from
 * the history. Those still pending are kept however old they are.
 */
export const transactionOptions = (
  local: { pendings: TransactionGroup[]; completeds: TransactionGroup[] },
  indexed: TxHistoryItemRow[],
  since: number,
  t: TFunction
): RecordOption[] => {
  const byKey = new Map<string, RecordOption>();
  for (const group of [...local.pendings, ...local.completeds]) {
    const option = fromLocal(group);
    if (option) byKey.set(option.key, option);
  }
  for (const row of indexed) {
    const option = fromIndexed(row, t);
    byKey.set(option.key, option);
  }
  return [...byKey.values()]
    .filter(
      ({ record }) => record.status === 'pending' || (record.at ?? 0) >= since
    )
    .sort(newestFirst);
};

export const signatureOptions = (
  signed: SignTextHistoryItem[],
  since: number,
  t: TFunction
): RecordOption[] =>
  signed
    .filter(({ createAt }) => createAt >= since)
    .map(({ type, site, createAt }, index) => ({
      key: `${createAt}:${index}`,
      record: {
        kind: 'signature' as const,
        status: 'signed' as const,
        title: t(
          type === 'personalSign' ? `${key}.message` : `${key}.typedData`
        ),
        amounts: [],
        protocol: site.name || site.origin.replace(/^https?:\/\//i, ''),
        at: createAt,
      },
    }))
    .sort(newestFirst);

/** For this long a record is offered without being looked for. */
const LATEST_MS = 3 * 60 * 60 * 1000;

/**
 * What the wallet itself did last: a transaction and a signature, while
 * they are recent. A transaction still pending comes before one that is
 * done, and is recent however old.
 */
export const latestOptions = (
  local: { pendings: TransactionGroup[]; completeds: TransactionGroup[] },
  signed: SignTextHistoryItem[],
  now: number,
  t: TFunction
): RecordOption[] => {
  const since = now - LATEST_MS;
  const transactions = transactionOptions(local, [], since, t);
  return [
    transactions.find(({ record }) => record.status === 'pending') ??
      transactions[0],
    signatureOptions(signed, since, t)[0],
  ].filter((option): option is RecordOption => Boolean(option));
};

const riskOf = ({ risk_level }: Spender): SupportRecord['risk'] =>
  risk_level === 'danger' || risk_level === 'warning' ? risk_level : undefined;

/** Those in effect, the riskiest first, then by how much they expose. */
export const approvalOptions = (
  tokens: TokenApproval[],
  t: TFunction
): RecordOption[] =>
  tokens
    .flatMap((token) =>
      token.spenders.map((spender) => ({
        token,
        spender,
        risk: riskOf(spender),
      }))
    )
    .sort(
      (a, b) =>
        (a.risk ? RISK_ORDER[a.risk] : 2) - (b.risk ? RISK_ORDER[b.risk] : 2) ||
        (b.spender.exposure_usd || 0) - (a.spender.exposure_usd || 0)
    )
    .map(({ token, spender, risk }) => ({
      key: [token.chain, token.id, spender.id, spender.permit2_id].join(':'),
      record: {
        kind: 'approval',
        status: 'active',
        title: t(`${key}.approval`, { token: token.symbol }),
        chain: findChainByServerID(token.chain)?.name ?? token.chain,
        amounts: [
          `${
            spender.value >= UNLIMITED
              ? t(`${key}.unlimited`)
              : formatTokenAmount(spender.value)
          } ${token.symbol}`,
        ],
        protocol: spender.protocol?.name,
        risk,
      },
    }));
