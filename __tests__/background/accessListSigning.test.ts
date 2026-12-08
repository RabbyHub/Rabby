/**
 * @jest-environment node
 */
import 'reflect-metadata';
import SimpleKeyring from '@rabby-wallet/eth-simple-keyring';
import { TransactionFactory } from '@ethereumjs/tx';
import { bytesToHex, hexToBytes } from '@ethereumjs/util';
import providerController from '@/background/controller/provider/controller';
import {
  keyringService,
  openapiService,
  RPCService,
  transactionHistoryService,
} from 'background/service';
import { findChain } from '@/utils/chain';

const INTERNAL_ORIGIN = 'chrome-extension://rabby';
const from = '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf';
const weth = '0x4200000000000000000000000000000000000006';
const implementation = '0x000100abaad02f1cfc8bbe32bd5a564817339e72';
const slot =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const accessList = [
  { address: from, storageKeys: [slot] },
  { address: implementation, storageKeys: [] },
];
const keyring = new SimpleKeyring(['1'.padStart(64, '0')]);
const mockSigningTx = { rawTx: {} };

jest.mock('background/service', () => ({
  keyringService: {
    get keyrings() {
      return [keyring];
    },
    isUnlocked: () => true,
    getKeyringForAccount: jest.fn(async () => keyring),
    signTransaction: jest.fn(),
  },
  i18n: { t: (key: string) => key },
  transactionHistoryService: {
    getSigningTx: () => mockSigningTx,
    wasSigningTxUserCancelled: jest.fn(() => false),
    updateSigningTx: jest.fn(),
    addTx: jest.fn(),
    removeSigningTx: jest.fn(),
    postCacheHistoryData: jest.fn(),
    addSubmitFailedTransaction: jest.fn(),
  },
  transactionWatchService: { addTx: jest.fn() },
  transactionBroadcastWatchService: { addTx: jest.fn() },
  swapService: { postSwap: jest.fn() },
  bridgeService: { postBridge: jest.fn() },
  pageStateCacheService: { clear: jest.fn() },
  permissionService: { getConnectedSite: () => undefined },
  RPCService: {
    probeBestRPC: jest.fn(),
    hasCustomRPC: jest.fn(() => false),
    getDefaultRPC: jest.fn(),
    getDefaultRPCByChainServerId: jest.fn(() => ({})),
    defaultRPCSubmitTxWithFallback: jest.fn(),
  },
  openapiService: { submitTxV2: jest.fn() },
}));
jest.mock('@/background/service/openapi', () => ({
  __esModule: true,
  default: {
    isBlockedAddress: jest.fn(async () => ({ is_blocked: false })),
  },
}));
jest.mock('consts', () => ({
  KEYRING_CLASS: { HARDWARE: { ONEKEY: 'Onekey Hardware' } },
  KEYRING_TYPE: { SimpleKeyring: 'Simple Key Pair', HdKeyring: 'HD Key Tree' },
  KEYRING_CATEGORY_MAP: {},
  GASPRICE_RANGE: {},
  EVENTS: {
    broadcastToUI: 'broadcastToUI',
    TX_SUBMITTING: 'TX_SUBMITTING',
    COMMON_HARDWARE: { REJECTED: 'REJECTED' },
  },
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
}));
jest.mock('@/utils/chain', () => ({
  findChain: jest.fn(),
  findChainByEnum: jest.fn(),
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils', () => ({}));
jest.mock('@/eventBus', () => ({
  __esModule: true,
  default: { emit: jest.fn() },
}));
jest.mock('@/utils/sentry', () => ({
  takeSigningCarrier: () => undefined,
  getSigningContext: () => undefined,
}));
jest.mock('@/background/controller/base', () => class {});
jest.mock('@/background/controller/wallet', () => ({}));
jest.mock('@/background/controller/utils', () => ({}));
jest.mock('@/background/service/customTestnet', () => ({}));
jest.mock('@/background/utils/rpcCache', () => ({}));
jest.mock('@/background/utils/buildinProvider', () => ({}));
jest.mock('@/background/utils/tx', () => ({}));
jest.mock('@/background/utils/gasAccountLogin', () => ({}));
jest.mock('@/background/controller/walletUtils/fix', () => ({
  fixKeyringAccountOnSigned: jest.fn(),
}));

const base = { id: 8453, serverId: 'base', enum: 'BASE' };
const bsc = { id: 56, serverId: 'bsc', enum: 'BSC' };

const send = async ({
  fees,
  chain = base,
  origin = INTERNAL_ORIGIN,
  list = accessList,
}: {
  fees: Record<string, string>;
  chain?: typeof base;
  origin?: string;
  list?: unknown;
}) => {
  jest
    .mocked(findChain)
    .mockImplementation(({ enum: chainEnum }: any = {}) =>
      chainEnum && chainEnum !== chain.enum ? undefined : (chain as any)
    );
  const txParams = {
    from,
    to: weth,
    chainId: chain.id,
    data: `0x2e1a7d4d${'1'.padStart(64, '0')}`,
    value: '0x0',
    gas: '0x124f8',
    nonce: '0x7',
    ...fees,
  };
  const hash = await providerController.ethSendTransaction({
    data: { params: [txParams] },
    session: { origin, name: '', icon: '' },
    approvalRes: {
      ...txParams,
      ...(list ? { accessList: list } : {}),
      signingTxId: 'signing-tx',
    } as any,
    account: { address: from, type: 'Simple Key Pair', brandName: '' },
    pushed: false,
    result: undefined,
  });
  const unsigned = jest.mocked(keyringService.signTransaction).mock.calls[0][1];
  return { hash, unsigned };
};

const pushedRawTx = () => {
  const [, , [rawTx]] = jest.mocked(
    RPCService.defaultRPCSubmitTxWithFallback
  ).mock.calls[0];
  return TransactionFactory.fromSerializedData(hexToBytes(rawTx));
};

describe('access list through signing and broadcast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(keyringService.signTransaction)
      .mockImplementation((signer: any, tx: any, address: string) =>
        signer.signTransaction(address, tx)
      );
    jest.mocked(RPCService.getDefaultRPC).mockReturnValue({
      txPushToRPC: true,
    } as any);
    jest
      .mocked(RPCService.defaultRPCSubmitTxWithFallback)
      .mockResolvedValue(['0xhash', 'https://rpc.test'] as any);
    jest
      .mocked(openapiService.submitTxV2)
      .mockResolvedValue({ tx_id: '0xbackend' } as any);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  test('signs and pushes an EIP-1559 tx with the list', async () => {
    const { hash, unsigned } = await send({
      fees: { maxFeePerGas: '0x77359400', maxPriorityFeePerGas: '0x3b9aca00' },
    });

    expect(hash).toBe('0xhash');
    expect(unsigned.type).toBe(2);
    const pushed = pushedRawTx() as any;
    expect(pushed.type).toBe(2);
    expect(pushed.AccessListJSON).toEqual(accessList);
    expect(pushed.getSenderAddress().toString()).toBe(from);
  });

  test('signs a legacy gas price with a list as EIP-2930', async () => {
    const { unsigned } = await send({
      fees: { gasPrice: '0x3b9aca00' },
      chain: bsc,
    });

    expect(unsigned.type).toBe(1);
    const pushed = pushedRawTx() as any;
    expect(pushed.type).toBe(1);
    expect(pushed.gasPrice).toBe(1_000_000_000n);
    expect(pushed.AccessListJSON).toEqual(accessList);
    expect(pushed.getSenderAddress().toString()).toBe(from);
  });

  test('keeps the list when maxFee == tip falls back to a gas price', async () => {
    const { unsigned } = await send({
      fees: { maxFeePerGas: '0x3b9aca00', maxPriorityFeePerGas: '0x3b9aca00' },
    });

    expect(unsigned.type).toBe(1);
    expect((pushedRawTx() as any).AccessListJSON).toEqual(accessList);
  });

  test('still signs a tx without a list as before', async () => {
    const { unsigned } = await send({
      fees: { gasPrice: '0x3b9aca00' },
      chain: bsc,
      list: null,
    });

    expect(unsigned.type).toBe(0);
    expect(pushedRawTx().type).toBe(0);
  });

  test.each([
    ['empty', []],
    ['malformed', [{ address: '0x1234', storageKeys: [slot] }]],
  ])('treats an %s list as no list', async (_name, list) => {
    const { unsigned } = await send({
      fees: { gasPrice: '0x3b9aca00' },
      chain: bsc,
      list,
    });

    expect(unsigned.type).toBe(0);
  });

  test.each([
    ['legacy', { gasPrice: '0x3b9aca00' }, 0],
    [
      'EIP-1559',
      { maxFeePerGas: '0x77359400', maxPriorityFeePerGas: '0x3b9aca00' },
      2,
    ],
  ])(
    'does not sign a list on a %s tx from a dapp origin',
    async (_name, fees, type) => {
      const { unsigned } = await send({
        fees,
        origin: 'https://dapp.test',
      });

      expect(unsigned.type).toBe(type);
      const pushed = pushedRawTx() as any;
      expect(pushed.type).toBe(type);
      expect(pushed.AccessListJSON ?? []).toEqual([]);
      expect(
        jest.mocked(transactionHistoryService.addTx).mock.calls[0][0].tx.rawTx
      ).not.toHaveProperty('accessList');
    }
  );

  test.each([
    ['legacy', { gasPrice: '0x3b9aca00' }, '0x1'],
    [
      'EIP-1559',
      { maxFeePerGas: '0x77359400', maxPriorityFeePerGas: '0x3b9aca00' },
      '0x2',
    ],
  ])(
    'lets the backend rebuild a %s tx with a list from the submitted fields',
    async (_name, fees, type) => {
      jest.mocked(RPCService.getDefaultRPC).mockReturnValue({
        txPushToRPC: false,
      } as any);

      const { unsigned } = await send({ fees, chain: bsc });

      const submitted = jest.mocked(openapiService.submitTxV2).mock
        .calls[0][0].context.tx as any;
      expect(submitted.type).toBe(type);
      const rebuilt = TransactionFactory.fromTxData(
        { ...submitted, gasLimit: submitted.gas },
        { common: unsigned.common }
      );
      expect(bytesToHex(rebuilt.getSenderAddress().bytes)).toBe(from);
      expect(bytesToHex(rebuilt.hash())).toBe(
        bytesToHex(
          TransactionFactory.fromTxData(
            {
              ...unsigned.toJSON(),
              r: submitted.r,
              s: submitted.s,
              v: submitted.v,
            },
            { common: unsigned.common }
          ).hash()
        )
      );
    }
  );

  test('does not add a type to a backend submit without a list', async () => {
    jest.mocked(RPCService.getDefaultRPC).mockReturnValue({
      txPushToRPC: false,
    } as any);

    await send({ fees: { gasPrice: '0x3b9aca00' }, chain: bsc, list: [] });

    const submitted = jest.mocked(openapiService.submitTxV2).mock.calls[0][0]
      .context.tx as any;
    expect(submitted).not.toHaveProperty('type');
  });

  test('keeps the list in history and in the backend submit', async () => {
    jest.mocked(RPCService.getDefaultRPC).mockReturnValue({
      txPushToRPC: false,
    } as any);

    const { hash, unsigned } = await send({
      fees: { maxFeePerGas: '0x77359400', maxPriorityFeePerGas: '0x3b9aca00' },
    });

    expect(hash).toBe('0xbackend');
    expect(RPCService.defaultRPCSubmitTxWithFallback).not.toHaveBeenCalled();
    const submitted = jest.mocked(openapiService.submitTxV2).mock.calls[0][0]
      .context.tx as any;
    expect(submitted.accessList).toEqual(accessList);
    const signed = TransactionFactory.fromTxData(
      {
        ...unsigned.toJSON(),
        r: submitted.r,
        s: submitted.s,
        v: submitted.v,
      },
      { common: unsigned.common }
    );
    expect(bytesToHex(signed.getSenderAddress().bytes)).toBe(from);
    expect(
      jest.mocked(transactionHistoryService.addTx).mock.calls[0][0].tx.rawTx
    ).toMatchObject({ accessList, nonce: '0x7' });
  });
});
