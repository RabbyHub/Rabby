import BigNumber from 'bignumber.js';

type Transfer = {
  chainId?: number;
  from?: string;
  to?: string | null;
  value?: string | number;
  data?: string;
  authorizationList?: unknown;
};

// Estimate on both sides of the fork. Only lower the legacy floor when the
// network actually returns a lower estimate for the transaction being signed.
export const isEthereumNetwork = (id?: number) =>
  id === 1 || id === 11155111 || id === 560048;

export const isEthTransfer = (tx: Transfer) =>
  isEthereumNetwork(tx.chainId) &&
  !!tx.to &&
  !!tx.from &&
  !tx.authorizationList &&
  (!tx.data || tx.data === '0x');

export const isUsableGas = (value: number) =>
  Number.isSafeInteger(value) && value >= 12000;

export function gasLimitFloor(tx: Transfer, estimate: unknown) {
  const gas = Number(estimate);
  if (!isEthTransfer(tx) || !isUsableGas(gas)) {
    return 21000;
  }
  // Only a successful, state-aware estimate can price a new recipient.
  const self = tx.from!.toLowerCase() === tx.to!.toLowerCase();
  const minimum = self ? 12000 : Number(tx.value) ? 21000 : 15000;
  return Math.max(minimum, gas);
}

// An internal preset (in particular MAX) is useful only while it still
// covers the independent estimate. Manual edits are validated separately.
export function canKeepGasLimit(
  tx: Transfer,
  limit: unknown,
  estimate: unknown
) {
  if (!limit) return false;
  if (!isEthTransfer(tx)) return true;
  return (
    Number.isSafeInteger(Number(limit)) &&
    isUsableGas(Number(estimate)) &&
    Number(limit) >= gasLimitFloor(tx, estimate)
  );
}

type TransferRpc = (data: {
  method: string;
  params: unknown[];
}) => Promise<string>;

// Start alongside pre-execution. Settle even if the simulation is abandoned
// before the caller consumes the estimate. Never forward an old gas cap.
export async function prepareTransferGas(tx: Transfer, request: TransferRpc) {
  if (!isEthTransfer(tx)) return 0;
  try {
    const gas = Number(
      await request({
        method: 'eth_estimateGas',
        params: [
          {
            from: tx.from,
            to: tx.to,
            value: tx.value || '0x0',
            data: tx.data || '0x',
            gasPrice: '0x0',
          },
        ],
      })
    );
    return isUsableGas(gas) ? gas : 0;
  } catch {
    return 0;
  }
}

export function resolveTransferGas(
  tx: Transfer,
  simulation: number,
  rpcGas: number
) {
  const fallback = isUsableGas(simulation) ? gasLimitFloor(tx, simulation) : 0;
  if (!isUsableGas(rpcGas)) return fallback;
  // A legacy simulator may still quote 21,000 for a zero-value or self transfer.
  return gasLimitFloor(
    tx,
    fallback > 21000 ? Math.max(fallback, rpcGas) : rpcGas
  );
}

export async function getTransferEstimate(
  tx: Transfer,
  simulation: number,
  request: TransferRpc
) {
  return resolveTransferGas(
    tx,
    simulation,
    await prepareTransferGas(tx, request)
  );
}

export function transferKey(tx: Transfer) {
  return JSON.stringify([
    tx.chainId,
    tx.from?.toLowerCase(),
    tx.to?.toLowerCase(),
    new BigNumber(tx.value || 0).toFixed(),
    tx.data || '0x',
  ]);
}

type Estimate = (value: string) => Promise<string>;

// An empty account and an existing EOA can both return empty code. Probe a
// non-zero transfer and verify the actual amount before committing MAX.
export async function estimateMaxTransfer({
  balance,
  gasPrice,
  estimate,
  shouldBuffer,
}: {
  balance: string;
  gasPrice: number;
  estimate: Estimate;
  shouldBuffer: () => Promise<boolean>;
}) {
  const rawBalance = new BigNumber(balance);
  const price = new BigNumber(gasPrice).integerValue(BigNumber.ROUND_CEIL);
  if (!rawBalance.gt(0) || !price.isFinite() || price.lt(0)) return;
  let value = '0x1';
  const [buffer, firstEstimate] = await Promise.all([
    shouldBuffer(),
    estimate(value),
  ]);
  let limit = 0;
  // A value-sensitive recipient may cost more than the initial probe.
  for (let i = 0; i < 3; i++) {
    const gas = Number(i === 0 ? firstEstimate : await estimate(value));
    if (!isUsableGas(gas)) return;
    if (gas <= limit) return { gasLimit: limit, value };
    limit = buffer ? Math.ceil(gas * 1.5) : gas;
    if (!Number.isSafeInteger(limit)) return;
    const amount = rawBalance.minus(price.times(limit));
    if (!amount.gt(0)) return { gasLimit: limit, value: '0x0' };
    value = '0x' + amount.toString(16);
  }
}
