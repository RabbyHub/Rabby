/** @jest-environment node */
import 'reflect-metadata';
import { EventEmitter } from 'events';
Object.defineProperty(globalThis, 'location', {
  value: { origin: 'chrome-extension://test' },
  configurable: true,
});
import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';

const mockWindows = new EventEmitter();
const mockController = {
  personalSign: jest.fn(),
  ethSignTypedData: jest.fn(),
  ethSignTypedDataV1: jest.fn(),
  ethSignTypedDataV3: jest.fn(),
  ethSignTypedDataV4: jest.fn(),
  ethSendTransaction: jest.fn(),
};
for (const [method, component] of Object.entries({
  personalSign: 'SignText',
  ethSignTypedData: 'SignTypedData',
  ethSignTypedDataV1: 'SignTypedData',
  ethSignTypedDataV3: 'SignTypedData',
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
  getKeyringForAccount: jest
    .fn()
    .mockResolvedValue({ type: 'Simple Key Pair' }),
  signPersonalMessage: jest.fn(),
  signTypedMessage: jest.fn(),
  signTransaction: jest.fn(),
};
const mockCurrent = jest.fn();
const mockRpc = jest.fn();
const mockSignTextHistory = {
  createHistory: jest.fn(),
};
jest.mock('@/background/service/blockedAddress', () => ({
  getTxAddressesToCheck: (tx) => [tx.from, tx.to],
  hasBlockedAddress: async () => false,
}));
jest.mock('background/service', () => ({
  transactionHistoryService: jest.requireMock(
    '@/background/service/transactionHistory'
  ),
  signTextHistoryService: mockSignTextHistory,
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
    tabs: { onCreated: { addListener: jest.fn() } },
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
  INTERNAL_REQUEST_ORIGIN: 'chrome-extension://rabby',
  EVENTS: { broadcastToUI: 'broadcastToUI', SIGN_FINISHED: 'SIGN_FINISHED' },
  KEYRING_CLASS: jest.requireActual('consts').KEYRING_CLASS,
  KEYRING_TYPE: {},
  SUPPORT_1559_KEYRING_TYPE: [],
}));
jest.mock('@/utils/env', () => ({ isManifestV3: true }));
jest.mock('@/utils/chain', () => ({
  getChainList: () => [],
  ensureChainHashValid: (value) => value,
  ensureChainListValid: (value) => value,
  findChain: () => ({
    id: 1,
    isTestnet: true,
    rpcUrl: 'https://rpc.example.org',
    eip: { 1559: true },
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
jest.mock('@/background/service/signTxPreparation', () => ({
  cancelSignTxPreparation: jest.fn(),
}));

import rpcFlow from '@/background/controller/provider/rpcFlow';
import notifications from '@/background/service/notification';
import { popupHandoffBridge } from '@/background/service/terminalSigning/popupHandoffBridge';
import { terminalSigningService as service } from '@/background/service/terminalSigning/service';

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

export {
  mockKeyrings,
  mockRpc,
  mockSignTextHistory,
  service,
  notifications,
  rpcFlow,
  start,
  expectNoSigning,
  session,
  signature,
  address,
  account,
  personal,
  typedAddress,
  typed,
};
