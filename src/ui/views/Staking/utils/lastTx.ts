/** How long after a tx the list keeps checking for its effect. */
const RECENT = 5 * 60 * 1000;

const storageKey = (address: string) =>
  `rabby-staking-last-tx:${address.toLowerCase()}`;

/** Notes a tx that may change what the account holds. Outlives the popup. */
export const recordStakingTx = (address: string) => {
  try {
    window.localStorage.setItem(storageKey(address), String(Date.now()));
  } catch {
    // Quota or security errors: the list still refreshes when it opens.
  }
};

/** When the account last sent such a tx, if that was minutes ago. */
export const readRecentStakingTxTime = (address?: string) => {
  try {
    const time = Number(
      address && window.localStorage.getItem(storageKey(address))
    );
    return Date.now() - time < RECENT ? time : undefined;
  } catch {
    return undefined;
  }
};
