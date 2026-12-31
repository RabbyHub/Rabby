/** @jest-environment node */
import * as scheduling from '@/background/service/terminalSigning/scheduler';
import { LegacyTransaction } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import { personalSign, recoverPersonalSignature } from '@metamask/eth-sig-util';

import { L2_DEPOSIT_ADDRESS_MAP } from '@/constant/gas-account';

const PRIVATE_KEY_HEX =
  '0x1111111111111111111111111111111111111111111111111111111111111111';
const GAS_ACCOUNT_ETH_DEPOSIT = L2_DEPOSIT_ADDRESS_MAP.ETH as `0x${string}`;
const SIGN_TX_SAMPLE = LegacyTransaction.fromTxData({
  to: GAS_ACCOUNT_ETH_DEPOSIT,
  value: 10,
  nonce: 1,
  gasLimit: 21000,
  gasPrice: 12,
}).addSignature(37n, 1n, 2n);

const DERIVED_PROBE = personalSign({
  privateKey: Buffer.from(PRIVATE_KEY_HEX.slice(2), 'hex'),
  data: 'probe',
});
const PERSONAL_ADDR = recoverPersonalSignature({
  data: 'probe',
  signature: DERIVED_PROBE,
}).toLowerCase();

const VALID_GAS_ACCOUNT_LOGIN_TEXT = `Gas Account wants you to sign in with your \naddress:${PERSONAL_ADDR}\nnonce:123`;
const SIGNED_PERSONAL = personalSign({
  privateKey: Buffer.from(PRIVATE_KEY_HEX.slice(2), 'hex'),
  data: VALID_GAS_ACCOUNT_LOGIN_TEXT,
});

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

describe('terminalSigning internalSigningBridge & moduleRegistry', () => {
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

  it('classifies allowlisted Gas Account login as low-risk eligible and silently signs', async () => {
    const bridge = makeBridge();
    const signature = await bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: softwareAccount,
      chainId: 1,
      message: VALID_GAS_ACCOUNT_LOGIN_TEXT,
    });

    expect(signature).toBe(SIGNED_PERSONAL);
    expect(mockKeyrings.signPersonalMessage).toHaveBeenCalledTimes(1);
    expect(mockSignTextHistory.createHistory).toHaveBeenCalledWith({
      address: PERSONAL_ADDR,
      origin: 'rabby://terminal/gas-account',
      text: VALID_GAS_ACCOUNT_LOGIN_TEXT,
      type: 'personalSign',
    });

    const list = terminalSigningService.listRequests();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      scope: 'internal',
      origin: 'rabby://terminal/gas-account',
      riskLevel: 'none',
      policyDecision: 'eligible',
      allowlistMatch: 'matched',
      policyReasons: ['moduleAllowed'],
      status: 'signed',
    });
    expect(getTerminalDisplayPayload(list[0].requestId)).toEqual({
      kind: 'personal_sign',
      message: VALID_GAS_ACCOUNT_LOGIN_TEXT,
    });
  });

  it('classifies allowlisted Gas Account deposit tx as low-risk eligible and silently broadcasts', async () => {
    const bridge = makeBridge();
    const hash = await bridge.requestInternalSendTransaction({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: txAccount,
      chainId: 1,
      tx: {
        from: TX_SENDER,
        to: GAS_ACCOUNT_ETH_DEPOSIT,
        value: '0xa',
        nonce: '0x1',
        gas: '0x5208',
        gasPrice: '0xc',
        chainId: 1,
      },
    });

    expect(hash).toBe(TX_HASH);
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockTxHistory.addTx).toHaveBeenCalledTimes(1);
    expect(terminalSigningService.listRequests()[0]).toMatchObject({
      scope: 'internal',
      origin: 'rabby://terminal/gas-account',
      signingKind: 'eth_sendTransaction',
      riskLevel: 'none',
      policyDecision: 'eligible',
      allowlistMatch: 'matched',
      policyReasons: ['moduleAllowed'],
      status: 'signed',
    });
  });

  it('denies undeclared signing kinds and non-login sign texts on rabby://terminal/gas-account', async () => {
    const bridge = makeBridge();

    // 1. Gas Account only declares personal_sign & eth_sendTransaction -> eth_signTypedData_v4 denied
    const typedDataJson = JSON.stringify({
      types: {
        EIP712Domain: [{ name: 'name', type: 'string' }],
        Permit: [{ name: 'spender', type: 'address' }],
      },
      primaryType: 'Permit',
      domain: { name: 'USDC', chainId: 1 },
      message: { spender: '0x2222222222222222222222222222222222222222' },
    });
    await expect(
      bridge.requestInternalTypedDataV4({
        moduleOrigin: 'rabby://terminal/gas-account',
        account: softwareAccount,
        chainId: 1,
        typedDataJson,
      })
    ).rejects.toThrow('blocked (moduleCapabilityExceeded)');
    expect(terminalSigningService.listRequests()[0]).toMatchObject({
      status: 'blocked',
      riskLevel: 'critical',
      policyReasons: ['moduleCapabilityExceeded'],
    });

    // 2. Arbitrary personal_sign text (e.g. Safe hash or wrong address) denied by Gas Account allowlist
    await expect(
      bridge.requestInternalPersonalSign({
        moduleOrigin: 'rabby://terminal/gas-account',
        account: softwareAccount,
        chainId: 1,
        message: 'Arbitrary message not from Gas Account login',
      })
    ).rejects.toThrow('blocked');
    expect(terminalSigningService.listRequests()[1]).toMatchObject({
      status: 'blocked',
      riskLevel: 'critical',
      policyReasons: ['invalidGasAccountSignText'],
    });
    expect(mockKeyrings.signPersonalMessage).not.toHaveBeenCalled();
    expect(mockKeyrings.signTypedMessage).not.toHaveBeenCalled();
  });

  it('escalates non-allowlisted internal modules and high-risk approveAgent to manual TerminalReview', async () => {
    const bridge = makeBridge();

    // 1. Placeholder module without matchAllowlist never silently executes
    const pReview = bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/deposit',
      account: softwareAccount,
      chainId: 1,
      message: 'Unallowlisted internal sign',
      silent: true,
    });
    await new Promise((r) => setTimeout(r, 0));
    const reviewReq = terminalSigningService.listRequests()[0];
    expect(reviewReq.status).toBe('awaitingApproval');
    expect(reviewReq.riskLevel).toBe('medium');
    expect(reviewReq.activeApproval?.approvalComponent).toBe('TerminalReview');
    await terminalSigningService.decideApproval(
      reviewReq.activeApproval!,
      'reject'
    );
    await expect(pReview).rejects.toThrow('rejected');

    // 2. High-risk approve_agent always requires TerminalReview
    const approveAgentJson = JSON.stringify({
      types: {
        EIP712Domain: [{ name: 'name', type: 'string' }],
        ApproveAgent: [{ name: 'agentAddress', type: 'address' }],
      },
      primaryType: 'ApproveAgent',
      domain: { name: 'Hyperliquid', chainId: 1 },
      message: {
        action: 'approve_agent',
        agentAddress: '0x3333333333333333333333333333333333333333',
      },
    });
    const pendingAgent = bridge.requestInternalTypedDataV4({
      moduleOrigin: 'rabby://terminal/deposit',
      account: softwareAccount,
      chainId: 1,
      typedDataJson: approveAgentJson,
      silent: true,
    });
    await new Promise((r) => setTimeout(r, 0));
    const agentReq = terminalSigningService.listRequests()[1];
    expect(agentReq.status).toBe('awaitingApproval');
    expect(agentReq.riskLevel).toBe('high');
    expect(agentReq.activeApproval?.approvalComponent).toBe('TerminalReview');
    expect(mockKeyrings.signTypedMessage).not.toHaveBeenCalled();
    await terminalSigningService.decideApproval(
      agentReq.activeApproval!,
      'reject'
    );
    await expect(pendingAgent).rejects.toThrow('rejected');
  });

  it('respects silent: false, lock boundaries, blocked addresses, and mismatched tx.from', async () => {
    const bridge = makeBridge();

    // 1. Explicit silent: false forces TerminalReview even for allowlisted Gas Account login
    const p1 = bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: softwareAccount,
      message: VALID_GAS_ACCOUNT_LOGIN_TEXT,
      silent: false,
    });
    await new Promise((r) => setTimeout(r, 0));
    const r1 = terminalSigningService.listRequests()[0];
    expect(r1.status).toBe('awaitingApproval');
    expect(r1.activeApproval?.approvalComponent).toBe('TerminalReview');
    await terminalSigningService.decideApproval(r1.activeApproval!, 'reject');
    await expect(p1).rejects.toThrow('rejected');

    // 2. Session lock boundary expires pending internal request
    const p2 = bridge.requestInternalPersonalSign({
      moduleOrigin: 'rabby://terminal/gas-account',
      account: softwareAccount,
      message: VALID_GAS_ACCOUNT_LOGIN_TEXT,
      silent: false,
    });
    await new Promise((r) => setTimeout(r, 0));
    terminalSigningService.onSessionBoundary({
      locked: true,
      accountRef: '',
      chainId: 0,
    });
    await expect(p2).rejects.toThrow('sessionChanged');

    // 3. Blocked target overrides module allowlist and denies BEFORE silent sign
    terminalSigningService.updateAllowlist(
      addBlockedSpender(
        terminalSigningService.getAllowlist(),
        GAS_ACCOUNT_ETH_DEPOSIT
      )
    );
    await expect(
      bridge.requestInternalSendTransaction({
        moduleOrigin: 'rabby://terminal/gas-account',
        account: txAccount,
        chainId: 1,
        tx: {
          from: TX_SENDER,
          to: GAS_ACCOUNT_ETH_DEPOSIT,
          value: '0x1',
        },
      })
    ).rejects.toThrow('blocked');
    expect(mockKeyrings.signTransaction).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();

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
    expect(loaded.policyVersion).toBe(6);
  });
});

it('does not replace the external session or consume a pending review during internal login', async () => {
  terminalSigningService.onSessionBoundary({
    locked: false,
    accountRef: 'account-1',
    chainId: 10,
  });
  const review = terminalSigningService.submitRequest({
    origin: 'https://app.example',
    scope: 'external',
    operation: 'signTypedData',
    accountRef: 'account-1',
    chainId: 10,
    signerKind: 'software',
    approvalComponent: 'TerminalReview',
    summary: { title: 'Review' },
  });
  expect(review.activeApproval).toBeDefined();
  await makeBridge().requestInternalPersonalSign({
    moduleOrigin: 'rabby://terminal/gas-account',
    account: softwareAccount,
    chainId: 1,
    message: VALID_GAS_ACCOUNT_LOGIN_TEXT,
  });
  expect(
    terminalSigningService.getRequest(review.requestId)?.activeApproval
  ).toEqual(review.activeApproval);
  expect(
    await terminalSigningService.decideApproval(
      review.activeApproval!,
      'reject'
    )
  ).toBe(true);
});

it('can restore conservative admission without wiping pending reviews', async () => {
  const review = terminalSigningService.submitRequest({
    origin: 'https://app.example',
    scope: 'external',
    operation: 'signTypedData',
    accountRef: 'account-1',
    chainId: 1,
    signerKind: 'software',
    approvalComponent: 'TerminalReview',
    summary: { title: 'Review' },
  });
  const mode = jest
    .spyOn(scheduling, 'allowConcurrentReviews')
    .mockReturnValue(false);
  try {
    await expect(
      makeBridge().requestInternalPersonalSign({
        moduleOrigin: 'rabby://terminal/gas-account',
        account: softwareAccount,
        chainId: 1,
        message: VALID_GAS_ACCOUNT_LOGIN_TEXT,
      })
    ).rejects.toThrow(scheduling.SigningBusy);
    expect(
      terminalSigningService.getRequest(review.requestId)?.activeApproval
    ).toEqual(review.activeApproval);
  } finally {
    mode.mockRestore();
  }
});
