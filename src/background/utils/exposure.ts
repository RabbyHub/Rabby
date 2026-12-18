import PQueue from 'p-queue';

type ScanChain = { name: string; serverId: string };

export type ExposureScan = {
  /** A transaction was found. The public key is known. */
  exposed: boolean;
  checked: number;
  /** Networks that gave no usable answer. Unknown, never zero. */
  failed: string[];
};

// Rabby's RPC helper has a timeout per URL and may try several. This caps the
// whole read for one network.
const SCAN_TIMEOUT = 15_000;

const readCount = async (read: () => Promise<unknown>) => {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), SCAN_TIMEOUT);
  });
  try {
    const count = await Promise.race([read(), timeout]);
    if (typeof count !== 'string' || !/^0x[0-9a-f]+$/i.test(count)) {
      throw new Error('malformed transaction count');
    }
    return BigInt(count);
  } finally {
    clearTimeout(timer!);
  }
};

/**
 * Looks for any sent transaction, on every network, stopping at the first hit.
 * An applied EIP-7702 authorization also raises the count, so it is covered.
 * Off-chain signatures are not: zero everywhere does not mean "never signed".
 */
export const scanExposure = async (
  chains: ScanChain[],
  readTransactionCount: (serverId: string) => Promise<unknown>
): Promise<ExposureScan> => {
  if (!chains.length) throw new Error('No networks to check');
  const result: ExposureScan = { exposed: false, checked: 0, failed: [] };
  const queue = new PQueue({ concurrency: 8 });
  await queue.addAll(
    chains.map((chain) => async () => {
      if (result.exposed) return;
      try {
        const count = await readCount(() =>
          readTransactionCount(chain.serverId)
        );
        result.checked += 1;
        if (count > 0n) result.exposed = true;
      } catch {
        result.failed.push(chain.name);
      }
    })
  );
  return result;
};
