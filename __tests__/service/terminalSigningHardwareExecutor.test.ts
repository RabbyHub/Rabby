/** @jest-environment node */
// Use Node's byte arrays for signature recovery. The real keyring constants
// also read the extension origin at module initialization.
Object.defineProperty(globalThis, 'location', {
  value: { origin: 'chrome-extension://test' },
  configurable: true,
});

import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import { KEYRING_CLASS } from 'consts';
import {
  createHardwareTerminalExecutor,
  HardwareSigningPayload,
  SUPPORTED_HARDWARE_KEYRINGS,
} from '@/background/service/terminalSigning/hardwareExecutor';
import { TerminalSigningService } from '@/background/service/terminalSigning/service';
import type { TerminalSigningRequestView } from '@/background/service/terminalSigning/types';

// Recover the expected address from fixed signature components. No wallet or keys.
const signature = '0x' + '1'.padStart(64, '0') + '2'.padStart(64, '0') + '1c';
const account = recoverPersonalSignature({ data: '0x6869', signature });
const contract = `0x${'aa'.repeat(20)}` as const;
const txHash = '0x' + 'ab'.repeat(32);
const hardware = KEYRING_CLASS.HARDWARE;
const personal = {
  signingKind: 'personal_sign',
  payload: { chainId: 1, message: 'hi' },
} as const;
const data = {
  types: {
    EIP712Domain: [
      { name: 'name', type: 'string' },
      { name: 'chainId', type: 'uint256' },
      { name: 'verifyingContract', type: 'address' },
    ],
    Login: [{ name: 'challenge', type: 'string' }],
  },
  primaryType: 'Login' as const,
  domain: { name: 'Example', chainId: 1, verifyingContract: contract },
  message: { challenge: 'sign in' },
};
const typedAccount = recoverTypedSignature({
  data,
  signature,
  version: SignTypedDataVersion.V4,
});
const typedV3Account = recoverTypedSignature({
  data,
  signature,
  version: SignTypedDataVersion.V3,
});
const typedV3 = {
  signingKind: 'eth_signTypedData_v3',
  payload: {
    chainId: 1,
    primaryType: data.primaryType,
    domainName: data.domain.name,
    verifyingContract: contract,
    messageSummary: JSON.stringify(data.message),
  },
} as const;
const typed = {
  signingKind: 'eth_signTypedData_v4',
  payload: {
    chainId: 1,
    primaryType: data.primaryType,
    domainName: data.domain.name,
    verifyingContract: contract,
    messageSummary: JSON.stringify(data.message),
  },
} as const;
const tx = {
  signingKind: 'eth_sendTransaction',
  payload: {
    chainId: 1,
    to: contract,
    value: '123',
    data: '0xabcd',
    nonce: 2,
    maxFeePerGas: '50',
  },
} as const;

function setup(
  input:
    | typeof personal
    | typeof typedV3
    | typeof typed
    | typeof tx
    | {
        readonly signingKind: 'eth_signTypedData_v4';
        readonly payload: {
          readonly chainId: number;
          readonly primaryType: string;
          readonly domainName: string;
          readonly verifyingContract: string;
          readonly messageSummary: string;
        };
      } = personal,
  accountRef: string = account,
  keyringType = hardware.LEDGER,
  requestExtra: Record<string, unknown> = {},
  typedDataOverride?: unknown
) {
  const device = {
    type: keyringType,
    signPersonalMessage: jest.fn().mockResolvedValue(signature),
    signTypedData: jest.fn().mockResolvedValue(signature),
    signAndBroadcastTransaction: jest.fn().mockResolvedValue(txHash),
    cancel: jest.fn(),
  };
  const isUnlocked = jest.fn(() => true);
  const getKeyringForAccount = jest.fn().mockResolvedValue(device);
  const onVerifiedResult = jest.fn();
  const resolvePayload = jest.fn((id: string):
    | HardwareSigningPayload
    | undefined =>
    service.getRequest(id)?.status === 'signing' ? record : undefined
  );
  const executor = createHardwareTerminalExecutor({
    isUnlocked,
    getKeyringForAccount,
    resolvePayload,
    onVerifiedResult,
  });
  const service: TerminalSigningService = new TerminalSigningService(executor);
  const session = { accountRef, chainId: 1, locked: false };
  service.onSessionBoundary(session);
  const request = service.submitRequest({
    ...input,
    accountRef,
    chainId: 1,
    origin: 'https://example.org',
    scope: 'external',
    approvalComponent: 'TerminalReview',
    signerKind: 'hardware',
    ...requestExtra,
  });
  const { requestId, revision } = request;
  const record = ({
    accountRef,
    requestId,
    revision,
    keyringType,
    ...(input.signingKind === 'eth_signTypedData_v4' ||
    input.signingKind === 'eth_signTypedData_v3'
      ? {
          ...input,
          typedDataJson: JSON.stringify(typedDataOverride ?? data),
        }
      : input),
  } as unknown) as HardwareSigningPayload;
  const confirm = () =>
    service.decideApproval(request.activeApproval!, 'confirm');
  const read = () => service.getRequest(requestId)!;
  return {
    executor,
    service,
    device,
    isUnlocked,
    getKeyringForAccount,
    onVerifiedResult,
    resolvePayload,
    request,
    record,
    confirm,
    read,
    session,
  };
}

describe('terminal hardware signing', () => {
  it.each([
    hardware.LEDGER,
    hardware.TREZOR,
    hardware.ONEKEY,
    hardware.GRIDPLUS,
    hardware.BITBOX02,
    hardware.IMKEY,
    hardware.KEYSTONE,
    hardware.NGRAVEZERO,
  ])('verifies a personal signature from %s exactly once', async (type) => {
    expect(SUPPORTED_HARDWARE_KEYRINGS).toContain(type);
    const test = setup(personal, account, type);
    expect(await test.confirm()).toBe(true);
    expect(await test.confirm()).toBe(false);
    expect(test.read().status).toBe('signed');
    expect(test.getKeyringForAccount).toHaveBeenCalledWith(
      account,
      type,
      expect.any(AbortSignal)
    );
    expect(test.device.signPersonalMessage).toHaveBeenCalledTimes(1);
    expect(test.device.signPersonalMessage).toHaveBeenCalledWith(
      account,
      '0x6869',
      test.getKeyringForAccount.mock.calls[0][2]
    );
    expect(test.onVerifiedResult).toHaveBeenCalledWith({ signature });
  });

  it.each([
    KEYRING_CLASS.PRIVATE_KEY,
    KEYRING_CLASS.MNEMONIC,
    KEYRING_CLASS.WATCH,
    KEYRING_CLASS.WALLETCONNECT,
    'Unknown',
  ])('never looks up %s', async (type) => {
    const test = setup(personal, account, type);
    expect(await test.confirm()).toBe(false);
    expect(test.getKeyringForAccount).not.toHaveBeenCalled();
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it('sends the complete typed data with V4 and recovers the reviewed account', async () => {
    const test = setup(typed, typedAccount);
    expect(await test.confirm()).toBe(true);
    expect(test.device.signTypedData).toHaveBeenCalledWith(
      typedAccount,
      data,
      'V4',
      expect.any(AbortSignal)
    );
    expect(test.onVerifiedResult).toHaveBeenCalledWith({ signature });
    expect(test.read().status).toBe('signed');
  });

  it('sends only the reviewed transaction and stages its hash', async () => {
    const test = setup(tx);
    expect(await test.confirm()).toBe(true);
    expect(test.device.signAndBroadcastTransaction).toHaveBeenCalledWith(
      account,
      tx.payload,
      expect.any(AbortSignal)
    );
    expect(test.onVerifiedResult).toHaveBeenCalledWith({ txHash });
    expect(test.read().status).toBe('signed');
  });

  it.each([
    '0x1234',
    txHash + '00',
    txHash.slice(2),
    '0x' + 'g'.repeat(64),
    undefined,
    { txHash, error: 'timeout' },
  ])('discards invalid or ambiguous broadcast result %p', async (result) => {
    const test = setup(tx);
    test.device.signAndBroadcastTransaction.mockResolvedValue(result);
    expect(await test.confirm()).toBe(false);
    expect(test.device.signAndBroadcastTransaction).toHaveBeenCalledTimes(1);
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it('accepts a confirmed refusal only without a conflicting result', async () => {
    const rejection = { code: 'DEVICE_REJECTED', confirmedNotExecuted: true };
    const refused = setup();
    refused.device.signPersonalMessage.mockResolvedValue(rejection);
    expect(await refused.confirm()).toBe(true);
    expect(refused.read().status).toBe('rejected');
    const ambiguous = setup();
    ambiguous.device.signPersonalMessage.mockResolvedValue({
      ...rejection,
      signature,
    });
    expect(await ambiguous.confirm()).toBe(false);
    expect(ambiguous.read().status).toBe('uncertain');
    expect(ambiguous.onVerifiedResult).not.toHaveBeenCalled();
  });

  it.each([
    { code: 4001 },
    { code: 'DEVICE_REJECTED', confirmedNotExecuted: true },
    { code: 'Failure_ActionCancelled' },
    { _tag: 'RefusedByUserDAError' },
    new Error('Action cancelled by user'),
  ])('settles explicit device refusal %p as rejected', async (error) => {
    const test = setup();
    test.device.signPersonalMessage.mockRejectedValue(error);
    expect(await test.confirm()).toBe(true);
    expect(test.read()).toMatchObject({
      status: 'rejected',
      outcomeReason: 'deviceRejected',
    });
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it.each([
    new Error('timeout'),
    new Error('transport aborted'),
    { code: 'DEVICE_REJECTED' },
    { code: 4001, confirmedNotExecuted: false },
    { code: 'TIMEOUT', _tag: 'RefusedByUserDAError' },
    { statusCode: 0x6985 },
    undefined,
  ])(
    'leaves ambiguous transport failure %p uncertain without retry',
    async (error) => {
      const test = setup(tx);
      test.device.signAndBroadcastTransaction.mockRejectedValue(error);
      expect(await test.confirm()).toBe(false);
      expect(test.read()).toMatchObject({
        status: 'uncertain',
        outcomeReason: 'unknownResult',
      });
      expect(test.device.signAndBroadcastTransaction).toHaveBeenCalledTimes(1);
      expect(test.device.signPersonalMessage).not.toHaveBeenCalled();
      expect(test.device.signTypedData).not.toHaveBeenCalled();
      expect(test.onVerifiedResult).not.toHaveBeenCalled();
    }
  );

  it.each([
    { signerKind: 'software' },
    { scope: 'internal' },
    { status: 'queued' },
    { policyDecision: 'deny' },
    { operation: 'eth_sendTransaction' },
    { action: 'approve_agent' },
    { signingKind: 'eth_signTypedData_v4' },
    { chainId: 2 },
    { summary: { title: 'Other' } },
  ] as Partial<TerminalSigningRequestView>[])(
    'blocks invalid request %p',
    async (overrides) => {
      const test = setup();
      test.resolvePayload.mockReturnValue(test.record);
      expect(
        await test.executor.execute({
          ...test.request,
          status: 'signing',
          activeApproval: undefined,
          ...overrides,
        })
      ).toBe('uncertain');
      expect(test.getKeyringForAccount).not.toHaveBeenCalled();
    }
  );

  it.each([
    { requestId: 'other' },
    { revision: 2 },
    { accountRef: contract },
    { payload: { chainId: 1, message: 'different' } },
    { extra: true },
  ])('blocks mismatched binding %p before device lookup', async (overrides) => {
    const test = setup();
    Object.assign(test.record, overrides);
    expect(await test.confirm()).toBe(false);
    expect(test.getKeyringForAccount).not.toHaveBeenCalled();
  });

  it.each([
    { ...data, domain: { ...data.domain, chainId: 10 } },
    { ...data, message: { challenge: 'different' } },
    { ...data, types: { ...data.types, Login: [] } },
    { ...data, types: { ...data.types, string: [] } },
  ])(
    'rejects typed data that diverges from review or encoding',
    async (changed) => {
      const test = setup(typed, typedAccount);
      Object.assign(test.record, { typedDataJson: JSON.stringify(changed) });
      expect(await test.confirm()).toBe(false);
      expect(test.getKeyringForAccount).not.toHaveBeenCalled();
    }
  );

  it.each([personal, typed])(
    'discards a valid signature by another account for $signingKind',
    async (input) => {
      const test = setup(input, contract);
      expect(await test.confirm()).toBe(false);
      expect(test.read().status).toBe('uncertain');
      expect(test.onVerifiedResult).not.toHaveBeenCalled();
    }
  );

  it('does not let SDK mutation change the typed message used for recovery', async () => {
    const changed = { ...data, message: { challenge: 'different' } };
    const from = recoverTypedSignature({
      data: changed,
      signature,
      version: SignTypedDataVersion.V4,
    });
    const test = setup(typed, from);
    test.device.signTypedData.mockImplementation(async (_, input) => {
      input.message = changed.message;
      return signature;
    });
    expect(await test.confirm()).toBe(false);
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it('stops if lookup returns another hardware keyring', async () => {
    const test = setup();
    test.device.type = hardware.ONEKEY;
    expect(await test.confirm()).toBe(false);
    expect(test.device.signPersonalMessage).not.toHaveBeenCalled();
  });

  it('never prompts a device if the binding expires during lookup', async () => {
    const test = setup();
    test.getKeyringForAccount.mockImplementation(async () => {
      test.resolvePayload.mockReturnValue(undefined);
      return test.device;
    });
    expect(await test.confirm()).toBe(false);
    expect(test.device.signPersonalMessage).not.toHaveBeenCalled();
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it('discards a transaction hash returned in the same turn as cancellation', async () => {
    const test = setup(tx);
    test.device.signAndBroadcastTransaction.mockImplementation(async () => {
      test.executor.cancelPending();
      return txHash;
    });
    expect(await test.confirm()).toBe(false);
    expect(test.device.cancel).toHaveBeenCalledTimes(1);
    expect(test.read().status).toBe('uncertain');
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it('aborts a pending lookup before the device can be used', async () => {
    const test = setup();
    let finish!: (device: typeof test.device) => void;
    test.getKeyringForAccount.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const result = test.confirm();
    test.executor.cancelPending();
    expect(test.getKeyringForAccount.mock.calls[0][2].aborted).toBe(true);
    expect(await result).toBe(false);
    finish(test.device);
    await Promise.resolve();
    expect(test.device.signPersonalMessage).not.toHaveBeenCalled();
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it.each(['cancel', 'cancelPendingWork'])(
    'seals in-flight signing via %s even if cleanup fails',
    async (method) => {
      const test = setup();
      const cancel = jest.fn().mockRejectedValue(new Error('disconnected'));
      Object.assign(test.device, { [method]: cancel });
      let finish!: (value: string) => void;
      const started = new Promise<AbortSignal>((resolve) => {
        test.device.signPersonalMessage.mockImplementation((_, __, signal) => {
          resolve(signal);
          return new Promise((done) => {
            finish = done;
          });
        });
      });
      const result = test.confirm();
      const signal = await started;
      test.service.onSessionBoundary({ ...test.session, locked: true });
      test.executor.cancelPending();
      test.executor.cancelPending();
      expect(signal.aborted).toBe(true);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(await result).toBe(false);
      finish(signature);
      await Promise.resolve();
      expect(test.read().status).toBe('sealed');
      expect(test.onVerifiedResult).not.toHaveBeenCalled();
    }
  );

  it('treats real Ledger DMK EthAppCommandError 0x6985 as retryable device_rejected without ending the request', async () => {
    const test = setup(tx);
    test.device.signAndBroadcastTransaction.mockRejectedValueOnce(
      new Error('EthAppCommandError Condition not satisfied 6985 0x6985')
    );
    expect(await test.confirm()).toBe(false);
    expect(test.read()).toMatchObject({
      status: 'awaitingApproval',
      hardwareErrorCode: 'device_rejected',
    });
    expect(test.read().activeApproval?.approvalId).toBeTruthy();
    expect(test.onVerifiedResult).not.toHaveBeenCalled();
  });

  it.each(['lock', 'replace'])(
    'discards results after %s even without explicit abort',
    async (change) => {
      const test = setup();
      test.device.signPersonalMessage.mockImplementation(async () => {
        if (change === 'lock') test.isUnlocked.mockReturnValue(false);
        else test.resolvePayload.mockReturnValue({ ...test.record });
        return signature;
      });
      expect(await test.confirm()).toBe(false);
      expect(test.onVerifiedResult).not.toHaveBeenCalled();
    }
  );

  it('signs eth_signTypedData_v3 on supported hardware devices and fails closed on Ledger/BitBox02', async () => {
    const ok = setup(typedV3, typedV3Account, hardware.TREZOR);
    expect(await ok.confirm()).toBe(true);
    expect(ok.read().status).toBe('signed');
    expect(ok.device.signTypedData).toHaveBeenCalledWith(
      typedV3Account,
      data,
      SignTypedDataVersion.V3,
      expect.any(AbortSignal)
    );
    expect(ok.onVerifiedResult).toHaveBeenCalledWith({ signature });

    for (const unsupported of [hardware.LEDGER, hardware.BITBOX02]) {
      const blocked = setup(typedV3, typedV3Account, unsupported);
      expect(await blocked.confirm()).toBe(false);
      expect(blocked.read().status).toBe('uncertain');
      expect(blocked.device.signTypedData).not.toHaveBeenCalled();
      expect(blocked.onVerifiedResult).not.toHaveBeenCalled();
    }
  });

  it('signs an explicitly reviewed high-risk external approveAgent V4 request on hardware and blocks smuggled grants', async () => {
    const agentData = {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        ApproveAgent: [{ name: 'agent', type: 'address' }],
      },
      primaryType: 'ApproveAgent' as const,
      domain: { name: 'Exchange', chainId: 1, verifyingContract: contract },
      message: { agent: contract },
    };
    const agentAccount = recoverTypedSignature({
      data: agentData,
      signature,
      version: SignTypedDataVersion.V4,
    });
    const agentInput = {
      signingKind: 'eth_signTypedData_v4',
      payload: {
        chainId: 1,
        primaryType: 'ApproveAgent',
        domainName: 'Exchange',
        verifyingContract: contract,
        messageSummary: JSON.stringify(agentData.message),
      },
    } as const;

    const ok = setup(
      agentInput,
      agentAccount,
      hardware.LEDGER,
      { action: 'approveAgent' },
      agentData
    );
    expect(ok.read()).toMatchObject({
      riskLevel: 'high',
      policyDecision: 'review',
      policyReasons: ['agentGrant'],
    });
    expect(await ok.confirm()).toBe(true);
    expect(ok.read().status).toBe('signed');
    expect(ok.onVerifiedResult).toHaveBeenCalledWith({ signature });

    // Unflagged generic V4 smuggling ApproveAgent must stay blocked fail-closed.
    const smuggled = setup(
      agentInput,
      agentAccount,
      hardware.LEDGER,
      {},
      agentData
    );
    expect(await smuggled.confirm()).toBe(false);
    expect(smuggled.device.signTypedData).not.toHaveBeenCalled();
  });
});
