import BigNumber from 'bignumber.js';
import { SignatureSteps } from '@/ui/component/MiniSignV2/services/SignatureSteps';
import { buildFingerprint } from '@/ui/component/MiniSignV2/domain/ctx';
import { sendTransaction } from '@/ui/utils/sendTransaction';

jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));
jest.mock('consts', () => ({
  ALIAS_ADDRESS: {},
  CAN_ESTIMATE_L1_FEE_CHAINS: [],
  CHAINS_ENUM: { ETH: 'ETH' },
  DEFAULT_GAS_LIMIT_BUFFER: 0.95,
  DEFAULT_GAS_LIMIT_RATIO: 1.5,
  EVENTS: { COMMON_HARDWARE: { REJECTED: 'REJECTED' } },
  GASPRICE_RANGE: {},
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
  INTERNAL_REQUEST_SESSION: { origin: 'chrome-extension://rabby' },
  KEYRING_CATEGORY_MAP: {},
  KEYRING_TYPE: { HdKeyring: 'HD Key Tree' },
  MINIMUM_GAS_LIMIT: 21000,
  SAFE_GAS_LIMIT_BUFFER: 0.95,
  SAFE_GAS_LIMIT_RATIO: 1,
  SUPPORT_1559_KEYRING_TYPE: ['Simple Key Pair'],
}));
jest.mock('@/ui/utils', () => ({
  intToHex: (value: number) => `0x${value.toString(16)}`,
}));
jest.mock('@/utils/chain', () => {
  const chains = [
    { id: 8453, enum: 'BASE', serverId: 'base', eip: { '1559': true } },
    { id: 56, enum: 'BSC', serverId: 'bsc', eip: { '1559': false } },
  ].map((chain) => ({
    ...chain,
    nativeTokenDecimals: 18,
    nativeTokenSymbol: 'ETH',
  }));
  return {
    findChain: ({ id, serverId }: { id?: number; serverId?: string }) =>
      chains.find((chain) => chain.id === id || chain.serverId === serverId),
    isTestnet: () => false,
  };
});
jest.mock('@/utils/tempo', () => ({
  isTempoChain: () => false,
  isTempoBatchSupportedAccountType: () => false,
  shouldUseTempoTransaction: () => false,
}));
jest.mock('@/utils/transaction', () => ({
  ...jest.requireActual('@/utils/transaction'),
  getGasTokenBalance: jest.fn().mockResolvedValue({
    rawBalance: '1000000000000000000',
    token: { decimals: 18, tokenId: 'base' },
  }),
  explainGas: jest.fn().mockImplementation(async () => ({
    gasCostUsd: new BigNumber(0),
    gasCostAmount: new BigNumber(0),
    maxGasCostAmount: new BigNumber(0),
    maxGasCostRawAmount: new BigNumber(0),
  })),
}));
jest.mock('@/ui/views/Approval/components/SignTx', () => ({
  normalizeTxParams: jest.requireActual('@/utils/transaction')
    .normalizeTxParams,
}));
jest.mock('@rabby-wallet/rabby-action', () => ({
  parseAction: () => ({}),
  fetchActionRequiredData: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/ui/state/exchange', () => ({
  getCexInfo: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/eventBus', () => ({
  __esModule: true,
  default: { emit: jest.fn() },
}));
jest.mock('@/ui/component/AuthenticationModal', () => ({}));
jest.mock('@/ui/utils/ledger', () => ({
  isLedgerConnectionRecoverableError: () => false,
  isLedgerLockError: () => false,
}));

const from = '0xc34cbe021f3b28ca8f949ee8c16cd5d29546f9d2';
const weth = '0x4200000000000000000000000000000000000006';
const accessList = [
  {
    address: from,
    storageKeys: [
      '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
    ],
  },
  { address: '0x000100abaad02f1cfc8bbe32bd5a564817339e72', storageKeys: [] },
];
const account = { address: from, type: 'Simple Key Pair' } as any;
const createTx = (chainId = 8453, withList = true) =>
  ({
    from,
    to: weth,
    chainId,
    value: '0x0',
    data: `0x2e1a7d4d${'1'.padStart(64, '0')}`,
    isSwap: true,
    ...(withList ? { accessList } : {}),
  } as any);
const preExecResult = {
  gas: { success: true, gas_limit: 52044, gas_used: 40034, gas_ratio: 1.3 },
  native_token: { symbol: 'ETH', price: 1 },
  pre_exec: { success: true },
  balance_change: { success: true },
};
const createWallet = () => ({
  requestETHRpc: jest.fn().mockResolvedValue({ gasLimit: '0x1c9c380' }),
  syncDefaultRPC: jest.fn().mockResolvedValue(undefined),
  gasMarketV2: jest
    .fn()
    .mockResolvedValue([{ level: 'normal', price: 100, priority_price: 10 }]),
  hasCustomRPC: jest.fn().mockResolvedValue(false),
  getRecommendNonce: jest.fn().mockResolvedValue('0x7'),
  getRecommendGas: jest.fn().mockResolvedValue({
    gas: 52044,
    gasUsed: 40034,
    needRatio: true,
  }),
  getTransactionHistory: jest.fn().mockResolvedValue({ pendings: [] }),
  getGasAccountSig: jest.fn().mockResolvedValue({ sig: 'sig' }),
  hasBlockedAddress: jest.fn().mockResolvedValue(false),
  retryTxReset: jest.fn().mockResolvedValue(undefined),
  getRetryTxType: jest.fn(),
  getRetryTxRecommendNonce: jest.fn(),
  setRetryTxRecommendNonce: jest.fn(),
  addSigningTx: jest.fn().mockResolvedValue('signing-id'),
  updateSigningTx: jest.fn().mockResolvedValue(undefined),
  ethSendTransaction: jest.fn().mockResolvedValue('0xhash'),
  openapi: {
    gasPriceStats: jest.fn().mockResolvedValue({ median: 1 }),
    historyGasUsed: jest.fn().mockResolvedValue({}),
    preExecTx: jest.fn().mockResolvedValue(preExecResult),
    parseTx: jest.fn().mockResolvedValue({ action: {}, log_id: 'log-id' }),
    gasLessTxsCheck: jest.fn().mockResolvedValue({ is_gasless: false }),
    checkGasAccountTxs: jest.fn().mockResolvedValue({}),
  },
});

const prepareAndSend = async (tx: ReturnType<typeof createTx>) => {
  const wallet = createWallet();
  const ctx = await SignatureSteps.prefetchCore({
    wallet: wallet as any,
    account,
    txs: [tx],
    config: { account } as any,
  });
  const result = await SignatureSteps.sendCore({
    wallet: wallet as any,
    chainServerId: tx.chainId === 56 ? 'bsc' : 'base',
    ctx,
    config: { account } as any,
    onSendedTx: jest.fn(),
  });
  return { wallet, ctx, result };
};

describe('MiniSign access list', () => {
  test('fingerprint differs when only the access list changes', () => {
    const withList = buildFingerprint([createTx()]);

    expect(withList).not.toBe(buildFingerprint([createTx(8453, false)]));
    expect(withList).toBe(
      buildFingerprint([{ ...createTx(), accessList: [...accessList] }])
    );
  });

  test('pre-executes and submits an EIP-1559 tx with the list', async () => {
    const { wallet, ctx, result } = await prepareAndSend(createTx());

    expect(result).toEqual([{ txHash: '0xhash' }]);
    expect(wallet.openapi.preExecTx.mock.calls[0][0].tx).toMatchObject({
      accessList,
      maxFeePerGas: '0x64',
      maxPriorityFeePerGas: '0xa',
    });
    expect(ctx.txsCalc[0].tx).toMatchObject({ accessList });
    expect(wallet.openapi.checkGasAccountTxs).toHaveBeenCalledWith(
      expect.objectContaining({
        tx_list: [expect.objectContaining({ accessList })],
      })
    );
    const submitted = wallet.ethSendTransaction.mock.calls[0][0];
    expect(submitted.session).toEqual({ origin: 'chrome-extension://rabby' });
    expect(submitted.data.params[0]).toMatchObject({ accessList });
    expect(submitted.approvalRes).toMatchObject({
      accessList,
      nonce: '0x7',
      maxFeePerGas: '0x64',
      maxPriorityFeePerGas: '0xa',
    });
  });

  test('pre-executes and submits a legacy gas price tx with the list', async () => {
    const { wallet } = await prepareAndSend(createTx(56));

    expect(wallet.openapi.preExecTx.mock.calls[0][0].tx).toMatchObject({
      accessList,
      gasPrice: '0x64',
    });
    const { approvalRes } = wallet.ethSendTransaction.mock.calls[0][0];
    expect(approvalRes).toMatchObject({ accessList, gasPrice: '0x64' });
    expect(approvalRes).not.toHaveProperty('maxFeePerGas');
  });

  test('adds no accessList key to a tx without one', async () => {
    const { wallet } = await prepareAndSend(createTx(8453, false));

    expect(wallet.openapi.preExecTx.mock.calls[0][0].tx).not.toHaveProperty(
      'accessList'
    );
    const submitted = wallet.ethSendTransaction.mock.calls[0][0];
    expect(submitted.data.params[0]).not.toHaveProperty('accessList');
    expect(submitted.approvalRes).not.toHaveProperty('accessList');
  });
});

describe('sendTransaction access list', () => {
  test('submits the list it was given', async () => {
    const wallet = createWallet();

    await sendTransaction({
      wallet: wallet as any,
      chainServerId: 'base',
      tx: { ...createTx(), nonce: '0x7' },
      account,
      gasLevel: { level: 'normal', price: 100 } as any,
      ignoreGasCheck: true,
      ignoreGasNotEnoughCheck: true,
      waitCompleted: false,
    });

    expect(wallet.openapi.preExecTx.mock.calls[0][0].tx).toMatchObject({
      accessList,
    });
    const submitted = wallet.ethSendTransaction.mock.calls[0][0];
    expect(submitted.data.params[0]).toMatchObject({ accessList });
    expect(submitted.approvalRes).toMatchObject({ accessList });
  });
});
