export type AccessListItem = {
  address: string;
  storageKeys: string[];
};

export const isAddress = (value: unknown): value is string =>
  typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);

const isStorageKey = (value: unknown): value is string =>
  typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);

export const normalizeAccessList = (accessList: unknown): AccessListItem[] => {
  if (!Array.isArray(accessList)) {
    return [];
  }
  const merged = new Map<string, Set<string>>();
  for (const item of accessList) {
    if (!isAddress(item?.address)) {
      continue;
    }
    const address = item.address.toLowerCase();
    const keys = merged.get(address) ?? new Set<string>();
    for (const key of Array.isArray(item.storageKeys) ? item.storageKeys : []) {
      if (isStorageKey(key)) {
        keys.add(key.toLowerCase());
      }
    }
    merged.set(address, keys);
  }
  return [...merged].map(([address, keys]) => ({
    address,
    storageKeys: [...keys],
  }));
};

export const hasAccessList = (tx: unknown): boolean =>
  normalizeAccessList((tx as { accessList?: unknown } | null)?.accessList)
    .length > 0;

/** Spread into a rebuilt tx so a whitelist of fields does not drop the list. */
export const pickAccessList = (
  tx: unknown
): { accessList?: AccessListItem[] } => {
  const accessList = normalizeAccessList(
    (tx as { accessList?: unknown } | null)?.accessList
  );
  return accessList.length ? { accessList } : {};
};

export const accessListFingerprint = (tx: unknown): string =>
  normalizeAccessList((tx as { accessList?: unknown } | null)?.accessList)
    .map((item) => `${item.address}:${[...item.storageKeys].sort().join(',')}`)
    .sort()
    .join('+');
