/** @jest-environment node */
import { LegacyTransaction } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import { personalSign, recoverPersonalSignature } from '@metamask/eth-sig-util';

const PRIVATE_KEY_HEX =
  '0x1111111111111111111111111111111111111111111111111111111111111111';
const SIGN_TX_SAMPLE = LegacyTransaction.fromTxData({
  to: '0x2222222222222222222222222222222222222222',
  value: 10,
  nonce: 1,
  gasLimit: 21000,
  gasPrice: 12,
}).addSignature(37n, 1n, 2n);

const SIGNED_PERSONAL = personalSign({
  privateKey: Buffer.from(PRIVATE_KEY_HEX.slice(2), 'hex'),
  data: 'GasAccount login nonce 123',
});
const PERSONAL_ADDR = recoverPersonalSignature({
  data: 'GasAccount login nonce 123',
  signature: SIGNED_PERSONAL,
}).toLowerCase();

const TX_SENDER = SIGN_TX_SAMPLE.getSenderAddress().toString().toLowerCase();
const TX_HASH = bytesToHex(SIGN_TX_SAMPLE.hash());

const mockKeyrings = {
  isUnlocked: jest.fn(() => true),
  getKeyringForAccount: jest
    .fn()
    .mockResolvedValue({ type: 'Simple Key Pair' }),
  signPersonalMessage: jest.fn(async () => SIGNED_PERSONAL),
  signTypedMessage: jest.fn(),
  signTransaction: jest.fn(async () => SIGN_TX_SAMPLE),
};
const mockSignTextHistory = { createHistory: jest.fn() };
const mockTxHistory = { addTx: jest.fn() };
const mockRpc = jest.fn(async () => TX_HASH);

jest.mock('@/background/service/index', () => ({
  keyringService: mockKeyrings,
  signTextHistoryService: mockSignTextHistory,
  transactionHistoryService: mockTxHistory,
  notificationService: {},
  permissionService: {},
  preferenceService: {},
  RPCService: {},
}));
jest.mock('@/background/service/blockedAddress', () => ({
  getTxAddressesToCheck: (tx: { from?: string; to?: string }) => [
    tx.from,
    tx.to,
  ],
  hasBlockedAddress: async () => false,
}));
jest.mock('@/utils/chain', () => ({
  findChain: () => ({ id: 1, enum: 'ETH', serverId: 'eth', eip: {} }),
}));
jest.mock('consts', () => ({
  KEYRING_CLASS: {
    PRIVATE_KEY: 'Simple Key Pair',
    MNEMONIC: 'HD Key Tree',
    WATCH: 'Watch Address',
    HARDWARE: {
      LEDGER: 'Ledger Hardware',
      TREZOR: 'Trezor Hardware',
      ONEKEY: 'Onekey Hardware',
      GRIDPLUS: 'GridPlus Hardware',
      BITBOX02: 'BitBox02 Hardware',
      IMKEY: 'imKey Hardware',
      KEYSTONE: 'QR Hardware Wallet Device',
    },
  },
}));

import {
  DEFAULT_TERMINAL_ALLOWLIST,
  terminalSigningService,
} from '@/background/service/terminalSigning';
import {
  addBlockedSpender,
  loadTerminalAllowlist,
} from '@/background/service/terminalSigning/allowlistStore';
import { getTerminalDisplayPayload } from '@/background/service/terminalSigning/displayPayloadStore';
import { createInternalSigningBridge } from '@/background/service/terminalSigning/internalSigningBridge';

const softwareAccount = {
  address: PERSONAL_ADDR,
  type: 'Simple Key Pair',
  brandName: 'Private Key',
};

const txAccount = {
  address: TX_SENDER,
  type: 'Simple Key Pair',
  brandName: 'Private Key',
};

function makeBridge(
  overrides: Partial<Parameters<typeof createInternalSigningBridge>[0]> = {}
) {
  return createInternalSigningBridge({
    service: terminalSigningService,
    isUnlocked: () => mockKeyrings.isUnlocked(),
    hasAccount: async () => true,
    isHardwareExecutionEnabled: () => false,
    resolveNetwork: () => ({
      supports1559: false,
      requestETHRpc: mockRpc,
      isBlocked: async () => false,
    }),
    recordTextHistory: (entry) => mockSignTextHistory.createHistory(entry),
    recordTxHistory: (entry) => mockTxHistory.addTx(entry),
    ...overrides,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockKeyrings.isUnlocked.mockReturnValue(true);
  terminalSigningService.resetForTesting();
});

describe('terminalSigning internalSigningBridge', () => {
  it('supports software accounts and gates hardware/watch accounts cleanly', () => {
    const bridge = makeBridge();
    expect(
      bridge.canUseInternalTerminalSigning({ type: 'Simple Key Pair' })
    ).toBe(true);
    expect(bridge.canUseInternalTerminalSigning({ type: 'HD Key Tree' })).toBe(
      true
    );
    expect(
      bridge.canUseInternalTerminalSigning({ type: 'Ledger Hardware' })
    ).toBe(false);
    expect(
      bridge.canUseInternalTerminalSigning({ type: 'Watch Address' })
    ).toBe(false);
  });

  it('routes internal Gas Account personal_sign through TerminalReview and records history', async () => {
    const bridge = makeBridge();
    const pendingPromise = bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: softwareAccount,
      chainId: 1,
      message: 'GasAccount login nonce 123',
    });

    await new Promise((r) => setTimeout(r, 0));
    const list = terminalSigningService.listRequests();
    expect(list).toHaveLength(1);
    const req = list[0];
    expect(req.scope).toBe('internal');
    expect(req.origin).toBe('rabby://terminal/gas-account');
    expect(req.status).toBe('awaitingApproval');
    expect(req.activeApproval?.approvalComponent).toBe('TerminalReview');
    expect(getTerminalDisplayPayload(req.requestId)).toEqual({
      kind: 'personal_sign',
      message: 'GasAccount login nonce 123',
    });

    expect(
      await terminalSigningService.decideApproval(
        req.activeApproval!,
        'confirm'
      )
    ).toBe(true);

    await expect(pendingPromise).resolves.toBe(SIGNED_PERSONAL);
    expect(mockKeyrings.signPersonalMessage).toHaveBeenCalledTimes(1);
    expect(mockSignTextHistory.createHistory).toHaveBeenCalledWith({
      address: PERSONAL_ADDR,
      origin: 'rabby://terminal/gas-account',
      text: 'GasAccount login nonce 123',
      type: 'personalSign',
    });
    expect(terminalSigningService.getRequest(req.requestId)?.status).toBe(
      'signed'
    );
  });

  it('routes internal Gas Account eth_sendTransaction through TerminalReview and broadcasts once', async () => {
    const bridge = makeBridge();
    const pendingPromise = bridge.requestInternalSendTransaction({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: txAccount,
      chainId: 1,
      tx: {
        from: TX_SENDER,
        to: '0x2222222222222222222222222222222222222222',
        value: '0xa',
        nonce: '0x1',
        gas: '0x5208',
        gasPrice: '0xc',
        chainId: 1,
      },
    });

    await new Promise((r) => setTimeout(r, 0));
    const req = terminalSigningService.listRequests()[0];
    expect(req.scope).toBe('internal');
    expect(req.origin).toBe('rabby://terminal/gas-account');
    expect(req.signingKind).toBe('eth_sendTransaction');
    expect(req.executionMode).toBe('live');

    expect(
      await terminalSigningService.decideApproval(
        req.activeApproval!,
        'confirm'
      )
    ).toBe(true);

    await expect(pendingPromise).resolves.toBe(TX_HASH);
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockTxHistory.addTx).toHaveBeenCalledTimes(1);
  });

  it('fails closed on user reject, wallet lock boundary, blocked target, or mismatched sender', async () => {
    const bridge = makeBridge();

    // 1. Reject
    const p1 = bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: softwareAccount,
      message: 'Reject me',
    });
    await new Promise((r) => setTimeout(r, 0));
    const r1 = terminalSigningService.listRequests()[0];
    await terminalSigningService.decideApproval(r1.activeApproval!, 'reject');
    await expect(p1).rejects.toThrow('rejected');
    expect(mockKeyrings.signPersonalMessage).not.toHaveBeenCalled();

    // 2. Session lock boundary expires pending internal request
    const p2 = bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: softwareAccount,
      message: 'Lock me',
    });
    await new Promise((r) => setTimeout(r, 0));
    terminalSigningService.onSessionBoundary({
      locked: true,
      accountRef: '',
      chainId: 0,
    });
    await expect(p2).rejects.toThrow('sessionChanged');

    // 3. Blocked contract target denied by policy before approval
    terminalSigningService.updateAllowlist(
      addBlockedSpender(
        terminalSigningService.getAllowlist(),
        '0x2222222222222222222222222222222222222222'
      )
    );
    await expect(
      bridge.requestInternalSendTransaction({
        moduleOrigin: 'rabby://terminal/gas-account',
        account: txAccount,
        chainId: 1,
        tx: {
          from: TX_SENDER,
          to: '0x2222222222222222222222222222222222222222',
          value: '0x0',
        },
      })
    ).rejects.toThrow('blocked');

    // 4. Mismatched tx.from rejected before submission
    await expect(
      bridge.requestInternalSendTransaction({
        moduleOrigin: 'rabby://terminal/gas-account',
        account: txAccount,
        chainId: 1,
        tx: {
          from: PERSONAL_ADDR,
          to: '0x3333333333333333333333333333333333333333',
          value: '0x0',
        },
      })
    ).rejects.toThrow('Transaction sender does not match signing account');
  });

  it('migrates legacy 3-module persisted allowlists to include rabby://terminal/gas-account', async () => {
    const legacy = {
      ...DEFAULT_TERMINAL_ALLOWLIST,
      policyVersion: 3,
      internalModules: [
        'rabby://terminal/perps',
        'rabby://terminal/trade',
        'rabby://terminal/deposit',
      ],
    };
    const loaded = await loadTerminalAllowlist({
      get: async () => ({ terminal_signing_allowlist_v1: legacy }),
      set: async () => undefined,
    });
    expect(loaded.internalModules).toContain('rabby://terminal/gas-account');
    expect(loaded.policyVersion).toBe(3);
  });
});
