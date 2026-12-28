import {
  canKeepGasLimit,
  estimateMaxTransfer,
  gasLimitFloor,
  getTransferEstimate,
  prepareTransferGas,
  resolveTransferGas,
  isEthTransfer,
  transferKey,
} from '@/utils/transferGas';
import { buildFingerprint } from '@/ui/component/MiniSignV2/domain/ctx';

const tx = {
  chainId: 1,
  from: '0x0000000000000000000000000000000000000001',
  to: '0x0000000000000000000000000000000000000002',
  data: '0x',
  value: '0x1',
  gas: '0x5208',
};
const hex = (n: number) => '0x' + n.toString(16);

describe('Ethereum transfer gas', () => {
  it('requires a matching network and an estimate to lower the legacy minimum', () => {
    const self = { ...tx, to: tx.from, value: '0x0' };
    expect(gasLimitFloor(self, 12000)).toBe(12000);
    expect(canKeepGasLimit(self, hex(18000), 12000)).toBe(true);
    expect(gasLimitFloor(self, 0)).toBe(21000);
    expect(gasLimitFloor(self, 21000)).toBe(21000);
    expect(gasLimitFloor({ ...self, chainId: 10 }, 12000)).toBe(21000);
    expect(
      gasLimitFloor({ ...tx, chainId: 11155111, value: '0x0' }, 15000)
    ).toBe(15000);
    expect(gasLimitFloor({ ...tx, chainId: 560048 }, 15000)).toBe(21000);
    expect(isEthTransfer({ ...tx, data: '0x01' })).toBe(false);
    expect(isEthTransfer({ ...tx, authorizationList: [{}] })).toBe(false);
    expect(isEthTransfer({ ...tx, to: null })).toBe(false);
  });

  it('checks actual value without forwarding a stale limit or a fee cap', async () => {
    const request = jest.fn().mockResolvedValue(hex(204600));
    const gas = await getTransferEstimate(tx, 21000, request);
    expect(request).toHaveBeenCalledWith({
      method: 'eth_estimateGas',
      params: [
        {
          from: tx.from,
          to: tx.to,
          data: tx.data,
          value: tx.value,
          gasPrice: '0x0',
        },
      ],
    });
    expect(gas).toBe(204600);
    expect(canKeepGasLimit(tx, tx.gas, gas)).toBe(false);
    expect(canKeepGasLimit(tx, tx.gas, 21000)).toBe(true);
    expect(gasLimitFloor(tx, gas)).toBe(204600);
    expect(
      await getTransferEstimate({ ...tx, value: '0x0' }, 21000, async () =>
        hex(15000)
      )
    ).toBe(15000);
  });

  it('never substitutes the preset when both estimation paths fail', async () => {
    const request = jest.fn().mockRejectedValue(new Error('RPC unavailable'));
    expect(await getTransferEstimate(tx, 0, request)).toBe(0);
    expect(await getTransferEstimate(tx, 204600, request)).toBe(204600);
    expect(canKeepGasLimit(tx, tx.gas, 0)).toBe(false);
  });

  it('starts the MAX probe before the recipient code resolves and reuses it once', async () => {
    let resolveBuffer!: (buffer: boolean) => void;
    const buffer = new Promise<boolean>((resolve) => {
      resolveBuffer = resolve;
    });
    const estimate = jest.fn().mockResolvedValue(hex(40000));
    const pending = estimateMaxTransfer({
      balance: '1000000',
      gasPrice: 2,
      estimate,
      shouldBuffer: () => buffer,
    });
    expect(estimate.mock.calls).toEqual([['0x1']]);
    resolveBuffer(true);
    expect(await pending).toEqual({ gasLimit: 60000, value: hex(880000) });
    expect(estimate.mock.calls).toEqual([['0x1'], [hex(880000)]]);
  });

  it('skips ineligible RPCs and keeps the higher state-dependent estimate', async () => {
    const request = jest.fn().mockResolvedValue(hex(21000));
    expect(await prepareTransferGas({ ...tx, chainId: 10 }, request)).toBe(0);
    expect(await prepareTransferGas({ ...tx, data: '0xff' }, request)).toBe(0);
    expect(request).not.toHaveBeenCalled();
    const rpcGas = await prepareTransferGas(tx, request);
    expect(resolveTransferGas(tx, 204600, rpcGas)).toBe(204600);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('reserves the final amount and rechecks it if gas increases', async () => {
    const estimate = jest
      .fn()
      .mockResolvedValueOnce(hex(21000))
      .mockResolvedValue(hex(204600));
    const result = await estimateMaxTransfer({
      balance: '1000000',
      gasPrice: 2,
      estimate,
      shouldBuffer: async () => false,
    });
    expect(estimate.mock.calls).toEqual([
      ['0x1'],
      [hex(958000)],
      [hex(590800)],
    ]);
    expect(result).toEqual({ value: hex(590800), gasLimit: 204600 });
  });

  it('buffers code recipients and rejects missing or unstable estimates', async () => {
    const inputs = {
      balance: '0xf4240',
      gasPrice: 2,
      shouldBuffer: async () => true,
    };
    expect(
      await estimateMaxTransfer({ ...inputs, estimate: async () => hex(40000) })
    ).toEqual({ value: hex(880000), gasLimit: 60000 });
    expect(
      await estimateMaxTransfer({ ...inputs, estimate: async () => '0x0' })
    ).toBeUndefined();
    let gas = 21000;
    expect(
      await estimateMaxTransfer({
        ...inputs,
        estimate: async () => hex((gas *= 2)),
      })
    ).toBeUndefined();
    expect(
      await estimateMaxTransfer({
        ...inputs,
        balance: '1',
        estimate: async () => hex(21000),
      })
    ).toEqual({ value: '0x0', gasLimit: 31500 });
  });

  it('isolates reservations by transaction and invalidates prefetched signer state on gas changes', () => {
    for (const change of [
      { to: tx.from },
      { from: tx.to },
      { chainId: 10 },
      { value: '0x2' },
      { data: '0xab' },
    ]) {
      expect(transferKey({ ...tx, ...change })).not.toBe(transferKey(tx));
    }
    const first = buildFingerprint([tx as any]);
    expect(buildFingerprint([{ ...tx, gas: hex(204600) } as any])).not.toBe(
      first
    );
    expect(buildFingerprint([{ ...tx, gasPrice: '0x12' } as any])).not.toBe(
      first
    );
  });
});
