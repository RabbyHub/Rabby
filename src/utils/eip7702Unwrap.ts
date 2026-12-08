export interface AccessListEntry {
  address: string;
  storageKeys: string[];
}

export const WETH_WITHDRAW_SELECTOR = '0x2e1a7d4d';
export const EIP7702_DELEGATION_PREFIX = '0xef0100';

export const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
export const EIP1967_BEACON_SLOT =
  '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';

const HEX_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HEX_SLOT_RE = /^0x[0-9a-fA-F]{64}$/;
const EIP7702_CODE_RE = /^0xef0100([0-9a-fA-F]{40})$/;

export const isWrapTokenWithdrawCalldata = (data?: string | null): boolean => {
  if (typeof data !== 'string') return false;
  const trimmed = data.trim().toLowerCase();
  return trimmed.startsWith(WETH_WITHDRAW_SELECTOR) && trimmed.length >= 74;
};

export const parseEip7702DelegatedAddress = (
  code?: string | null
): string | null => {
  if (typeof code !== 'string') return null;
  const match = EIP7702_CODE_RE.exec(code.trim());
  if (!match) return null;
  const rawAddr = match[1].toLowerCase();
  if (/^0+$/.test(rawAddr)) return null;
  return `0x${rawAddr}`;
};

export const parseAddressFromStorageSlot = (
  slotHex?: string | null
): string | null => {
  if (typeof slotHex !== 'string') return null;
  const cleaned = slotHex.trim().toLowerCase();
  if (!cleaned.startsWith('0x')) return null;
  const hexBody = cleaned.slice(2).padStart(64, '0');
  if (hexBody.length < 40 || !/^[0-9a-f]+$/.test(hexBody)) return null;
  const addrHex = hexBody.slice(-40);
  if (/^0+$/.test(addrHex)) return null;
  return `0x${addrHex}`;
};

export const normalizeAccessList = (
  accessList?: unknown
): AccessListEntry[] | undefined => {
  if (!Array.isArray(accessList) || accessList.length === 0) {
    return undefined;
  }
  const merged = new Map<string, Set<string>>();

  for (const item of accessList) {
    if (!item || typeof item !== 'object') continue;
    const rawAddress = String((item as any).address || '').trim();
    if (!HEX_ADDRESS_RE.test(rawAddress)) continue;
    const address = rawAddress.toLowerCase();
    if (!merged.has(address)) {
      merged.set(address, new Set<string>());
    }
    const keySet = merged.get(address)!;
    const rawKeys = (item as any).storageKeys;
    if (Array.isArray(rawKeys)) {
      for (const rawKey of rawKeys) {
        if (typeof rawKey !== 'string') continue;
        const normalizedKey = rawKey.trim().toLowerCase();
        if (HEX_SLOT_RE.test(normalizedKey)) {
          keySet.add(normalizedKey);
        }
      }
    }
  }

  if (merged.size === 0) return undefined;

  return Array.from(merged.entries()).map(([address, keys]) => ({
    address,
    storageKeys: Array.from(keys),
  }));
};

export const hasNonEmptyAccessList = (tx?: unknown): boolean => {
  return (
    !!tx &&
    typeof tx === 'object' &&
    Array.isArray((tx as any).accessList) &&
    (tx as any).accessList.length > 0
  );
};

export const buildEip7702UnwrapAccessList = ({
  from,
  delegateAddress,
  implementationAddress,
  beaconAddress,
}: {
  from: string;
  delegateAddress: string;
  implementationAddress?: string | null;
  beaconAddress?: string | null;
}): AccessListEntry[] | undefined => {
  return normalizeAccessList([
    {
      address: from,
      storageKeys: [EIP1967_IMPLEMENTATION_SLOT, EIP1967_BEACON_SLOT],
    },
    {
      address: delegateAddress,
      storageKeys: [],
    },
    ...(implementationAddress
      ? [{ address: implementationAddress, storageKeys: [] }]
      : []),
    ...(beaconAddress ? [{ address: beaconAddress, storageKeys: [] }] : []),
  ]);
};

export const resolveEip7702UnwrapAccessList = async ({
  from,
  to,
  data,
  chainServerId,
  wrapTokenAddress,
  requestETHRpc,
}: {
  from?: string;
  to?: string;
  data?: string;
  chainServerId: string;
  wrapTokenAddress?: string;
  requestETHRpc: (
    req: { method: string; params: any[] },
    chainServerId: string
  ) => Promise<any>;
}): Promise<AccessListEntry[] | undefined> => {
  if (!from || !to || !chainServerId || !isWrapTokenWithdrawCalldata(data)) {
    return undefined;
  }
  if (
    wrapTokenAddress &&
    to.trim().toLowerCase() !== wrapTokenAddress.trim().toLowerCase()
  ) {
    return undefined;
  }

  try {
    const code = await requestETHRpc(
      {
        method: 'eth_getCode',
        params: [from, 'latest'],
      },
      chainServerId
    );
    const delegateAddress = parseEip7702DelegatedAddress(code);
    if (!delegateAddress) {
      return undefined;
    }

    const [implSlotHex, beaconSlotHex] = await Promise.all([
      requestETHRpc(
        {
          method: 'eth_getStorageAt',
          params: [from, EIP1967_IMPLEMENTATION_SLOT, 'latest'],
        },
        chainServerId
      ).catch(() => null),
      requestETHRpc(
        {
          method: 'eth_getStorageAt',
          params: [from, EIP1967_BEACON_SLOT, 'latest'],
        },
        chainServerId
      ).catch(() => null),
    ]);

    return buildEip7702UnwrapAccessList({
      from,
      delegateAddress,
      implementationAddress: parseAddressFromStorageSlot(implSlotHex),
      beaconAddress: parseAddressFromStorageSlot(beaconSlotHex),
    });
  } catch {
    return undefined;
  }
};
