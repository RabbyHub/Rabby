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
    return { requestETHRpc: mockRpc, supports1559: true };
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
