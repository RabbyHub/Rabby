/** @jest-environment node */
jest.mock('@/constant', () => ({
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://test',
}));
import { preExecBatch } from '@/background/service/terminalSigning/batchPreExec';
import { preparePerpsDepositBatch } from '@/background/service/terminalSigning/perpsDepositBatch';
import { schedulerFor } from '@/background/service/terminalSigning/scheduler';
import { DEFAULT_TERMINAL_ALLOWLIST } from '@/background/service/terminalSigning';
import {
  PRE_EXEC_SCOPE,
  RECENT_PENDING_TX_MS,
  getNextLocalNonce,
  isTxGroupInScope,
} from '@/utils/preExecScope';
import { INTERNAL_REQUEST_ORIGIN } from '@/constant';
import {
  HYPE_CORE_DEPOSIT_SELECTOR,
  HYPE_CORE_DEPOSIT_WALLET,
  HYPE_USDC_TOKEN_ID,
} from '@/constant/perps';

const address = '0x' + 'ab'.repeat(20);
const chainId = 999;
const approval = {
  from: address,
  chainId,
  to: HYPE_USDC_TOKEN_ID,
  data:
    '0x095ea7b3' +
    HYPE_CORE_DEPOSIT_WALLET.slice(2).padStart(64, '0') +
    '2a'.padStart(64, '0'),
};
const deposit = {
  from: address,
  chainId,
  to: HYPE_CORE_DEPOSIT_WALLET,
  data: HYPE_CORE_DEPOSIT_SELECTOR + '2a'.padStart(64, '0') + '0'.repeat(64),
};
const ok = {
  pre_exec: { success: true },
  gas: { success: true, gas_limit: 90000, gas_used: 60000 },
};
function setup() {
  const network = {
    supports1559: true,
    isBlocked: async () => false,
    requestETHRpc: jest.fn(
      async (method: string): Promise<unknown> => {
        if (method === 'eth_getTransactionCount') return '0x5';
        if (method === 'eth_getBlockByNumber') return { baseFeePerGas: '0x5' };
        if (method === 'eth_maxPriorityFeePerGas') return '0x2';
        throw new Error(method);
      }
    ),
  };
  const simulate = jest.fn(
    async (_: Parameters<Parameters<typeof preExecBatch>[0]['simulate']>[0]) =>
      ok
  );
  const input = {
    address,
    chainId,
    network,
    steps: [approval, deposit],
    simulate,
    checkSession: jest.fn(),
    policy: DEFAULT_TERMINAL_ALLOWLIST,
    origin: 'rabby://terminal/perps' as const,
    nextNonce: (chainNonce: number) => chainNonce,
    pendingTxs: () => [],
  };
  return input;
}
it('replays reset and approval in order, with fixed fees and consecutive nonces', async () => {
  const input = setup();
  const reset = {
    ...approval,
    data: approval.data.slice(0, -64) + '0'.repeat(64),
  };
  const steps = await preExecBatch({
    ...input,
    steps: [reset, approval, deposit],
    nextNonce: () => 7,
  });
  expect(steps.map((s) => s.nonce)).toEqual(['0x7', '0x8', '0x9']);
  expect(steps[2]).toMatchObject({
    gas: '0x15f90',
    maxFeePerGas: '0xc',
    maxPriorityFeePerGas: '0x2',
  });
  input.simulate.mock.calls.forEach(([call], i) => {
    expect(call.pending_tx_list).toEqual(steps.slice(0, i));
    expect(call.updateNonce).toBe(false);
  });
});
it('rejects an invalid final recipient before simulation', async () => {
  const input = setup();
  input.steps[1] = { ...deposit, to: address };
  await expect(preExecBatch(input)).rejects.toThrow('policy');
  expect(input.simulate).not.toHaveBeenCalled();
});
it('never submits the approval when deposit simulation fails and releases the reservation', async () => {
  const input = setup();
  input.simulate
    .mockResolvedValueOnce(ok)
    .mockResolvedValueOnce({ ...ok, pre_exec: { success: false } });
  const submit = jest.fn();
  const scheduler = schedulerFor({});
  const job = preparePerpsDepositBatch(
    scheduler,
    { address, type: 'Simple Key Pair', brandName: 'Private Key' },
    input.steps,
    input.checkSession,
    submit,
    async (_, __, steps) => ({
      network: input.network,
      txs: await preExecBatch({ ...input, steps }),
    })
  );
  await expect(job()).rejects.toThrow('step 2');
  expect(submit).not.toHaveBeenCalled();
  expect(scheduler.busy).toBe(false);
});
it('discards a stale nonce or expired quote and rejects malformed gas', async () => {
  const input = setup();
  input.network.requestETHRpc.mockResolvedValueOnce('0x4');
  await expect(preExecBatch(input)).rejects.toThrow('nonce changed');
  input.simulate.mockResolvedValueOnce({
    ...ok,
    gas: { ...ok.gas, gas_limit: 1 },
  });
  await expect(preExecBatch(input)).rejects.toThrow('gas estimate');
  input.simulate.mockImplementationOnce(async () => {
    input.checkSession.mockImplementation(() => {
      throw new Error('expired');
    });
    return ok;
  });
  await expect(preExecBatch(input)).rejects.toThrow('expired');
});

it('keeps the local Perps prefix and explicit legacy fees', async () => {
  const input = setup();
  const prior = {
    ...approval,
    value: '0x0',
    nonce: '0x4',
    gasPrice: '0x1',
    gas: '0x10000',
  };
  const steps = await preExecBatch({
    ...input,
    steps: input.steps.map((step) => ({ ...step, gasPrice: '0x3' })),
    pendingTxs: () => [prior],
  });
  expect(steps[0].gasPrice).toBe('0x3');
  expect(input.simulate.mock.calls[1][0].pending_tx_list).toEqual([
    prior,
    steps[0],
  ]);
});
it('times out pending RPC reads without starting simulation', async () => {
  jest.useFakeTimers();
  try {
    const input = setup();
    input.network.requestETHRpc.mockReturnValueOnce(new Promise(() => {}));
    const result = preExecBatch(input);
    jest.advanceTimersByTime(20001);
    await expect(result).rejects.toThrow('timed out');
    expect(input.simulate).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});
it('leaves a standalone deposit on the existing execution path', async () => {
  const submit = jest.fn().mockResolvedValue('hash');
  const prepare = jest.fn();
  const job = preparePerpsDepositBatch(
    schedulerFor({}),
    { address, type: 'Simple Key Pair', brandName: 'Private Key' },
    [deposit],
    jest.fn(),
    submit,
    prepare
  );
  await expect(job()).resolves.toEqual(['hash']);
  expect(prepare).not.toHaveBeenCalled();
  expect(submit.mock.calls[0][0].tx).toEqual(deposit);
});

it('queues a second Perps batch behind pending Perps history but not behind a Swap past a nonce gap', async () => {
  const input = setup();
  // RPC pending nonce lags at 0x1 while Perps batch 1 (0x1, 0x2) and an unrelated Swap tx (0x9) are pending.
  input.network.requestETHRpc.mockImplementation(async (method: string) => {
    if (method === 'eth_getTransactionCount') return '0x1';
    if (method === 'eth_getBlockByNumber') return { baseFeePerGas: '0x5' };
    if (method === 'eth_maxPriorityFeePerGas') return '0x2';
    throw new Error(method);
  });
  const priorApprove = {
    ...approval,
    value: '0x0',
    nonce: '0x1',
    gasPrice: '0x1',
    gas: '0x10000',
  };
  const priorDeposit = {
    ...deposit,
    value: '0x0',
    nonce: '0x2',
    gasPrice: '0x1',
    gas: '0x10000',
  };
  const unrelatedSwap = {
    ...approval,
    value: '0x0',
    nonce: '0x9',
    gasPrice: '0x1',
    gas: '0x10000',
  };
  const groups = [
    {
      chainId,
      nonce: 1,
      isPending: true,
      $ctx: { ga: { preExecScope: PRE_EXEC_SCOPE.Perps } },
      txs: [{ rawTx: priorApprove, site: { origin: INTERNAL_REQUEST_ORIGIN } }],
    },
    {
      chainId,
      nonce: 2,
      isPending: true,
      $ctx: { ga: { preExecScope: PRE_EXEC_SCOPE.Perps } },
      txs: [{ rawTx: priorDeposit, site: { origin: INTERNAL_REQUEST_ORIGIN } }],
    },
    {
      chainId,
      nonce: 9,
      isPending: true,
      $ctx: { ga: { preExecScope: PRE_EXEC_SCOPE.Swap } },
      txs: [
        {
          rawTx: unrelatedSwap,
          createdAt: Date.now(),
          site: { origin: INTERNAL_REQUEST_ORIGIN },
        },
      ],
    },
  ];
  const steps = await preExecBatch({
    ...input,
    nextNonce: (chainNonce) =>
      getNextLocalNonce(groups as any, {
        chainId,
        chainNonce,
        scope: PRE_EXEC_SCOPE.Perps,
      }),
    pendingTxs: (nonce) =>
      groups
        .filter(
          (g) =>
            g.nonce < Number(nonce) &&
            isTxGroupInScope(g as any, PRE_EXEC_SCOPE.Perps)
        )
        .map((g) => g.txs[0].rawTx),
  });
  expect(steps.map((s) => s.nonce)).toEqual(['0x3', '0x4']);
  expect(input.simulate.mock.calls[0][0].pending_tx_list).toEqual([
    priorApprove,
    priorDeposit,
  ]);
  expect(input.simulate.mock.calls[1][0].pending_tx_list).toEqual([
    priorApprove,
    priorDeposit,
    steps[0],
  ]);
});

it.each([
  ['recent', 0, ['0x6', '0x7']],
  ['old', RECENT_PENDING_TX_MS, ['0x5', '0x6']],
])(
  'queues behind a %s pending tx of another module only while it is recent, and never replays it',
  async (_, age, nonces) => {
    const input = setup();
    const swap = { ...approval, value: '0x0', nonce: '0x5', gasPrice: '0x1' };
    const group = {
      chainId,
      nonce: 5,
      isPending: true,
      $ctx: { ga: { preExecScope: PRE_EXEC_SCOPE.Swap } },
      txs: [
        {
          rawTx: swap,
          createdAt: Date.now() - age,
          site: { origin: INTERNAL_REQUEST_ORIGIN },
        },
      ],
    };
    const steps = await preExecBatch({
      ...input,
      nextNonce: (chainNonce) =>
        getNextLocalNonce([group] as any, {
          chainId,
          chainNonce,
          scope: PRE_EXEC_SCOPE.Perps,
        }),
      pendingTxs: () =>
        isTxGroupInScope(group as any, PRE_EXEC_SCOPE.Perps) ? [swap] : [],
    });
    expect(steps.map((s) => s.nonce)).toEqual(nonces);
    expect(input.simulate.mock.calls[0][0].pending_tx_list).toEqual([]);
  }
);

it('refuses a nonce below the one the chain reports', async () => {
  const input = setup();
  await expect(preExecBatch({ ...input, nextNonce: () => 4 })).rejects.toThrow(
    'Invalid pending nonce'
  );
  expect(input.simulate).not.toHaveBeenCalled();
});

it('rejects a batch before signing when simulated total gas exceeds the reviewed budget', async () => {
  const input = setup();
  // Each step has gas_limit 90000 and maxFeePerGas 0xc (12 wei) => 2 * 90000 * 12 = 2160000 wei.
  await expect(
    preExecBatch({ ...input, maxTotalGasWei: 2159999n })
  ).rejects.toThrow('reviewed budget');
  await expect(
    preExecBatch({ ...input, maxTotalGasWei: 2160000n })
  ).resolves.toHaveLength(2);
});
