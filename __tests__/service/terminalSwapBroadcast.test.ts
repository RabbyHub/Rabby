/** @jest-environment node */
import {
  attachTerminalSigningHistoryPersistence,
  loadTerminalSigningHistory,
  TERMINAL_SIGNING_HISTORY_STORAGE_KEY,
} from '@/background/service/terminalSigning/historyStore';
import { TransactionFactory } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import { DEX_ENUM, WrapTokenAddressMap } from '@rabby-wallet/rabby-swap';
import { mockKeyrings, mockRpc, service } from './terminalSigningE2EHarness';
import {
  submitSwap,
  terminalSwapContext,
} from '@/background/service/terminalSigning/submitSwap';
import { resolveTerminalTxNetwork } from '@/background/service/terminalSigning/popupHandoffBridge';
import { internalSigningBridge } from '@/background/service/terminalSigning/internalSigningBridge';
import {
  RECENT_PENDING_TX_MS,
  getNextLocalNonce,
  isTxGroupInScope,
} from '@/utils/preExecScope';
import { L2_DEPOSIT_ADDRESS_MAP } from '@/constant/gas-account';
import {
  ARB_USDC_TOKEN_ID,
  PERPS_SEND_ARB_USDC_ADDRESS,
} from '@/constant/perps';

jest.mock('@/utils/account', () => ({ isSameAccount: (a, b) => a === b }));

// Exercise the real bridge and executor with fixed signature components and mocked transports.
function setup(mev = true) {
  const services = jest.requireMock('background/service');
  jest.spyOn(jest.requireMock('@/utils/chain'), 'findChain').mockReturnValue({
    id: 1,
    enum: 'ETH',
    serverId: 'eth',
    nativeTokenAddress: 'eth',
    eip: { 1559: true },
  });
  const tx = {
    chainId: 1,
    nonce: '0x1',
    to: WrapTokenAddressMap.ETH as `0x${string}`,
    data: '0xd0e30db0',
    value: '0x1',
    gas: '0x10000',
    maxFeePerGas: '0x66',
    maxPriorityFeePerGas: '0x2',
  } as const;
  const signed = TransactionFactory.fromTxData({
    ...tx,
    gasLimit: tx.gas,
    type: 2,
  }).addSignature(1n, 1n, 2n);
  const address = signed.getSenderAddress().toString();
  const hash = bytesToHex(signed.hash());
  mockKeyrings.signTransaction.mockResolvedValue(signed);
  const accountType = 'Simple Key Pair' as const;
  services.preferenceService.getCurrentAccount.mockReturnValue({
    address,
    type: accountType,
  });
  const prefer = jest.fn(() => mev);
  services.transactionHistoryService.addTx = jest.fn();
  services.transactionHistoryService.getNextNonce = (_, params) =>
    getNextLocalNonce([], params);
  services.swapService = {
    getSwapPreferMEVGuarded: prefer,
    postSwap: jest.fn(),
  };
  const submit = jest.fn().mockResolvedValue({ tx_id: hash });
  services.openapiService = {
    submitTxV2: submit,
    getToken: async (_, chain, id) => ({
      chain,
      id,
      decimals: 18,
      raw_amount_hex_str: '0x1000',
    }),
  };
  const read = jest.fn().mockResolvedValue('0x1');
  services.RPCService.requestDefaultRPC = read;
  services.RPCService.hasCustomRPC = () => false;
  services.RPCService.getDefaultRPC = () =>
    mev ? undefined : { rpcUrl: ['https://rpc.example.org'] };
  mockRpc.mockImplementation(async (_, method) =>
    method === 'eth_getTransactionCount' ? '0x1' : hash
  );
  const input = {
    address,
    accountType,
    chainId: 1,
    revision: service.walletRevision,
    mev,
    expires: Date.now() + 15000,
    dexId: DEX_ENUM.WRAPTOKEN,
    pay: 'eth',
    receive: tx.to,
    amount: '1',
    output: '1',
    slippage: '0',
    feeRate: '0' as const,
    txs: [{ ...tx, from: address }],
  };
  return {
    run: () => submitSwap(input, jest.fn()),
    submit,
    read,
    prefer,
    signed,
    hash,
    services,
  };
}

// Mirror addTx's projection of the wallet site and group context. Use the actual
// bridge output and the same selectors as the next pre-execution.
function checkPending(
  entry: Parameters<
    typeof import('@/background/service/transactionHistory').default.addTx
  >[0],
  scope: 'swap' | 'perps' | 'gasAccount'
) {
  const { tx, origin, $ctx } = entry;
  expect(origin).toBe('chrome-extension://rabby');
  const group = {
    chainId: tx.rawTx.chainId,
    nonce: Number(tx.rawTx.nonce),
    isPending: true,
    $ctx,
    txs: [{ ...tx, site: { origin } as typeof tx.site }],
  };
  const others = (['swap', 'perps', 'gasAccount'] as const).filter(
    (item) => item !== scope
  );
  const nextNonce = (item: typeof scope, now = Date.now()) =>
    getNextLocalNonce([group], {
      chainId: group.chainId,
      chainNonce: group.nonce,
      scope: item,
      now,
    });
  const later = Date.now() + RECENT_PENDING_TX_MS + 1;
  expect(isTxGroupInScope(group, scope)).toBe(true);
  expect(nextNonce(scope, later)).toBe(group.nonce + 1);
  for (const other of others) {
    // The account shares one nonce, so other modules wait while it is recent.
    expect(nextNonce(other)).toBe(group.nonce + 1);
    expect(nextNonce(other, later)).toBe(group.nonce);
    expect(isTxGroupInScope(group, other)).toBe(false);
  }
}

it('includes a pending Perps deposit only in the next Perps batch', async () => {
  const { services } = setup(false);
  jest.requireMock('@/utils/chain').findChain.mockReturnValue({
    id: 42161,
    enum: 'ARB',
    serverId: 'arb',
    eip: { 1559: true },
  });
  const tx = {
    chainId: 42161,
    nonce: '0x1',
    to: ARB_USDC_TOKEN_ID as `0x${string}`,
    data: ('0xa9059cbb' +
      PERPS_SEND_ARB_USDC_ADDRESS.slice(2).padStart(64, '0') +
      '500000'.padStart(64, '0')) as `0x${string}`,
    value: '0x0',
    gas: '0x20000',
    maxFeePerGas: '0x10',
    maxPriorityFeePerGas: '0x2',
  } as const;
  const signed = TransactionFactory.fromTxData({
    ...tx,
    gasLimit: tx.gas,
    type: 2,
  }).addSignature(1n, 1n, 2n);
  const address = signed.getSenderAddress().toString();
  const account = {
    address,
    type: 'Simple Key Pair',
    brandName: 'Private Key',
  };
  services.preferenceService.getCurrentAccount.mockReturnValue(account);
  mockKeyrings.signTransaction.mockResolvedValue(signed);
  mockRpc.mockResolvedValue(bytesToHex(signed.hash()));
  await internalSigningBridge.requestInternalSendTransaction({
    account,
    chainId: tx.chainId,
    moduleOrigin: 'rabby://terminal/perps',
    tx: { ...tx, from: address },
  });
  checkPending(
    services.transactionHistoryService.addTx.mock.calls[0][0],
    'perps'
  );
});

it('scopes Gas Account pending history away from Swap and Perps batches', async () => {
  const { services } = setup(false);
  jest.requireMock('@/utils/chain').findChain.mockReturnValue({
    id: 10,
    enum: 'OP',
    serverId: 'op',
    eip: { 1559: true },
  });
  const tx = {
    chainId: 10,
    nonce: '0x2',
    to: L2_DEPOSIT_ADDRESS_MAP.OP as `0x${string}`,
    data: '0x',
    value: '0xde0b6b3a7640000',
    gas: '0x5208',
    maxFeePerGas: '0x10',
    maxPriorityFeePerGas: '0x2',
  } as const;
  const signed = TransactionFactory.fromTxData({
    ...tx,
    gasLimit: tx.gas,
    type: 2,
  }).addSignature(1n, 1n, 2n);
  const address = signed.getSenderAddress().toString();
  const account = {
    address,
    type: 'Simple Key Pair',
    brandName: 'Private Key',
  };
  services.preferenceService.getCurrentAccount.mockReturnValue(account);
  mockKeyrings.signTransaction.mockResolvedValue(signed);
  mockRpc.mockResolvedValue(bytesToHex(signed.hash()));
  await internalSigningBridge.requestInternalSendTransaction({
    account,
    chainId: tx.chainId,
    moduleOrigin: 'rabby://terminal/gas-account',
    tx: { ...tx, from: address },
  });
  checkPending(
    services.transactionHistoryService.addTx.mock.calls[0][0],
    'gasAccount'
  );
});

it('submits verified signed bytes once through Rabby MEV without a direct RPC', async () => {
  const { run, submit, read, hash, signed, services } = setup();
  expect(await run()).toMatchObject({ hash, uncertain: false });
  checkPending(
    services.transactionHistoryService.addTx.mock.calls[0][0],
    'swap'
  );
  expect(services.transactionHistoryService.addTx).toHaveBeenCalledWith(
    expect.objectContaining({
      tx: expect.objectContaining({ hash, pushType: 'mev' }),
    })
  );
  expect(read).toHaveBeenCalledWith(
    expect.objectContaining({ method: 'eth_getTransactionCount' })
  );
  expect(submit).toHaveBeenCalledTimes(1);
  const [params] = submit.mock.calls[0];
  expect(params).toMatchObject({
    mev_share_model: 'rabby',
    backend_push_require: { gas_type: null },
    context: { origin: 'rabby://terminal/trade' },
  });
  const { tx } = params.context;
  expect(
    TransactionFactory.fromTxData({
      ...tx,
      gasLimit: tx.gas,
      type: 2,
    }).serialize()
  ).toEqual(signed.serialize());
  expect(mockRpc).not.toHaveBeenCalled();
  expect(() =>
    resolveTerminalTxNetwork(1, true).requestETHRpc(
      'eth_sendRawTransaction',
      []
    )
  ).toThrow();
});

it.each(['timeout', 'wrong hash', 'backend error'])(
  'never retries or broadcasts publicly on %s',
  async (failure) => {
    const { run, submit, hash, services } = setup();
    services.RPCService.getDefaultRPC = () => ({
      rpcUrl: ['https://rpc.example.org'],
      txPushToRPC: true,
    });
    if (failure === 'timeout') submit.mockRejectedValue(new Error('timeout'));
    else
      submit.mockResolvedValue(
        failure === 'wrong hash'
          ? { tx_id: '0x' + 'f'.repeat(64) }
          : { tx_id: hash, err: 'failed' }
      );
    expect(await run()).toEqual({
      hash: undefined,
      hashes: [],
      uncertain: true,
    });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(mockRpc).not.toHaveBeenCalled();
  }
);

it('keeps native RPC submission when protection is disabled', async () => {
  const { run, submit, hash, signed } = setup(false);
  expect(await run()).toMatchObject({ hash, uncertain: false });
  expect(submit).not.toHaveBeenCalled();
  expect(mockRpc).toHaveBeenCalledWith(
    'https://rpc.example.org',
    'eth_sendRawTransaction',
    [bytesToHex(signed.serialize())]
  );
});

it.each([true, false])(
  'does not switch routes if MEV changes during signing (initially %s)',
  async (mev) => {
    const { run, submit, prefer, signed } = setup(mev);
    mockKeyrings.signTransaction.mockImplementationOnce(async () => {
      prefer.mockReturnValue(!mev);
      return signed;
    });
    expect(await run()).toMatchObject({ hashes: [], uncertain: true });
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalledWith(
      expect.anything(),
      'eth_sendRawTransaction',
      expect.anything()
    );
  }
);

it('never overrides a custom RPC with a protected broadcast', async () => {
  const { run, services, submit } = setup();
  services.RPCService.hasCustomRPC = () => true;
  expect(terminalSwapContext(1)).toMatchObject({ available: false, mev: true });
  await expect(run()).rejects.toThrow();
  expect(mockKeyrings.signTransaction).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(mockRpc).not.toHaveBeenCalled();
});

it('associates a verified hash with the settled step and restores only read-only metadata', async () => {
  const { run, hash } = setup();
  let data: Record<string, unknown> = {};
  const storage = {
    get: async () => data,
    set: async (items: Record<string, unknown>) => {
      data = items;
    },
  };
  const store = await attachTerminalSigningHistoryPersistence({
    service,
    storage,
  });
  try {
    await run();
    await store.flush();
    const [record] = await loadTerminalSigningHistory(storage);
    expect(record.view.batchStep).toEqual({
      batchId: expect.any(String),
      index: 0,
      total: 1,
      hash,
    });
    const { batchStep, ...view } = record.view;
    const { batchId, ...step } = batchStep!;
    data[TERMINAL_SIGNING_HISTORY_STORAGE_KEY] = [
      { view: { ...view, planStep: { planId: batchId, ...step } } },
    ];
    const [legacy] = await loadTerminalSigningHistory(storage);
    expect(legacy.view.batchStep).toEqual(batchStep);
    expect(legacy.view.activeApproval).toBeUndefined();
  } finally {
    store.dispose();
  }
});
