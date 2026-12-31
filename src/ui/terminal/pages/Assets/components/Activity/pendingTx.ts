import type {
  TransactionGroup,
  TransactionHistoryItem,
} from '@/background/service/transactionHistory';
import { formatTokenAmount } from '@/ui/utils/number';

export const pickLatestTx = (
  group: TransactionGroup
): TransactionHistoryItem | undefined => {
  if (!group.txs?.length) return undefined;
  return group.txs.reduce((latest, current) =>
    (current.createdAt || 0) >= (latest.createdAt || 0) ? current : latest
  );
};

export const formatPendingValue = (
  tx: TransactionHistoryItem,
  group: TransactionGroup,
  nativeSymbol?: string
): string => {
  const actionData = ((tx.action?.actionData ?? group.action?.actionData) ||
    undefined) as Record<string, any> | undefined;

  const tokenCandidate =
    actionData?.send?.token ||
    actionData?.swap?.payToken ||
    actionData?.multiSwap?.payTokenList?.[0] ||
    actionData?.crossToken?.payToken ||
    actionData?.crossSwapToken?.payToken ||
    actionData?.wrapToken?.payToken ||
    actionData?.unWrapToken?.payToken ||
    actionData?.approveToken?.token;

  if (tokenCandidate?.symbol) {
    const amount = Number(tokenCandidate.amount ?? 0);
    if (Number.isFinite(amount) && amount > 0) {
      return `${formatTokenAmount(amount)} ${tokenCandidate.symbol}`;
    }
    return String(tokenCandidate.symbol);
  }

  const explain = tx.explain ?? group.explain;
  const sendToken = explain?.balance_change?.send_token_list?.[0];
  if (sendToken?.symbol && Number(sendToken.amount) > 0) {
    return `${formatTokenAmount(Number(sendToken.amount))} ${sendToken.symbol}`;
  }
  const recvToken = explain?.balance_change?.receive_token_list?.[0];
  if (recvToken?.symbol && Number(recvToken.amount) > 0) {
    return `${formatTokenAmount(Number(recvToken.amount))} ${recvToken.symbol}`;
  }

  const rawValue = tx.rawTx?.value;
  if (rawValue && rawValue !== '0x' && rawValue !== '0x0' && rawValue !== '0') {
    try {
      const wei = BigInt(rawValue);
      if (wei > 0n) {
        const amount = Number(wei) / 1e18;
        if (Number.isFinite(amount) && amount > 0) {
          return `${formatTokenAmount(amount)} ${nativeSymbol || 'ETH'}`;
        }
      }
    } catch {
      // Ignore malformed rawTx.value.
    }
  }

  return '';
};
