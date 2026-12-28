import { SignatureSteps } from '@/ui/component/MiniSignV2/services/SignatureSteps';
import { sendTransactionByMiniSignV2 } from '@/ui/utils/sendTransaction';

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
  GASPRICE_RANGE: {},
  INTERNAL_REQUEST_ORIGIN: 'https://rabby.io',
  KEYRING_TYPE: { HdKeyring: 'HD' },
  MINIMUM_GAS_LIMIT: 21000,
  SAFE_GAS_LIMIT_BUFFER: 0.95,
  SAFE_GAS_LIMIT_RATIO: 1,
  SUPPORT_1559_KEYRING_TYPE: [],
}));
jest.mock('@/utils/chain', () => ({
  findChain: ({ id }: { id: number }) => ({
    id,
    enum: 'ETH',
    serverId: 'eth',
    nativeTokenDecimals: 18,
    nativeTokenSymbol: 'ETH',
  }),
  isTestnet: () => false,
}));
jest.mock('@/utils/tempo', () => ({
  isTempoChain: () => false,
  shouldUseTempoTransaction: () => false,
}));
jest.mock('@/ui/views/Approval/components/SignTx', () => ({
  normalizeTxParams: jest.requireActual('@/utils/transaction')
    .normalizeTxParams,
}));
jest.mock('@/ui/utils/sendTransaction', () => ({
  sendTransactionByMiniSignV2: jest.fn(),
}));
jest.mock('@rabby-wallet/rabby-action', () => ({}));
jest.mock('@/ui/state/exchange', () => ({}));
jest.mock('@/ui/component/AuthenticationModal', () => ({}));
jest.mock('@/ui/utils/ledger', () => ({
  isLedgerConnectionRecoverableError: () => false,
  isLedgerLockError: () => false,
}));

const account = { address: '0xsender', type: 'Simple Key Pair' } as any;
const swapGa = { category: 'Swap', source: 'swap' };
const sendMock = sendTransactionByMiniSignV2 as jest.Mock;

const createWallet = () => ({
  getRetryTxType: jest.fn().mockResolvedValue('nonce'),
  retryTxReset: jest.fn().mockResolvedValue(undefined),
  getRetryTxRecommendNonce: jest.fn().mockResolvedValue('0x7'),
  setRetryTxRecommendNonce: jest.fn().mockResolvedValue('0x7'),
  getGasAccountSig: jest.fn(),
});

const txCalc = (nonce: string) => ({
  tx: {
    from: account.address,
    to: '0xrecipient',
    chainId: 1,
    nonce,
    gasPrice: '0x1',
  },
  preExecResult: {},
});

const send = (
  wallet: ReturnType<typeof createWallet>,
  txsCalc: any[],
  retry = false
) =>
  SignatureSteps.sendBatch({
    wallet: wallet as any,
    chainServerId: 'eth',
    txsCalc,
    selectedGas: null,
    options: { ga: swapGa } as any,
    onSendedTx: jest.fn(),
    account,
    retry,
  });

beforeEach(() => {
  sendMock.mockReset();
});

test('a nonce retry gives the remaining txs consecutive nonces', async () => {
  const wallet = createWallet();
  const txsCalc: any[] = [txCalc('0x1'), txCalc('0x2'), txCalc('0x3')];
  sendMock
    .mockResolvedValueOnce({ txHash: '0xa' })
    .mockRejectedValueOnce(new Error('nonce too low'));

  await send(wallet, txsCalc);

  expect(wallet.setRetryTxRecommendNonce).toHaveBeenCalledWith(
    expect.objectContaining({ nonce: '0x2', scope: 'swap' })
  );

  txsCalc[0].hash = '0xa';
  sendMock.mockResolvedValue({ txHash: '0xb' });
  await send(wallet, txsCalc, true);

  expect(sendMock.mock.calls.slice(2).map(([arg]) => arg.tx.nonce)).toEqual([
    '0x7',
    '0x8',
  ]);
});
