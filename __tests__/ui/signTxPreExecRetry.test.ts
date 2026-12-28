import { canKeepGasLimit, prepareTransferGas } from '@/utils/transferGas';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import BigNumber from 'bignumber.js';
import { isEqual } from 'lodash';
import { isTxGroupInScope } from '@/utils/preExecScope';
import { findMaxGasTx } from '@/utils/tx';

jest.mock('@/constant', () => ({
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
}));

// Run the real retry pipeline and gas editor without mounting unrelated wallet UI.
function readCallbacks(file: string, names: string[]) {
  const filename = resolve(__dirname, '../../src', file);
  const source = ts.createSourceFile(
    filename,
    readFileSync(filename, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const functions: Record<string, string> = {};
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const name = node.name.getText(source);
      if (names.includes(name)) {
        const value = ts.isCallExpression(node.initializer)
          ? node.initializer.arguments[0]
          : node.initializer;
        functions[name] = ts.transpileModule(`(${value.getText(source)})`, {
          compilerOptions: { target: ts.ScriptTarget.ES2020 },
        }).outputText;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return functions;
}

const callbacks = {
  ...readCallbacks('ui/views/Approval/components/SignTx.tsx', [
    'retryPreExec',
    'schedulePreExecRetry',
    'clearPreExecRetry',
    'getSimulationGas',
    'applySimulation',
    'handleGasChange',
    'handleTxChange',
  ]),
  ...readCallbacks('utils/transaction.ts', [
    'buildPreExecTxRequest',
    'getPendingTxs',
    'buildPendingTxList',
    'resolve1559MaxPriorityFee',
  ]),
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

const success = {
  pre_exec: { success: true },
  gas: { success: true, gas_used: 35000, gas_limit: 40000 },
};
const actions = { type: 'single', actions: [{ ctx: { amount: 1 } }] };
const approval = { id: 'approval-1', data: { approvalComponent: 'SignTx' } };
const tx = {
  chainId: 1,
  from: '0xfrom',
  to: '0xto',
  nonce: '0x4',
  gasPrice: '0x9',
  gas: '0x7530',
};

// A pending Rabby tx of the feature being signed (see `pendingTxScope`).
function pendingGroup(nonce: number, source = 'swap') {
  return {
    chainId: tx.chainId,
    nonce,
    $ctx: { ga: { source } },
    txs: [
      {
        rawTx: { ...tx, nonce: `0x${nonce.toString(16)}` },
        site: { origin: 'chrome-extension://rabby' },
      },
    ],
  };
}

function fixture() {
  const preExecTx = jest.fn().mockResolvedValue(success);
  const retry = {
    request: {
      tx,
      origin: 'dapp',
      address: tx.from,
      pending_tx_list: [] as { nonce: string }[],
      delegate_call: false,
    },
    prepareActions: jest.fn().mockResolvedValue(actions),
  };
  const nextRender: Record<string, unknown> = {};
  const context: Record<string, any> = {
    BigNumber,
    canKeepGasLimit,
    prepareTransferGas,
    isEqual,
    intToHex: (n: number) => `0x${n.toString(16)}`,
    tx,
    chainId: 1,
    chain: {},
    gasToken: { decimals: 18 },
    nativeTokenBalance: '1',
    realNonce: tx.nonce,
    gasLimit: tx.gas,
    origin: 'dapp',
    INTERNAL_REQUEST_ORIGIN: 'internal',
    updateNonce: true,
    manuallyChangeGasLimit: false,
    selectedGas: {},
    support1559: false,
    enable7702: false,
    isGnosisAccount: false,
    isViewGnosisSafe: false,
    isCoboArugsAccount: false,
    checkTxValueInBalance: true,
    explainEpochRef: { current: 1 },
    preparationGasReadyRef: { current: true },
    refreshedPreExecEpochRef: { current: undefined },
    txRevisionRef: { current: 0 },
    renderTxRevision: 0,
    preparedActionsRef: { current: actions },
    securityEngineCtx: { current: null },
    preExecRetryTimerRef: { current: null },
    PRE_EXEC_RETRY_INTERVAL: 1000,
    getApproval: jest.fn().mockResolvedValue(approval),
    approvalId: approval.id,
    pendingTxScope: 'swap',
    isTxGroupInScope,
    findMaxGasTx,
    wallet: {
      openapi: { preExecTx },
      requestETHRpc: jest.fn().mockResolvedValue('0x5208'),
      getTransactionHistory: jest.fn().mockResolvedValue({ pendings: [] }),
      getRecommendGas: jest
        .fn()
        .mockResolvedValue({ gasUsed: 35000, gas: 40000, needRatio: true }),
    },
    calcGasLimit: jest
      .fn()
      .mockResolvedValue({ gasLimit: '0xc350', recommendGasLimitRatio: 1.25 }),
    setGasUsed: jest.fn(),
    setMaxPriorityFee: jest.fn(),
    setIsReady: jest.fn(),
    setUpdateId: jest.fn(),
    setTxDetail: jest.fn(),
    setPreprocessSuccess: jest.fn(),
    setRecommendGasLimit: jest.fn(),
    setRecommendGasLimitRatio: jest.fn(),
    invalidateSecurity: jest.fn(),
    setPreparedActions: jest.fn(),
    setGasLimit: jest.fn((value) => {
      nextRender.gasLimit = value;
    }),
    setRealNonce: jest.fn((value) => {
      nextRender.realNonce = value;
    }),
    setTx: jest.fn((value) => {
      nextRender.tx = value;
    }),
    setSelectedGas: jest.fn((value) => {
      nextRender.selectedGas = value;
    }),
    setNonceChanged: jest.fn((value) => {
      nextRender.updateNonce = !value;
    }),
    setManuallyChangeGasLimit: jest.fn((value) => {
      nextRender.manuallyChangeGasLimit = value;
    }),
    setTimeout,
    clearTimeout,
  };
  for (const [name, code] of Object.entries(callbacks)) {
    context[name] = runInNewContext(code, context);
  }
  return {
    context,
    preExecTx,
    retry,
    run: () => context.retryPreExec(retry, 1),
    render: () =>
      Object.assign(context, nextRender, {
        renderTxRevision: context.txRevisionRef.current,
      }),
  };
}

test('applies a successful retry once and keeps the same nonce and fee', async () => {
  const { context, preExecTx, retry, run } = fixture();
  expect(await run()).toBe(true);
  expect(preExecTx).toHaveBeenCalledTimes(1);
  expect(retry.prepareActions.mock.calls[0][0]).toBe(success);
  expect(context.setTxDetail).toHaveBeenCalledWith(success);
  expect(context.setGasUsed).toHaveBeenCalledWith(35000);
  expect(context.setGasLimit).toHaveBeenCalledWith('0xc350');
  expect(context.setTx).not.toHaveBeenCalled();
  expect(context.setRealNonce).not.toHaveBeenCalled();
  expect(context.setSelectedGas).not.toHaveBeenCalled();
  expect(context.refreshedPreExecEpochRef.current).toBe(
    context.explainEpochRef.current
  );
  expect(context.invalidateSecurity).not.toHaveBeenCalled();
});

test('drops a completed transaction on the next retry even when the signing nonce stays the same', async () => {
  const { context, preExecTx, retry, run } = fixture();
  retry.request.pending_tx_list = [{ nonce: '0x3' }];
  context.wallet.getTransactionHistory.mockResolvedValueOnce({
    pendings: [pendingGroup(3)],
  });
  preExecTx.mockResolvedValueOnce({ pre_exec: { success: false } });

  expect(await run()).toBe(false);
  expect(context.wallet.requestETHRpc).not.toHaveBeenCalled();
  expect(preExecTx.mock.calls[0][0]).toMatchObject({
    tx: { nonce: '0x4' },
    pending_tx_list: [{ nonce: '0x3' }],
  });

  // The background watcher has since marked nonce 3 as completed.
  expect(await run()).toBe(true);
  expect(context.wallet.requestETHRpc).toHaveBeenCalledTimes(1);
  expect(preExecTx.mock.calls[1][0]).toMatchObject({
    tx: { nonce: '0x4' },
    pending_tx_list: [],
  });
  expect(context.wallet.getTransactionHistory).toHaveBeenCalledTimes(2);
  expect(context.wallet.getTransactionHistory).toHaveBeenCalledWith(tx.from);
  expect(context.setRealNonce).not.toHaveBeenCalled();
});

test('invalidates old risk acknowledgements when simulated action inputs change', async () => {
  const { context, retry, run } = fixture();
  const updated = { type: 'single', actions: [{ ctx: { amount: 2 } }] };
  retry.prepareActions.mockResolvedValue(updated);
  expect(await run()).toBe(true);
  expect(context.invalidateSecurity).toHaveBeenCalledTimes(1);
  expect(context.setPreparedActions).toHaveBeenCalledWith(updated);
  expect(context.securityEngineCtx.current).toBe(updated.actions[0].ctx);
});

test('keeps edited fees and gas limit when pending history changes under the same nonce', async () => {
  const { context, preExecTx, run, render } = fixture();
  context.support1559 = true;
  context.tx = { ...tx, gasPrice: undefined, data: '0x1234', value: '0xa' };
  const started = deferred<void>();
  const history = deferred<{ pendings: [] }>();
  context.wallet.getTransactionHistory.mockImplementationOnce(() => {
    started.resolve();
    return history.promise;
  });
  const first = run();
  await started.promise;
  context.handleGasChange({
    level: 'fast',
    gasLimit: 65000,
    price: 27,
    maxPriorityFee: 3,
    nonce: 4,
  });
  render();
  history.resolve({ pendings: [] });
  expect(await first).toBe(false);
  expect(preExecTx).not.toHaveBeenCalled();

  expect(await run()).toBe(true);
  expect(preExecTx.mock.calls[0][0].tx).toMatchObject({
    nonce: '0x4',
    gas: '0xfde8',
    maxFeePerGas: '0x1b',
    maxPriorityFeePerGas: '0x3',
    data: '0x1234',
    value: '0xa',
  });
  expect(context.setTx).toHaveBeenCalledTimes(1);
  expect(context.setGasLimit).toHaveBeenCalledTimes(1);
  expect(context.setMaxPriorityFee).toHaveBeenCalledTimes(1);
});

test('a calldata edit invalidates a retry before its simulation can be applied', async () => {
  const { context, preExecTx, run, render } = fixture();
  const sent = deferred<void>();
  const response = deferred<typeof success>();
  preExecTx.mockImplementationOnce(() => {
    sent.resolve();
    return response.promise;
  });
  const first = run();
  await sent.promise;
  context.handleTxChange({ data: '0x1234' });
  render();
  response.resolve(success);
  await first;
  expect(context.tx.data).toBe('0x1234');
  expect(context.setTxDetail).not.toHaveBeenCalled();
  expect(context.setGasLimit).not.toHaveBeenCalled();
});

test('a late result cannot revert a confirmed nonce, gas limit or gas price edit', async () => {
  const { context, preExecTx, run, render } = fixture();
  const sent = deferred<void>();
  const response = deferred<typeof success>();
  preExecTx.mockImplementationOnce(() => {
    sent.resolve();
    return response.promise;
  });
  const first = run();
  await sent.promise;
  context.handleGasChange({
    level: 'fast',
    gasLimit: 65000,
    price: 27,
    nonce: 7,
  });
  // A timer can fire after the edit handler but before its next render.
  expect(await run()).toBe(false);
  expect(preExecTx).toHaveBeenCalledTimes(1);
  render();
  response.resolve(success);
  expect(await first).toBe(false);
  expect(context.setTxDetail).not.toHaveBeenCalled();

  context.wallet.getTransactionHistory.mockResolvedValue({
    pendings: [pendingGroup(5), pendingGroup(7)],
  });
  expect(await run()).toBe(true);
  expect(preExecTx.mock.calls[1][0]).toMatchObject({
    tx: { nonce: '0x7', gas: '0xfde8', gasPrice: '0x1b' },
    pending_tx_list: [{ nonce: '0x5' }],
    updateNonce: false,
  });
  expect(context.setTxDetail).toHaveBeenCalledTimes(1);
  expect(context.setGasUsed).toHaveBeenCalledWith(35000);
  expect(context.gasLimit).toBe('0xfde8');
  expect(context.setGasLimit).toHaveBeenCalledTimes(1);
  expect(context.setRealNonce).toHaveBeenCalledTimes(1);
  expect(context.setTx).toHaveBeenCalledTimes(1);
  expect(context.calcGasLimit).not.toHaveBeenCalled();
});

test('keeps an internal transaction’s manually chosen limit when its original request supplies gas', async () => {
  const { context, run } = fixture();
  context.origin = context.INTERNAL_REQUEST_ORIGIN;
  context.manuallyChangeGasLimit = true;
  context.gasLimit = '0xffff';
  expect(await run()).toBe(true);
  expect(context.setGasUsed).toHaveBeenCalledWith(35000);
  expect(context.setGasLimit).not.toHaveBeenCalled();
});

test.each(['revision', 'epoch', 'approval'])(
  'discards a result after the %s changes during gas calculation',
  async (change) => {
    const { context, run } = fixture();
    const started = deferred<void>();
    const calculation = deferred<{ gasLimit: string }>();
    context.calcGasLimit.mockImplementationOnce(() => {
      started.resolve();
      return calculation.promise;
    });
    const pending = run();
    await started.promise;
    if (change === 'revision') context.txRevisionRef.current += 1;
    if (change === 'epoch') context.explainEpochRef.current += 1;
    if (change === 'approval')
      context.getApproval.mockResolvedValue({ ...approval, id: 'other' });
    calculation.resolve({ gasLimit: '0xbeef' });
    await pending;
    expect(context.setTxDetail).not.toHaveBeenCalled();
    expect(context.setGasLimit).not.toHaveBeenCalled();
  }
);

test('schedules one timer after a failed retry resolves and stops at success', async () => {
  const { context, preExecTx, retry } = fixture();
  const failure = deferred<{ pre_exec: { success: boolean } }>();
  const sent = deferred<void>();
  preExecTx.mockImplementationOnce(() => {
    sent.resolve();
    return failure.promise;
  });
  context.setTimeout = jest.fn(() => 1);
  context.schedulePreExecRetry(retry, 1);
  expect(context.setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000);
  const attempt = context.setTimeout.mock.calls[0][0]();
  await sent.promise;
  expect(context.setTimeout).toHaveBeenCalledTimes(1);
  expect(preExecTx).toHaveBeenCalledTimes(1);
  failure.resolve({ pre_exec: { success: false } });
  await attempt;
  expect(context.setTxDetail).not.toHaveBeenCalled();
  expect(retry.prepareActions).not.toHaveBeenCalled();
  expect(context.setTimeout).toHaveBeenCalledTimes(2);
  await context.setTimeout.mock.calls[1][0]();
  expect(preExecTx).toHaveBeenCalledTimes(2);
  expect(context.setTxDetail).toHaveBeenCalledTimes(1);
  expect(context.setTimeout).toHaveBeenCalledTimes(2);
});

test("a retry replays only the pending txs of the signing tx's feature", async () => {
  const { context, preExecTx, run } = fixture();
  context.wallet.getTransactionHistory.mockResolvedValue({
    pendings: [pendingGroup(3), pendingGroup(2, 'sendToken')],
  });
  expect(await run()).toBe(true);
  expect(preExecTx.mock.calls[0][0].pending_tx_list).toEqual([
    expect.objectContaining({ nonce: '0x3' }),
  ]);
});

test('a retry of a tx without a feature replays no pending tx', async () => {
  const { context, preExecTx, run } = fixture();
  context.pendingTxScope = null;
  context.wallet.getTransactionHistory.mockResolvedValue({
    pendings: [pendingGroup(3)],
  });
  expect(await run()).toBe(true);
  expect(preExecTx.mock.calls[0][0].pending_tx_list).toEqual([]);
  expect(context.wallet.getTransactionHistory).not.toHaveBeenCalled();
});

it('replaces a stale internal gas preset when the transfer now creates an account', async () => {
  const { context, run } = fixture();
  context.origin = context.INTERNAL_REQUEST_ORIGIN;
  context.wallet.getRecommendGas.mockResolvedValue({
    gas: 204600,
    gasUsed: 204600,
    needRatio: true,
  });
  context.calcGasLimit.mockResolvedValue({
    gasLimit: '0x' + (204600).toString(16),
    recommendGasLimitRatio: 1,
  });
  await run();
  expect(context.setGasLimit).toHaveBeenCalledWith(
    '0x' + (204600).toString(16)
  );
});
