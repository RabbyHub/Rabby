/** @jest-environment node */
import 'reflect-metadata';
import { EventEmitter } from 'events';
import { LegacyTransaction } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';

const mockWindows = new EventEmitter();
const mockController = {
  personalSign: jest.fn(),
  ethSignTypedDataV4: jest.fn(),
  ethSendTransaction: jest.fn(),
};
for (const [method, component] of Object.entries({
  personalSign: 'SignText',
  ethSignTypedDataV4: 'SignTypedData',
  ethSendTransaction: 'SignTx',
})) {
  Reflect.defineMetadata(
    'APPROVAL',
    [component, () => false],
    mockController,
    method
  );
}

const mockKeyrings = {
  memStore: { getState: () => ({ isUnlocked: true }) },
  isUnlocked: jest.fn(() => true),
  getKeyringForAccount: jest.fn(async () => ({ type: 'Simple Key Pair' })),
  signPersonalMessage: jest.fn(),
  signTypedMessage: jest.fn(),
  signTransaction: jest.fn(),
};
const mockCurrent = jest.fn();
const mockRpc = jest.fn();
jest.mock('@/background/service/blockedAddress', () => ({
  getTxAddressesToCheck: (tx) => [tx.from, tx.to],
  hasBlockedAddress: async () => false,
}));
jest.mock('background/service', () => ({
  transactionHistoryService: jest.requireMock(
    '@/background/service/transactionHistory'
  ),
  RPCService: { hasCustomRPC: () => false, defaultRPCRequest: mockRpc },
  notificationService: jest.requireActual('@/background/service/notification')
    .default,
  keyringService: mockKeyrings,
  preferenceService: { getCurrentAccount: mockCurrent, store: {} },
  permissionService: {
    hasPermission: () => true,
    isInternalOrigin: () => false,
    getWithoutUpdate: () => ({ isConnected: true, chain: 'ETH' }),
    updateConnectSite: jest.fn(),
  },
}));
jest.mock('webextension-polyfill', () => ({
  __esModule: true,
  default: {
    action: { setBadgeText: jest.fn(), setBadgeBackgroundColor: jest.fn() },
    windows: { update: jest.fn() },
  },
}));
jest.mock('background/webapi', () => ({
  winMgr: {
    event: mockWindows,
    openNotification: async () => 42,
    remove: jest.fn(),
  },
}));
jest.mock('consts', () => ({
  EVENTS: { broadcastToUI: 'broadcastToUI', SIGN_FINISHED: 'SIGN_FINISHED' },
  KEYRING_CLASS: {
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
    HARDWARE: { LEDGER: 'Ledger', ONEKEY: 'OneKey' },
  },
  KEYRING_TYPE: {},
  SUPPORT_1559_KEYRING_TYPE: [],
}));
jest.mock('@/utils/env', () => ({ isManifestV3: true }));
jest.mock('@/utils/chain', () => ({
  findChain: () => ({
    id: 1,
    isTestnet: true,
    rpcUrl: 'https://rpc.example.org',
    eip: { 1559: false },
  }),
}));
jest.mock('@/background/service/transactionHistory', () => ({
  addSigningTx: () => 'tx-id',
  removeSigningTx: jest.fn(),
}));
jest.mock('@/background/controller/provider/controller', () => ({
  __esModule: true,
  default: mockController,
}));
jest.mock('@/background/controller/provider/gnosisController', () => ({}));
jest.mock('@/utils/transaction', () => ({
  normalizeTxParams: (tx) => tx,
  shouldUpdateNonce: () => false,
}));
jest.mock('@/background/service/signTxPreparation', () => ({}));

import rpcFlow from '@/background/controller/provider/rpcFlow';
import eventBus from '@/eventBus';
import notifications from '@/background/service/notification';
import transactionHistory from '@/background/service/transactionHistory';
import { popupHandoffBridge } from '@/background/service/terminalSigning/popupHandoffBridge';
import {
  TerminalSigningService,
  terminalSigningService as service,
} from '@/background/service/terminalSigning/service';
import { consumeTerminalSignedReceipt } from '@/background/service/terminalSigning/signedReceiptVault';

// Recover addresses from fixed mock signatures without loading private keys.
const signature = '0x' + '1'.padStart(64, '0') + '2'.padStart(64, '0') + '1c';
const address = recoverPersonalSignature({ data: '0x6869', signature });
const typed = {
  types: {
    EIP712Domain: [
      { name: 'name', type: 'string' },
      { name: 'chainId', type: 'uint256' },
    ],
    Login: [{ name: 'challenge', type: 'string' }],
  },
  primaryType: 'Login' as const,
  domain: { name: 'Example', chainId: 1 },
  message: { challenge: 'sign in' },
};
const typedAddress = recoverTypedSignature({
  data: typed,
  signature,
  version: SignTypedDataVersion.V4,
});
const origin = 'https://example.org';
const session = { origin, name: 'Example', icon: '' };
const account = { address, type: 'Simple Key Pair', brandName: 'Private Key' };
const personal = { method: 'personal_sign', params: ['hi', address] };
const originalEnv = process.env.BUILD_ENV;

beforeEach(() => {
  jest.clearAllMocks();
  mockKeyrings.signPersonalMessage.mockResolvedValue(signature);
  mockKeyrings.signTypedMessage.mockResolvedValue(signature);
});

afterEach(async () => {
  if (originalEnv === undefined) delete process.env.BUILD_ENV;
  else process.env.BUILD_ENV = originalEnv;
  service.resetForTesting();
  jest.restoreAllMocks();
  await notifications.clear();
  notifications.unLock();
  notifications.dappManager.clear();
  for (const method of Object.values(mockController))
    expect(method).not.toHaveBeenCalled();
  expect(notifications.currentRequestDeferFn).toBeUndefined();
});

async function start(
  data: { method: string; params: unknown[] } = personal,
  signer = account
) {
  mockCurrent.mockReturnValue(signer);
  service.onSessionBoundary({
    accountRef: signer.address.toLowerCase(),
    chainId: 1,
    locked: false,
  });
  const response = rpcFlow({
    session,
    account: signer,
    data: { ...data, params: [...data.params] },
  });
  // Let requestApproval enqueue the request and finish opening the popup.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const current = notifications.getApproval()!;
  const approvalId = current.id;
  const { requestId, handoffId } = popupHandoffBridge.handoffCurrentApproval({
    approvalId,
    approvalComponent: current.data.approvalComponent,
  })!;
  const claim = () => service.claimHandoff(handoffId)!.activeApproval!;
  const receipt = {
    requestId,
    approvalId,
    origin,
    accountRef: signer.address.toLowerCase(),
    method: data.method,
  };
  return { response, current, requestId, receipt, claim };
}

function expectNoSigning() {
  expect(mockKeyrings.getKeyringForAccount).not.toHaveBeenCalled();
  expect(mockKeyrings.signPersonalMessage).not.toHaveBeenCalled();
  expect(mockKeyrings.signTypedMessage).not.toHaveBeenCalled();
  expect(mockKeyrings.signTransaction).not.toHaveBeenCalled();
}

it('returns the verified personal signature once without entering the provider or retry path', async () => {
  const emit = jest.spyOn(eventBus, 'emit');
  const resolve = jest.spyOn(notifications, 'resolveApprovalFor');
  const { response, current, requestId, receipt, claim } = await start();
  current.data.params!.data[0] = 'changed after handoff';
  const ref = claim();
  expect(await service.decideApproval(ref, 'confirm')).toBe(true);
  expect(await service.decideApproval(ref, 'confirm')).toBe(false);
  await expect(response).resolves.toBe(signature);
  expect(mockKeyrings.signPersonalMessage).toHaveBeenCalledTimes(1);
  expect(mockKeyrings.signPersonalMessage).toHaveBeenCalledWith(
    { type: account.type },
    { from: address, data: '0x6869' }
  );
  expect(resolve).toHaveBeenCalledWith({
    approval: { id: receipt.approvalId, component: 'SignText' },
    data: {
      terminalSignedRequestId: requestId,
      terminalApprovalId: receipt.approvalId,
    },
  });
  expect(emit).toHaveBeenCalledWith('broadcastToUI', {
    method: 'SIGN_FINISHED',
    params: expect.objectContaining({ success: true, data: signature }),
  });
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it('signs the original V4 JSON once with the selected HD keyring', async () => {
  mockKeyrings.getKeyringForAccount.mockResolvedValueOnce({
    type: 'HD Key Tree',
  });
  const { response, current, receipt, claim } = await start(
    {
      method: 'eth_signTypedData_v4',
      params: [typedAddress, JSON.stringify(typed)],
    },
    { ...account, address: typedAddress, type: 'HD Key Tree' }
  );
  current.data.params!.data[1] = '{}';
  await service.decideApproval(claim(), 'confirm');
  await expect(response).resolves.toBe(signature);
  expect(mockKeyrings.signTypedMessage).toHaveBeenCalledTimes(1);
  expect(mockKeyrings.signTypedMessage).toHaveBeenCalledWith(
    { type: 'HD Key Tree' },
    { from: typedAddress, data: typed },
    { version: 'V4' }
  );
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it.each([
  { origin: 'https://other.org' },
  { accountRef: typedAddress },
  { method: 'eth_signTypedData_v4' },
  { approvalId: 'other' },
])(
  'burns a receipt on a mismatch in %j and rejects the RPC',
  async (change) => {
    const { response, receipt, claim } = await start();
    const consume = jest.fn(() =>
      consumeTerminalSignedReceipt({ ...receipt, ...change })
    );
    notifications.once('resolve', consume);
    await service.decideApproval(claim(), 'confirm');
    expect(consume).toHaveReturnedWith(undefined);
    await expect(response).rejects.toMatchObject({
      code: 4001,
      message: 'Invalid terminal signature receipt',
    });
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  }
);

it.each([
  { terminalSignedRequestId: 'unknown', terminalApprovalId: 'unknown' },
  { terminalSignedRequestId: undefined },
  { terminalApprovalId: 'missing-id' },
])('rejects forged or partial terminal markers %j', async (marker) => {
  jest.spyOn(notifications, 'requestApproval').mockResolvedValueOnce(marker);
  await expect(
    rpcFlow({ session, account, data: personal })
  ).rejects.toMatchObject({
    code: 4001,
    message: 'Invalid terminal signature receipt',
  });
  expectNoSigning();
});

it.each([
  undefined,
  {},
  { terminalSignedRequestId: 'other', terminalApprovalId: 'other' },
])('rejects a replaced handoff result %j', async (marker) => {
  const { response, current, receipt, claim } = await start();
  const resolve = current.resolve!;
  current.resolve = () => resolve(marker);
  await service.decideApproval(claim(), 'confirm');
  await expect(response).rejects.toMatchObject({ code: 4001 });
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it('rejects unverified signatures and never routes failures to the provider', async () => {
  mockKeyrings.signPersonalMessage.mockResolvedValueOnce('invalid');
  const { response, receipt, claim } = await start();
  await service.decideApproval(claim(), 'confirm');
  await expect(response).rejects.toMatchObject({ code: 4001 });
  expect(service.getRequest(receipt.requestId)?.status).toBe('uncertain');
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it('returns the verified tx hash once and never enters the provider broadcast path', async () => {
  const tx = LegacyTransaction.fromTxData({
    to: address as `0x${string}`,
    value: 10,
    nonce: 5,
    gasLimit: 21000,
    gasPrice: 12,
  });
  const signed = tx.addSignature(37n, 1n, 2n);
  const from = signed.getSenderAddress().toString();
  const hash = bytesToHex(signed.hash());
  mockKeyrings.signTransaction.mockResolvedValueOnce(signed);
  mockRpc.mockResolvedValueOnce(hash);
  const { response, current, requestId, receipt, claim } = await start(
    {
      method: 'eth_sendTransaction',
      params: [
        {
          from,
          to: address,
          chainId: 1,
          value: '0xa',
          nonce: 5,
          gas: '0x5208',
          gasPrice: '0xc',
        },
      ],
    },
    { ...account, address: from }
  );
  current.data.params!.data[0].gasPrice = '0xff';
  const ref = claim();
  expect(service.getRequest(requestId)?.executionMode).toBe('live');
  expect(await service.decideApproval(ref, 'confirm')).toBe(true);
  expect(await service.decideApproval(ref, 'confirm')).toBe(false);
  await expect(response).resolves.toBe(hash);
  expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
  expect(transactionHistory.removeSigningTx).toHaveBeenCalledWith('tx-id');
  expect(mockRpc).toHaveBeenCalledTimes(1);
  expect(mockRpc).toHaveBeenCalledWith(
    'https://rpc.example.org',
    'eth_sendRawTransaction',
    [bytesToHex(signed.serialize())]
  );
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it('rejects forged transaction receipts without signing or broadcasting', async () => {
  jest.spyOn(notifications, 'requestApproval').mockResolvedValueOnce({
    terminalSignedRequestId: 'forged',
    terminalApprovalId: 'forged',
  });
  const data = {
    method: 'eth_sendTransaction',
    params: [{ from: address, to: address, chainId: 1 }],
  };
  await expect(rpcFlow({ session, account, data })).rejects.toMatchObject({
    code: 4001,
    message: 'Invalid terminal signature receipt',
  });
  expectNoSigning();
  expect(mockRpc).not.toHaveBeenCalled();
});

it.each(['transaction', 'message'])(
  'keeps hardware %s on dryRun',
  async (kind) => {
    const reject = jest.spyOn(notifications, 'rejectApprovalFor');
    const { response, claim, requestId } =
      kind === 'transaction'
        ? await start(
            {
              method: 'eth_sendTransaction',
              params: [{ from: address, to: address, chainId: 1 }],
            },
            { ...account, type: 'Ledger' }
          )
        : await start(personal, { ...account, type: 'Ledger' });
    await service.decideApproval(claim(), 'confirm');
    await expect(response).rejects.toMatchObject({ code: 4001 });
    expect(service.getRequest(requestId)).toMatchObject({
      status: 'unavailable',
      outcomeReason: 'dryRun',
    });
    expect(reject).toHaveBeenCalledTimes(1);
    expectNoSigning();
  }
);

it.each(['personal-message', 'matched-transaction'])(
  'keeps claimed DEV fixture %s on dryRun even with the connected software account',
  async (fixture) => {
    process.env.BUILD_ENV = 'DEV';
    service.onSessionBoundary({
      accountRef: address,
      chainId: 1,
      locked: false,
    });
    const { requestId, handoffId } = service.simulateTerminalSigningHandoff(
      fixture
    );
    await service.decideApproval(
      service.claimHandoff(handoffId)!.activeApproval!,
      'confirm'
    );
    expect(service.getRequest(requestId)).toMatchObject({
      status: 'unavailable',
      outcomeReason: 'dryRun',
    });
    expect(mockKeyrings.isUnlocked).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
    expectNoSigning();
  }
);

it('isolates direct fixture submissions from custom executors too', async () => {
  const execute = jest.fn(async () => 'signed' as const);
  const isolated = new TerminalSigningService({ execute });
  const fixture = isolated.submitFixture('personal-message');
  await isolated.decideApproval(fixture.activeApproval!, 'confirm');
  expect(isolated.getRequest(fixture.requestId)?.outcomeReason).toBe('dryRun');
  expect(execute).not.toHaveBeenCalled();
});

it.each(['lock', 'cancel'])(
  'drops an unclaimed payload on %s',
  async (reason) => {
    const { response, receipt, requestId } = await start();
    if (reason === 'lock') {
      service.onSessionBoundary({
        accountRef: address,
        chainId: 1,
        locked: true,
      });
    } else {
      expect(service.cancelRequest(requestId)).toBe(true);
    }
    await expect(response).rejects.toMatchObject({ code: 4001 });
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
    expectNoSigning();
  }
);

it.each(['lock', 'switchAccount'])(
  'discards late signatures after %s',
  async (boundary) => {
    let finish!: (value: string) => void;
    mockKeyrings.signPersonalMessage.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        finish = resolve;
      })
    );
    const { response, claim, receipt } = await start();
    const decision = service.decideApproval(claim(), 'confirm');
    await Promise.resolve();
    expect(mockKeyrings.signPersonalMessage).toHaveBeenCalledTimes(1);
    service.onSessionBoundary({
      accountRef: boundary === 'lock' ? address : typedAddress,
      chainId: 1,
      locked: boundary === 'lock',
    });
    finish(signature);
    expect(await decision).toBe(false);
    await expect(response).rejects.toMatchObject({ code: 4001 });
    expect(service.getRequest(receipt.requestId)?.status).toBe('sealed');
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  }
);

it('revokes even a verified receipt on lock before the RPC continuation', async () => {
  const { response, claim, receipt } = await start();
  notifications.once('resolve', () =>
    service.onSessionBoundary({ accountRef: address, chainId: 1, locked: true })
  );
  await service.decideApproval(claim(), 'confirm');
  await expect(response).rejects.toMatchObject({
    code: 4001,
    message: 'Invalid terminal signature receipt',
  });
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});
