/** @jest-environment node */
import { WrapTokenAddressMap } from '@rabby-wallet/rabby-swap';
import {
  assertSwapSequence,
  approvalData,
  matchesWrap,
  swapPlan,
  preparationError,
} from '@/ui/terminal/pages/Trade/Swap/transactions';

const from = '0x1111111111111111111111111111111111111111';
const token = '0x2222222222222222222222222222222222222222';
const spender = '0x3333333333333333333333333333333333333333';
const tx = {
  chainId: 1,
  from,
  to: WrapTokenAddressMap.ETH,
  data: '0xd0e30db0',
  value: '0x1',
};
const approve = {
  ...tx,
  to: token,
  value: '0x0',
  data: approvalData(spender, 1n),
};
const clear = { ...approve, data: approvalData(spender, 0n) };

describe('Terminal swap, validation only', () => {
  it('requires an exact wrap call on the supported chain', () => {
    expect(matchesWrap(tx, 'ETH', true, 1n)).toBe(true);
    expect(matchesWrap(tx, 'BSC', true, 1n)).toBe(false);
    for (const patch of [
      { data: tx.data + '00' },
      { to: from },
      { value: '0x0' },
    ])
      expect(matchesWrap({ ...tx, ...patch }, 'ETH', true, 1n)).toBe(false);
  });
  it('binds only a positive integer quote gas price to the build', () => {
    const plan = (gasPrice: number) =>
      swapPlan(
        {
          pay: { id: 'eth', decimals: 0 },
          receive: { id: tx.to },
          address: from,
          amount: '1',
          chain: { id: 1, enum: 'ETH', nativeTokenAddress: 'eth' },
        } as Parameters<typeof swapPlan>[0],
        {
          selected: {
            name: 'WrapToken',
            data: { tx, fromTokenAmount: '1' },
            preExecResult: { gasPrice, isSdkPass: true },
          },
          valid: true,
          wrap: true,
          output: '1',
          tolerance: '0',
        } as Parameters<typeof swapPlan>[1]
      );
    expect(plan(10).params.gasPrice).toBe(10);
    for (const price of [0, -1, 1.1, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => plan(price)).toThrow('Invalid swap');
    }
  });
  it('blocks incomplete, stale or sponsored simulations', () => {
    const step = {
      tx: { nonce: '0x1', gasPrice: '0xa', gas: '0x5208' },
      gasLimit: '0x5208',
      preExecResult: { pre_exec: { success: true }, gas: { success: true } },
    };
    const base = {
      gasMethod: 'native',
      isBlocked: false,
      txsCalc: [step],
      selectedGas: { price: 10 },
    };
    const check = (change: object, count = 1) =>
      preparationError(
        { ...base, ...change } as Parameters<typeof preparationError>[0],
        count,
        10
      );
    expect(check({})).toBeUndefined();
    expect(check({}, 2)).toBeTruthy();
    expect(check({ txsCalc: [step, step] }, 2)).toBeTruthy();
    for (const patch of [
      { isBlocked: true },
      { gasMethod: 'gasAccount' },
      { useGasless: true },
      { isGasNotEnough: true },
      { checkErrors: [{ level: 'forbidden' }] },
      { selectedGas: { price: 12 } },
      { txsCalc: [{ ...step, preExecResult: {} }] },
      { txsCalc: [{ ...step, gasLimit: '0x9999' }] },
      { txsCalc: [{ ...step, tx: { ...step.tx, gasPrice: '0xb' } }] },
      { txsCalc: [{ ...step, tx: { ...step.tx, nonce: '' } }] },
    ])
      expect(check(patch)).toBeTruthy();
  });
  it('matches every authorization before the exact final transaction', () => {
    const check = (txs: typeof tx[], steps: bigint[]) =>
      assertSwapSequence(txs, tx, token, spender, steps);
    check([tx], []);
    check([approve, tx], [1n]);
    check([clear, approve, tx], [0n, 1n]);
    for (const bad of [
      [clear, approve],
      [approve, tx],
      [approve, clear, tx],
      [clear, { ...approve, to: spender }, tx],
      [clear, { ...approve, data: approvalData(from, 1n) }, tx],
      [clear, { ...approve, data: approvalData(spender, 2n ** 256n - 1n) }, tx],
      [clear, approve, { ...tx, from: spender }],
      [clear, approve, { ...tx, chainId: 56 }],
      [clear, approve, { ...tx, value: '0x2' }],
    ])
      expect(() => check(bad, [0n, 1n])).toThrow();
  });
});
