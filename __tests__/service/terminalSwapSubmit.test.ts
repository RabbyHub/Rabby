/** @jest-environment node */
import { schedulerFor } from '@/background/service/terminalSigning/scheduler';
import { terminalSigningService } from '@/background/service/terminalSigning/service';
import { Interface } from '@ethersproject/abi';
import { DEX_ENUM, getRouter, getSpender } from '@rabby-wallet/rabby-swap';
import { DEFAULT_TERMINAL_ALLOWLIST } from '@/background/service/terminalSigning/allowlist';
import {
  approvalData,
  TerminalSwap,
} from '@/background/service/terminalSigning/swap';
import {
  submitSwap,
  terminalSwapContext,
} from '@/background/service/terminalSigning/submitSwap';

// No wallet, executor or network is loaded. Exercise the real SDK and binary policy.
jest.mock('@/constant', () => ({
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://test',
}));
const mockSimulate = jest.fn();
const mockPending = jest.fn();
const mockGetList = jest.fn();
jest.mock('@/utils/transaction', () => ({
  buildPendingTxList: (...args: unknown[]) => mockPending(...args),
}));
const mockBridge = jest.fn();
const mockHistory = jest.fn();
const mockReport = jest.fn();
const mockRpc = jest.fn();
const mockAllowance = jest.fn();
const mockMev = jest.fn();
const mockCustomRpc = jest.fn();
let mockRevision = 'session';
const mockAddress = '0x1111111111111111111111111111111111111111';
const mockAccount = { address: mockAddress, type: 'HD Key Tree' } as const;
jest.mock('@/utils/chain', () => ({
  findChain: ({ id }: { id: number }) => ({
    id,
    enum: id === 56 ? 'BSC' : id === 8453 ? 'BASE' : 'ETH',
    serverId: 'eth',
    nativeTokenAddress: 'eth',
  }),
}));
jest.mock('@/utils/account', () => ({
  isSameAccount: (a: unknown, b: unknown) => a === b,
}));
jest.mock('@/background/service/index', () => ({
  keyringService: { isUnlocked: () => true },
  preferenceService: { getCurrentAccount: () => mockAccount },
  openapiService: {
    preExecTx: (input: unknown) => mockSimulate(input),
    getToken: async (_: string, chain: string, id: string) => ({
      id,
      chain,
      decimals: 6,
      raw_amount_hex_str: '0x1000',
    }),
  },
  swapService: {
    getSwapPreferMEVGuarded: () => mockMev(),
    postSwap: (...args: unknown[]) => mockReport(...args),
  },
  transactionHistoryService: {
    getList: () => mockGetList(),
    getNextNonce: (_: string, params: unknown) => {
      const { pendings, completeds } = mockGetList();
      return jest
        .requireActual('@/utils/preExecScope')
        .getNextLocalNonce([...pendings, ...completeds], params);
    },
    addSwapTxHistory: (entry: unknown) => mockHistory(entry),
  },
}));
jest.mock('@/background/service/blockedAddress', () => ({
  hasBlockedAddress: async () => false,
}));
jest.mock('@/background/service/terminalSigning/internalSigningBridge', () => ({
  internalSigningBridge: {
    requestInternalSendTransaction: (input: unknown) => mockBridge(input),
  },
}));
jest.mock('@/background/service/terminalSigning/popupHandoffBridge', () => ({
  resolveTerminalTxNetwork: (_chainId: number, mev: boolean) => {
    if (mev && mockCustomRpc()) throw new Error('Custom RPC');
    return {
      isBlocked: async () => false,
      requestETHRpc: mockRpc,
      supports1559: true,
    };
  },
}));
jest.mock('@/background/service/terminalSigning/service', () => ({
  terminalSigningService: {
    get walletRevision() {
      return mockRevision;
    },
    captureWalletSession: () => () => {},
    getAllowlist: () => DEFAULT_TERMINAL_ALLOWLIST,
  },
}));
const pay = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const receive = '0x2222222222222222222222222222222222222222';
const dexId = DEX_ENUM.ONEINCH;
const spender = getSpender(dexId, 'ETH')!;
const router = getRouter(dexId, 'ETH', pay, 'eth')!;
const abi = new Interface([
  'function swap(address,(address,address,address,address,uint256,uint256,uint256),bytes)',
]);
const data = abi.encodeFunctionData('swap', [
  router,
  [pay, receive, router, mockAddress, 100, 99, 0],
  '0x',
]);
const hash = (i: number) => '0x' + String(i).repeat(64);
function request(): TerminalSwap {
  const tx = {
    chainId: 1,
    from: mockAddress,
    to: pay,
    gas: '0x10000',
    gasPrice: '0x10',
    value: '0x0',
  };
  return {
    chainId: 1,
    accountType: mockAccount.type,
    address: mockAddress,
    revision: 'session',
    mev: false,
    expires: Date.now() + 15000,
    pay,
    receive,
    dexId,
    amount: '100',
    output: '100',
    slippage: '1',
    feeRate: '0.25',
    txs: [
      { ...tx, nonce: '0x1', data: approvalData(spender, 0n) },
      { ...tx, nonce: '0x2', data: approvalData(spender, 100n) },
      { ...tx, nonce: '0x3', to: router, data },
    ],
  };
}
beforeEach(() => {
  jest.resetAllMocks();
  mockRevision = 'session';
  mockGetList.mockReturnValue({ pendings: [], completeds: [] });
  mockPending.mockReturnValue([]);
  mockSimulate.mockResolvedValue({
    pre_exec: { success: true },
    gas: { success: true, gas_used: 48000, gas_limit: 60000 },
  });
  mockAllowance.mockResolvedValue('1');
  mockMev.mockReturnValue(false);
  mockRpc.mockResolvedValue('0x1');
  mockBridge.mockImplementation(async () => hash(mockBridge.mock.calls.length));
});
it('serializes reset, finite approval and swap; records only the swap hash even if reporting fails', async () => {
  mockReport.mockImplementation(() => {
    throw new Error('offline');
  });
  const input = request();
  const pending = submitSwap(input, mockAllowance);
  await expect(submitSwap(input, mockAllowance)).resolves.toMatchObject({
    busy: true,
    uncertain: false,
    hashes: [],
  });
  expect(await pending).toEqual({
    hash: hash(3),
    hashes: [hash(1), hash(2), hash(3)],
    uncertain: false,
  });
  expect(mockBridge.mock.calls.map(([{ tx }]) => tx.data)).toEqual(
    input.txs.map((tx) => tx.data)
  );
  expect(mockHistory).toHaveBeenCalledTimes(1);
  expect(mockHistory).toHaveBeenCalledWith(
    expect.objectContaining({ hash: hash(3), status: 'pending' })
  );
  expect(mockReport).toHaveBeenCalledTimes(1);
  expect(mockReport.mock.calls[0][1]).toBe(hash(3));
});
it('does not start an approval for invalid output, stale allowance, or stale nonce', async () => {
  const input = request();
  await submitSwap({ ...input, output: '200' }, mockAllowance);
  mockAllowance.mockResolvedValueOnce('100');
  await submitSwap(input, mockAllowance);
  mockRpc.mockResolvedValueOnce('0x2');
  await submitSwap(input, mockAllowance);
  expect(mockBridge).not.toHaveBeenCalled();
});
it('stops after a session change and keeps the previous hash without creating a swap', async () => {
  mockBridge.mockImplementationOnce(async () => {
    mockRevision = 'changed';
    return hash(1);
  });
  expect(await submitSwap(request(), mockAllowance)).toMatchObject({
    hashes: [hash(1)],
    uncertain: false,
  });
  expect(mockBridge).toHaveBeenCalledTimes(1);
  expect(mockHistory).not.toHaveBeenCalled();
  expect(mockReport).not.toHaveBeenCalled();
});
it('never retries an ambiguous result or reports a partial batch', async () => {
  mockBridge
    .mockResolvedValueOnce(hash(1))
    .mockRejectedValueOnce(new Error('unknown'));
  expect(await submitSwap(request(), mockAllowance)).toMatchObject({
    hashes: [hash(1)],
    uncertain: true,
  });
  expect(mockBridge).toHaveBeenCalledTimes(2);
  expect(mockHistory).not.toHaveBeenCalled();
  expect(mockReport).not.toHaveBeenCalled();
});
it('rejects expired quotes, changed MEV preferences and custom RPC conflicts before approval', async () => {
  await expect(
    submitSwap({ ...request(), expires: Date.now() - 1 }, mockAllowance)
  ).rejects.toThrow();
  mockMev.mockReturnValue(true);
  expect(terminalSwapContext(1)).toMatchObject({ available: true, mev: true });
  expect(terminalSwapContext(56)).toMatchObject({ available: true, mev: true });
  expect(terminalSwapContext(8453)).toMatchObject({
    available: true,
    mev: false,
  });
  await expect(submitSwap(request(), mockAllowance)).rejects.toThrow();
  mockCustomRpc.mockReturnValue(true);
  expect(terminalSwapContext(1).available).toBe(false);
  await expect(
    submitSwap({ ...request(), mev: true }, mockAllowance)
  ).rejects.toThrow();
  mockMev.mockReturnValue(false);
  await expect(
    submitSwap({ ...request(), mev: true }, mockAllowance)
  ).rejects.toThrow();
  expect(mockBridge).not.toHaveBeenCalled();
  expect(mockRpc).not.toHaveBeenCalled();
});

it('binds reset, approval and swap to the same protected route and checks it before broadcast', async () => {
  mockMev.mockReturnValue(true);
  const result = await submitSwap({ ...request(), mev: true }, mockAllowance);
  expect(result.hash).toBe(hash(3));
  const network = mockBridge.mock.calls[0][0].swapNetwork;
  expect(network.nativeSubmit).toEqual(expect.any(Function));
  for (const [input] of mockBridge.mock.calls)
    expect(input.swapNetwork).toBe(network);
  mockMev.mockReturnValue(false);
  expect(network.beforeBroadcast).toThrow();
});

it('stops the batch if MEV is enabled after a direct approval', async () => {
  mockBridge.mockImplementationOnce(async ({ swapNetwork }) => {
    expect(swapNetwork.nativeSubmit).toBeUndefined();
    mockMev.mockReturnValue(true);
    return hash(1);
  });
  expect(await submitSwap(request(), mockAllowance)).toMatchObject({
    hashes: [hash(1)],
    uncertain: false,
  });
  expect(mockBridge).toHaveBeenCalledTimes(1);
});

it('returns busy before the first approval and never schedules a delayed retry', async () => {
  const release = schedulerFor(terminalSigningService).enter();
  try {
    expect(await submitSwap(request(), mockAllowance)).toMatchObject({
      busy: true,
      hashes: [],
      uncertain: false,
    });
  } finally {
    release();
  }
  expect(mockBridge).not.toHaveBeenCalled();
});

it('simulates the entire reviewed reset/approve/swap before the first signature', async () => {
  const input = request();
  const prior = { ...input.txs[0], nonce: '0x0' };
  mockPending.mockReturnValue([prior]);
  expect((await submitSwap(input, mockAllowance)).hash).toBe(hash(3));
  expect(mockPending).toHaveBeenCalledWith([], '0x1', 'swap');
  expect(mockSimulate).toHaveBeenCalledTimes(3);
  for (const [index, tx] of input.txs.entries()) {
    expect(mockSimulate.mock.calls[index][0]).toEqual({
      address: mockAddress,
      origin: 'chrome-extension://test',
      updateNonce: false,
      tx,
      pending_tx_list: [prior, ...input.txs.slice(0, index)],
    });
    expect(mockBridge.mock.calls[index][0].tx).toEqual(tx);
  }
  expect(mockSimulate.mock.invocationCallOrder[2]).toBeLessThan(
    mockBridge.mock.invocationCallOrder[0]
  );
});
it('blocks the entire MEV batch when the final swap reverts and releases the scheduler', async () => {
  mockMev.mockReturnValue(true);
  const input = { ...request(), mev: true };
  mockAllowance.mockResolvedValue('0');
  input.txs = input.txs
    .slice(1)
    .map((tx, i) => ({ ...tx, nonce: i ? '0x2' : '0x1' }));
  mockSimulate
    .mockResolvedValueOnce({
      pre_exec: { success: true },
      gas: { success: true, gas_used: 40000 },
    })
    .mockResolvedValueOnce({ pre_exec: { success: false } });
  expect(await submitSwap(input, mockAllowance)).toMatchObject({
    hashes: [],
    uncertain: false,
  });
  expect(mockSimulate).toHaveBeenCalledTimes(2);
  expect(mockBridge).not.toHaveBeenCalled();
  expect(mockReport).not.toHaveBeenCalled();
  expect(schedulerFor(terminalSigningService).busy).toBe(false);
});
it('stops before signing on nonce drift, insufficient reviewed gas, or a session change during simulation', async () => {
  mockRpc.mockResolvedValueOnce('0x1').mockResolvedValueOnce('0x2');
  await submitSwap(request(), mockAllowance);
  expect(mockSimulate).toHaveBeenCalledTimes(3);
  mockSimulate.mockResolvedValueOnce({
    pre_exec: { success: true },
    gas: { success: true, gas_used: 70000 },
  });
  await submitSwap(request(), mockAllowance);
  expect(mockSimulate).toHaveBeenCalledTimes(4);
  mockSimulate.mockImplementationOnce(async () => {
    mockRevision = 'expired';
    return {
      pre_exec: { success: true },
      gas: { success: true, gas_used: 45000 },
    };
  });
  await submitSwap(request(), mockAllowance);
  expect(mockSimulate).toHaveBeenCalledTimes(5);
  expect(mockBridge).not.toHaveBeenCalled();
});
it('keeps a swap with enough allowance on the single transaction path', async () => {
  mockAllowance.mockResolvedValue('100');
  const input = request();
  input.txs = [{ ...input.txs[2], nonce: '0x1' }];
  expect((await submitSwap(input, mockAllowance)).hash).toBe(hash(1));
  expect(mockSimulate).not.toHaveBeenCalled();
});

it('queues a second Swap batch behind pending Swap history when RPC lags and ignores another module past a nonce gap', async () => {
  const first = request();
  const pendingSwapGroup = (tx: TerminalSwap['txs'][number]) => ({
    chainId: 1,
    nonce: Number(tx.nonce),
    isPending: true,
    $ctx: { ga: { preExecScope: 'swap' } },
    txs: [{ rawTx: tx, site: { origin: 'chrome-extension://test' } }],
  });
  const pendingPerpsGroup = {
    chainId: 1,
    nonce: 9,
    isPending: true,
    $ctx: { ga: { preExecScope: 'perps' } },
    txs: [
      {
        createdAt: Date.now(),
        rawTx: { ...first.txs[0], nonce: '0x9' },
        site: { origin: 'chrome-extension://test' },
      },
    ],
  };
  const batch1Groups = [
    pendingSwapGroup(first.txs[0]),
    pendingSwapGroup(first.txs[1]),
  ];
  mockGetList.mockReturnValue({
    pendings: [...batch1Groups, pendingPerpsGroup],
    completeds: [],
  });
  mockPending.mockImplementation((groups, nonce, scope) =>
    groups
      .filter(
        (g: { nonce: number; $ctx?: { ga?: { preExecScope?: string } } }) =>
          g.nonce < Number(nonce) && g.$ctx?.ga?.preExecScope === scope
      )
      .map((g: { txs: { rawTx: unknown }[] }) => g.txs[0].rawTx)
  );
  // RPC pending nonce still lags at 0x1 while Swap batch 1 occupies 0x1 and 0x2.
  mockRpc.mockResolvedValue('0x1');
  mockAllowance.mockResolvedValue('0');

  // A stale second batch quoted at 0x1/0x2 must still fail closed.
  const stale = request();
  stale.txs = [
    { ...stale.txs[1], nonce: '0x1' },
    { ...stale.txs[2], nonce: '0x2' },
  ];
  expect(await submitSwap(stale, mockAllowance)).toMatchObject({
    hashes: [],
    uncertain: false,
  });
  expect(mockBridge).not.toHaveBeenCalled();

  // A second batch quoted behind batch 1 at 0x3/0x4 replays only Swap batch 1.
  const second = request();
  second.txs = [
    { ...second.txs[1], nonce: '0x3' },
    { ...second.txs[2], nonce: '0x4' },
  ];
  expect((await submitSwap(second, mockAllowance)).hash).toBe(hash(2));
  expect(mockPending).toHaveBeenCalledWith(
    [...batch1Groups, pendingPerpsGroup],
    '0x3',
    'swap'
  );
  expect(mockSimulate).toHaveBeenCalledTimes(2);
  expect(mockSimulate.mock.calls[0][0].pending_tx_list).toEqual([
    first.txs[0],
    first.txs[1],
  ]);
  expect(mockSimulate.mock.calls[1][0].pending_tx_list).toEqual([
    first.txs[0],
    first.txs[1],
    second.txs[0],
  ]);

  // Single-tx Swap queued at 0x3 behind pending Swap batch 1 also succeeds when RPC lags.
  mockAllowance.mockResolvedValue('100');
  const single = request();
  single.txs = [{ ...single.txs[2], nonce: '0x3' }];
  expect((await submitSwap(single, mockAllowance)).hash).toBe(hash(3));
});

it('accepts only the quote nonce that follows a recent dApp tx the RPC does not report yet', async () => {
  mockAllowance.mockResolvedValue('100');
  const swapAt = (nonce: string) => {
    const input = request();
    input.txs = [{ ...input.txs[2], nonce }];
    return submitSwap(input, mockAllowance);
  };
  const dappTx = (createdAt: number) => ({
    pendings: [
      {
        chainId: 1,
        nonce: 1,
        isPending: true,
        txs: [
          {
            rawTx: { ...request().txs[0], nonce: '0x1' },
            createdAt,
            site: { origin: 'https://dapp.example.org' },
          },
        ],
      },
    ],
    completeds: [],
  });

  mockGetList.mockReturnValue(dappTx(Date.now()));
  // Reusing its nonce would replace the dApp tx.
  expect(await swapAt('0x1')).toMatchObject({ hashes: [], uncertain: false });
  expect(mockBridge).not.toHaveBeenCalled();
  expect((await swapAt('0x2')).hash).toBe(hash(1));

  // One pending for longer may have been dropped and no longer holds it up.
  mockGetList.mockReturnValue(dappTx(Date.now() - 10 * 60 * 1000));
  expect((await swapAt('0x1')).hash).toBe(hash(2));
});
