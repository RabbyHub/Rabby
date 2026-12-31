/** How long the list waits for the backend to show a tx's effect. */
const RECENT_TX_WINDOW = 5 * 60 * 1000;
const STORAGE_PREFIX = 'rabby-staking-recent-txs';

/** A deposit or withdraw that may change whether the account holds a pool. */
export interface RecentStakingTx {
  poolId: string;
  /** What the backend reported when the tx was submitted. */
  wasHolding: boolean;
  submittedAt: number;
}

const storageKey = (address: string) =>
  `${STORAGE_PREFIX}:${address.toLowerCase()}`;

/** The account's txs from the last few minutes, kept when the popup closes. */
export const readRecentStakingTxs = (address?: string): RecentStakingTx[] => {
  if (!address) {
    return [];
  }
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(storageKey(address)) || '[]'
    );
    return Array.isArray(parsed)
      ? parsed.filter(
          (tx) =>
            typeof tx?.poolId === 'string' &&
            Date.now() - tx.submittedAt < RECENT_TX_WINDOW
        )
      : [];
  } catch {
    return [];
  }
};

const writeRecentStakingTxs = (address: string, txs: RecentStakingTx[]) => {
  try {
    if (txs.length) {
      window.localStorage.setItem(storageKey(address), JSON.stringify(txs));
    } else {
      window.localStorage.removeItem(storageKey(address));
    }
  } catch {
    // Quota or security errors: the list still refreshes when it opens.
  }
};

export const forgetRecentStakingTxs = (address: string, poolIds: string[]) =>
  writeRecentStakingTxs(
    address,
    readRecentStakingTxs(address).filter((tx) => !poolIds.includes(tx.poolId))
  );

export const addRecentStakingTx = (address: string, tx: RecentStakingTx) => {
  forgetRecentStakingTxs(address, [tx.poolId]);
  writeRecentStakingTxs(address, [tx, ...readRecentStakingTxs(address)]);
};
