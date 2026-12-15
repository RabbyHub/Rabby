let keyPrefix = '';

/**
 * Perps keeps some UI memory in localStorage (last order type, TP/SL input
 * mode, …), which every extension page shares. A page that hosts Perps next
 * to Perps Pro (the workspace) sets its own prefix once, before Perps mounts,
 * so neither page changes what the other remembers. Perps Pro and the popup
 * keep the empty prefix, i.e. their existing keys.
 */
export const setPerpsLocalStorageKeyPrefix = (prefix: string) => {
  keyPrefix = prefix;
};

export const perpsLocalStorageKey = (key: string) => `${keyPrefix}${key}`;
