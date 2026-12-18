import { readFileSync } from 'fs';
import { resolve } from 'path';
import { runInNewContext } from 'vm';
import * as ts from 'typescript';
import { restoreGroupOwner } from '@/utils/tx';

// Extract the real members so the test does not boot every background service.
const extract = (file: string, names: string[]) => {
  const source = ts.createSourceFile(
    file,
    readFileSync(resolve(file), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const blocks: Record<string, string> = {};
  const visit = (node: ts.Node) => {
    if (
      (ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) &&
      names.includes(node.name.getText(source))
    ) {
      blocks[node.name.getText(source)] = node.getText(source);
    }
    if (ts.isVariableStatement(node)) {
      node.declarationList.declarations.forEach((declaration) => {
        if (names.includes(declaration.name.getText(source))) {
          blocks[declaration.name.getText(source)] = node.getText(source);
        }
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  names.forEach((name) => {
    if (!blocks[name]) throw new Error(`Missing ${name}`);
  });
  return blocks;
};

const transpile = (code: string) =>
  ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;

const historyMethods = extract('src/background/service/transactionHistory.ts', [
  'applyTxReceipt',
  'completeTxByReceipt',
  'completeTx',
  'reloadTx',
]);

const address = '0xuser';
const chainId = 8453;
const EVENTS = { broadcastToUI: 'broadcastToUI', RELOAD_TX: 'RELOAD_TX' };

const tx = (nonce: number, hash: string) => ({
  hash,
  reqId: `req-${hash}`,
  rawTx: { nonce, chainId, from: address },
});

const createHistory = () => {
  const store = {
    transactions: {
      [address]: {
        [`${chainId}-7`]: {
          chainId,
          nonce: 7,
          isPending: true,
          txs: [tx(7, '0xspeedup7'), tx(7, '0xHash7')],
        },
        [`${chainId}-8`]: {
          chainId,
          nonce: 8,
          isPending: true,
          txs: [tx(8, '0xhash8')],
        },
        ['1-7']: {
          chainId: 1,
          nonce: 7,
          isPending: true,
          txs: [{ ...tx(7, '0xmainnet7'), rawTx: { nonce: 7, chainId: 1 } }],
        },
      },
    } as Record<string, Record<string, any>>,
  };
  const emit = jest.fn();
  const getRpcTxReceipt = jest.fn();
  const completeRecentTxHistory = jest.fn();
  const updateSingleTx = jest.fn((item) => {
    const group =
      store.transactions[address][`${item.rawTx.chainId}-${item.rawTx.nonce}`];
    const index = group.txs.findIndex((t) => t.hash === item.hash);
    group.txs[index] = item;
  });
  const service = runInNewContext(
    transpile(`new (class {
      store = store;
      getRpcTxReceipt = getRpcTxReceipt;
      updateSingleTx = updateSingleTx;
      completeRecentTxHistory = completeRecentTxHistory;
      _setStoreTransaction(input) { this.store.transactions = input; }
      clearBefore() {}
      ${Object.values(historyMethods).join('\n')}
    })()`),
    {
      store,
      getRpcTxReceipt,
      updateSingleTx,
      completeRecentTxHistory,
      eventBus: { emit },
      EVENTS,
      findChain: ({ id }) => ({ id, serverId: 'base', isTestnet: false }),
      customTestnetService: {},
      setTimeout: jest.fn(),
      restoreGroupOwner,
    }
  );
  return {
    service,
    store,
    emit,
    getRpcTxReceipt,
    completeRecentTxHistory,
  };
};

describe('transactionHistory.completeTxByReceipt', () => {
  it('completes the pending group that owns the hash', () => {
    const { service, store, emit, completeRecentTxHistory } = createHistory();

    const gasUsed = service.completeTxByReceipt({
      address: '0xUSER',
      chainId,
      hash: '0xhash7',
      success: true,
      gasUsed: 21000,
    });

    const group = store.transactions[address][`${chainId}-7`];
    expect(gasUsed).toBe(21000);
    expect(group.isPending).toBe(false);
    expect(group.isFailed).toBe(false);
    expect(group.txs[1]).toMatchObject({
      hash: '0xHash7',
      isCompleted: true,
      failed: false,
      gasUsed: 21000,
    });
    // the next nonce and the same nonce on another chain stay pending
    expect(store.transactions[address][`${chainId}-8`].isPending).toBe(true);
    expect(store.transactions[address]['1-7'].isPending).toBe(true);
    expect(completeRecentTxHistory).toHaveBeenCalledWith(
      group.txs,
      chainId,
      'success',
      expect.objectContaining({ hash: '0xHash7' })
    );
    expect(emit).toHaveBeenCalledWith(EVENTS.broadcastToUI, {
      method: EVENTS.RELOAD_TX,
      params: { addressList: ['0xUSER'] },
    });
  });

  it('marks a reverted receipt as failed', () => {
    const { service, store, completeRecentTxHistory } = createHistory();

    service.completeTxByReceipt({
      address,
      chainId,
      hash: '0xhash8',
      success: false,
      gasUsed: 50000,
    });

    const group = store.transactions[address][`${chainId}-8`];
    expect(group.isPending).toBe(false);
    expect(group.isFailed).toBe(true);
    expect(group.txs[0].failed).toBe(true);
    expect(completeRecentTxHistory).toHaveBeenCalledWith(
      group.txs,
      chainId,
      'failed',
      expect.anything()
    );
  });

  it('ignores hashes it does not own', () => {
    const { service, store, emit } = createHistory();

    expect(
      service.completeTxByReceipt({
        address,
        chainId,
        hash: '0xunknown',
        success: true,
      })
    ).toBeUndefined();
    expect(
      service.completeTxByReceipt({
        address,
        chainId: 10,
        hash: '0xhash8',
        success: true,
      })
    ).toBeUndefined();
    expect(
      service.completeTxByReceipt({
        address: '0xother',
        chainId,
        hash: '0xhash8',
        success: true,
      })
    ).toBeUndefined();
    expect(store.transactions[address][`${chainId}-8`].isPending).toBe(true);
    expect(emit).not.toHaveBeenCalled();
  });

  it('is idempotent and lets the later watcher reloadTx skip RPC', async () => {
    const {
      service,
      emit,
      getRpcTxReceipt,
      completeRecentTxHistory,
    } = createHistory();

    service.completeTxByReceipt({
      address,
      chainId,
      hash: '0xhash8',
      success: true,
      gasUsed: 42000,
    });
    expect(
      service.completeTxByReceipt({
        address,
        chainId,
        hash: '0xhash8',
        success: true,
        gasUsed: 99999,
      })
    ).toBe(42000);

    await expect(
      service.reloadTx({ address, chainId, nonce: 8 })
    ).resolves.toBe(42000);
    expect(getRpcTxReceipt).not.toHaveBeenCalled();
    expect(completeRecentTxHistory).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('keeps reloadTx completing pending groups from RPC', async () => {
    const { service, store, getRpcTxReceipt } = createHistory();
    getRpcTxReceipt.mockResolvedValue({
      hash: '0xhash8',
      code: 0,
      status: 1,
      gas_used: 33000,
    });

    await expect(
      service.reloadTx({ address, chainId, nonce: 8 })
    ).resolves.toBe(33000);
    expect(getRpcTxReceipt).toHaveBeenCalledWith('base', '0xhash8');
    expect(store.transactions[address][`${chainId}-8`]).toMatchObject({
      isPending: false,
      isFailed: false,
    });
  });
});

const watcherMembers = extract('src/background/service/transactionWatcher.ts', [
  'parseReceiptGasUsed',
  'notify',
]);

const createWatcher = ({
  completeTxByReceipt,
  reloadTx,
}: {
  completeTxByReceipt: jest.Mock;
  reloadTx: jest.Mock;
}) => {
  const order: string[] = [];
  const emit = jest.fn((type, params) => {
    if (params?.method === 'TX_COMPLETED') order.push('TX_COMPLETED');
  });
  const watcher = runInNewContext(
    transpile(`${watcherMembers.parseReceiptGasUsed}
    new (class {
      store = {
        pendingTx: {
          '${address}_8_BASE': { hash: '0xhash8', chain: 'BASE', nonce: '8' },
        },
      };
      ${watcherMembers.notify}
    })()`),
    {
      transactionHistoryService: {
        completeTxByReceipt: (...args) => {
          order.push('completeTxByReceipt');
          return completeTxByReceipt(...args);
        },
        reloadTx: (...args) => {
          order.push('reloadTx');
          return reloadTx(...args);
        },
      },
      findChain: () => ({ id: chainId, name: 'Base', scanLink: '' }),
      getTxScanLink: () => '',
      i18n: { t: (key) => key },
      notification: { create: jest.fn() },
      eventBus: { emit },
      EVENTS: { broadcastToUI: 'broadcastToUI', TX_COMPLETED: 'TX_COMPLETED' },
      EVENTS_IN_BG: { ON_TX_COMPLETED: 'ON_TX_COMPLETED' },
      BigInt,
      Number,
    }
  );
  return { watcher, emit, order };
};

describe('transactionWatcher.notify', () => {
  it('completes history with its own receipt before broadcasting TX_COMPLETED', async () => {
    const completeTxByReceipt = jest.fn(() => 21000);
    const reloadTx = jest.fn();
    const { watcher, emit, order } = createWatcher({
      completeTxByReceipt,
      reloadTx,
    });

    await watcher.notify(`${address}_8_BASE`, {
      status: '0x1',
      gasUsed: '0x5208',
    });

    expect(completeTxByReceipt).toHaveBeenCalledWith({
      address,
      chainId,
      hash: '0xhash8',
      success: true,
      gasUsed: 21000,
    });
    expect(reloadTx).not.toHaveBeenCalled();
    expect(order).toEqual(['completeTxByReceipt', 'TX_COMPLETED']);
    expect(emit).toHaveBeenCalledWith('broadcastToUI', {
      method: 'TX_COMPLETED',
      params: { address, hash: '0xhash8', gasUsed: 21000, status: '0x1' },
    });
  });

  it('reads bigint gasUsed from custom testnet receipts and failed status', async () => {
    const completeTxByReceipt = jest.fn(() => 50000);
    const { watcher } = createWatcher({
      completeTxByReceipt,
      reloadTx: jest.fn(),
    });

    await watcher.notify(`${address}_8_BASE`, {
      status: '0x0',
      gasUsed: BigInt(50000),
    });

    expect(completeTxByReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, gasUsed: 50000 })
    );
  });

  it('falls back to reloadTx when no local tx has the hash', async () => {
    const reloadTx = jest.fn(async () => 30000);
    const { watcher, emit, order } = createWatcher({
      completeTxByReceipt: jest.fn(() => undefined),
      reloadTx,
    });

    await watcher.notify(`${address}_8_BASE`, {
      status: '0x1',
      gasUsed: '0x7530',
    });

    expect(reloadTx).toHaveBeenCalledWith({ address, nonce: 8, chainId });
    expect(order).toEqual(['completeTxByReceipt', 'reloadTx', 'TX_COMPLETED']);
    expect(emit).toHaveBeenCalledWith(
      'broadcastToUI',
      expect.objectContaining({
        params: expect.objectContaining({ gasUsed: 30000 }),
      })
    );
  });
});
