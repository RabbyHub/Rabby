/** @jest-environment node */
import { FeeMarketEIP1559Transaction } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import {
  address,
  expectNoSigning,
  mockKeyrings,
  mockRpc,
  personal,
  service,
  signature,
  start,
  typed,
  typedAddress,
} from './terminalSigningE2EHarness';
import { SUPPORTED_HARDWARE_KEYRINGS } from '@/background/service/terminalSigning/hardwareExecutor';
import { setTerminalHardwareExecutionEnabledForTesting } from '@/background/service/terminalSigning/popupHandoffBridge';
import {
  getTerminalQRSigningRequest,
  submitTerminalQRSignature,
} from '@/background/service/terminalSigning/qrSession';
import { consumeTerminalSignedReceipt } from '@/background/service/terminalSigning/signedReceiptVault';

beforeAll(() => {
  setTerminalHardwareExecutionEnabledForTesting(true);
});

afterAll(() => {
  setTerminalHardwareExecutionEnabledForTesting(true);
});

const typedRequest = {
  method: 'eth_signTypedData_v4',
  params: [typedAddress, JSON.stringify(typed)],
};
const tx = FeeMarketEIP1559Transaction.fromTxData({
  chainId: 1,
  to: address as `0x${string}`,
  value: 10,
  nonce: 5,
  gasLimit: 21000,
  maxFeePerGas: 102,
  maxPriorityFeePerGas: 2,
});
const signed = tx.addSignature(1n, 1n, 2n);
const from = signed.getSenderAddress().toString();
const hash = bytesToHex(signed.hash());
const transaction = {
  method: 'eth_sendTransaction',
  params: [
    {
      from,
      to: address,
      chainId: 1,
      value: '0xa',
      nonce: 5,
      gas: '0x5208',
      type: 2,
      maxFeePerGas: '0x66',
      maxPriorityFeePerGas: '0x2',
    },
  ],
};

async function open(
  data: typeof personal | typeof transaction,
  signer: string,
  type = SUPPORTED_HARDWARE_KEYRINGS[0]
) {
  const device = { type, cancelPendingWork: jest.fn() };
  mockKeyrings.getKeyringForAccount.mockResolvedValueOnce(device);
  const { claim, response, receipt } = await start(data, {
    type,
    address: signer,
    brandName: type,
  });
  const ref = claim();
  expect(service.getRequest(receipt.requestId)).toMatchObject({
    signerKind: 'hardware',
    executionMode: 'live',
  });
  return {
    device,
    response,
    receipt,
    confirm: () => service.decideApproval(ref, 'confirm'),
  };
}

describe.each(SUPPORTED_HARDWARE_KEYRINGS)('%s', (type) => {
  it.each([personal, typedRequest, transaction])(
    'returns one verified $method receipt',
    async (data) => {
      const isTx = data === transaction;
      const signer = isTx ? from : data === personal ? address : typedAddress;
      if (isTx) {
        mockKeyrings.signTransaction.mockResolvedValueOnce(signed);
        mockRpc.mockResolvedValueOnce(hash);
      }
      const { device, confirm, response, receipt } = await open(
        data,
        signer,
        type
      );
      expect(await confirm()).toBe(true);
      expect(await confirm()).toBe(false);
      await expect(response).resolves.toBe(isTx ? hash : signature);
      expect(mockKeyrings.getKeyringForAccount).toHaveBeenCalledWith(
        signer,
        type
      );
      expect(mockKeyrings.getKeyringForAccount).toHaveBeenCalledTimes(1);
      expect(service.getRequest(receipt.requestId)?.status).toBe('signed');
      expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
      expect(mockRpc).toHaveBeenCalledTimes(isTx ? 1 : 0);
      if (isTx) {
        expect(mockKeyrings.signTransaction).toHaveBeenCalledWith(
          device,
          expect.objectContaining({ type: 2 }),
          from
        );
        expect(mockRpc).toHaveBeenCalledWith(
          'https://rpc.example.org',
          'eth_sendRawTransaction',
          [bytesToHex(signed.serialize())]
        );
      } else if (data === personal) {
        expect(mockKeyrings.signPersonalMessage).toHaveBeenCalledWith(device, {
          from: address,
          data: '0x6869',
        });
      } else {
        expect(mockKeyrings.signTypedMessage).toHaveBeenCalledWith(
          device,
          { from: typedAddress, data: typed },
          { version: 'V4' }
        );
      }
      expect(
        mockKeyrings.signTransaction.mock.calls.length +
          mockKeyrings.signPersonalMessage.mock.calls.length +
          mockKeyrings.signTypedMessage.mock.calls.length
      ).toBe(1);
    }
  );
});

it.each([
  ['device', 'rejected', 'deviceRejected'],
  ['transport', 'uncertain', 'unknownResult'],
  ['broadcast', 'uncertain', 'unknownResult'],
  ['wrong hash', 'uncertain', 'unknownResult'],
  ['wrong sender', 'uncertain', 'unknownResult'],
])(
  'withholds the receipt on %s failure',
  async (failure, status, outcomeReason) => {
    const broadcast = failure === 'broadcast' || failure === 'wrong hash';
    if (broadcast) {
      mockKeyrings.signTransaction.mockResolvedValueOnce(signed);
      if (failure === 'broadcast')
        mockRpc.mockRejectedValueOnce({ code: 4001 });
      else mockRpc.mockResolvedValueOnce('0x' + 'ff'.repeat(32));
    } else if (failure === 'wrong sender') {
      mockKeyrings.signTransaction.mockResolvedValueOnce(
        tx.addSignature(0n, 1n, 2n)
      );
    } else {
      mockKeyrings.signTransaction.mockRejectedValueOnce(
        failure === 'device' ? { code: 4001 } : new Error('disconnected')
      );
    }
    const { confirm, response, receipt } = await open(transaction, from);
    await confirm();
    await expect(response).rejects.toMatchObject({ code: 4001 });
    expect(service.getRequest(receipt.requestId)).toMatchObject({
      status,
      outcomeReason,
    });
    expect(await confirm()).toBe(false);
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(broadcast ? 1 : 0);
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  }
);

it.each(['lock', 'unlock', 'switchAccount', 'switchChain'])(
  'cancels on %s before a late signed transaction can escape',
  async (boundary) => {
    let finish!: (value: typeof signed) => void;
    const late = new Promise<typeof signed>((resolve) => {
      finish = resolve;
    });
    const started = new Promise<void>((resolve) => {
      mockKeyrings.signTransaction.mockImplementationOnce(() => {
        resolve();
        return late;
      });
    });
    const { device, confirm, response, receipt } = await open(
      transaction,
      from
    );
    const decision = confirm();
    await started;
    service.onSessionBoundary({
      locked: boundary === 'lock',
      accountRef: boundary === 'switchAccount' ? address : from,
      chainId: boundary === 'switchChain' ? 10 : 1,
    });
    expect(device.cancelPendingWork).toHaveBeenCalledTimes(1);
    await expect(response).rejects.toMatchObject({ code: 4001 });
    expect(await decision).toBe(false);
    finish(signed);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(service.getRequest(receipt.requestId)).toMatchObject({
      status: 'sealed',
      outcomeReason: 'sessionChanged',
    });
    expect(mockRpc).not.toHaveBeenCalled();
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  }
);

it('drops a late broadcast response without cancelling unrelated device work', async () => {
  let finish!: (hash: string) => void;
  const late = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const started = new Promise<void>((resolve) => {
    mockRpc.mockImplementationOnce(() => {
      resolve();
      return late;
    });
  });
  mockKeyrings.signTransaction.mockResolvedValueOnce(signed);
  const { device, confirm, receipt, response } = await open(transaction, from);
  const decision = confirm();
  await started;
  service.onSessionBoundary({ locked: true, accountRef: from, chainId: 1 });
  await expect(response).rejects.toMatchObject({ code: 4001 });
  expect(await decision).toBe(false);
  finish(hash);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(device.cancelPendingWork).not.toHaveBeenCalled();
  expect(mockRpc).toHaveBeenCalledTimes(1);
  expect(service.getRequest(receipt.requestId)?.status).toBe('sealed');
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it.each(['personal-message', 'matched-transaction'])(
  'keeps a claimed hardware fixture %s on dryRun',
  async (fixture) => {
    const source = service.submitFixture(fixture, {
      signerKind: 'hardware',
      approvalComponent: 'DappPopup',
      accountRef: address,
    });
    const token = service.beginHandoff(
      source.requestId,
      source.activeApproval!
    )!;
    const claim = service.claimHandoff(token.handoffId)!;
    expect(claim.executionMode).toBe('dryRun');
    await service.decideApproval(claim.activeApproval!, 'confirm');
    expect(service.getRequest(source.requestId)).toMatchObject({
      status: 'unavailable',
      outcomeReason: 'dryRun',
    });
    expectNoSigning();
    expect(mockRpc).not.toHaveBeenCalled();
  }
);

it('re-arms awaitingApproval with fresh approvalId on definite pre-sign Ledger lock error and succeeds on retry', async () => {
  const stages: Array<string | undefined> = [];
  const unsubscribe = service.subscribe(() => {
    const req = service.listRequests()[0];
    if (req?.status === 'signing') stages.push(req.hardwareStage);
  });
  try {
    const ledgerType = SUPPORTED_HARDWARE_KEYRINGS[0];
    const device = { type: ledgerType, cleanUp: jest.fn() };
    mockKeyrings.getKeyringForAccount
      .mockResolvedValueOnce(device)
      .mockResolvedValueOnce(device);
    mockKeyrings.signTransaction
      .mockRejectedValueOnce(
        new Error('DeviceLockedError (0x5515)\nunlock device')
      )
      .mockResolvedValueOnce(signed);
    mockRpc.mockResolvedValueOnce(hash);
    const { claim, response, receipt } = await start(transaction, {
      type: ledgerType,
      address: from,
      brandName: 'Ledger',
    });
    const firstRef = claim();
    expect(service.getRequest(receipt.requestId)?.hardwareDevice).toEqual({
      keyringType: ledgerType,
      brandName: 'Ledger',
    });
    expect(await service.decideApproval(firstRef, 'confirm')).toBe(false);
    expect(stages).toContain('connecting');
    expect(stages).toContain('confirming');

    const retryView = service.getRequest(receipt.requestId);
    expect(retryView).toMatchObject({
      status: 'awaitingApproval',
      hardwareErrorCode: 'ledger_locked',
      hardwareError: 'DeviceLockedError (0x5515) unlock device',
    });
    expect(retryView?.hardwareStage).toBeUndefined();
    expect(retryView?.activeApproval?.approvalId).toBeDefined();
    expect(retryView?.activeApproval?.approvalId).not.toBe(firstRef.approvalId);
    expect(retryView?.activeApproval?.ownerGeneration).toBeGreaterThan(
      firstRef.ownerGeneration
    );
    // Old ref cannot be replayed.
    expect(await service.decideApproval(firstRef, 'confirm')).toBe(false);

    // Retry with fresh ref succeeds and resolves the preserved DApp RPC.
    expect(
      await service.decideApproval(retryView!.activeApproval!, 'confirm')
    ).toBe(true);
    await expect(response).resolves.toBe(hash);
    expect(service.getRequest(receipt.requestId)?.status).toBe('signed');
  } finally {
    unsubscribe();
  }
});

it('recognizes Ledger RefusedByUserDAError wrapped in Error.cause as rejected and calls cleanUp on cancel', async () => {
  const ledgerType = SUPPORTED_HARDWARE_KEYRINGS[0];
  const wrappedRefusal = Object.assign(new Error('Ledger: User rejected'), {
    cause: { _tag: 'RefusedByUserDAError' },
  });
  mockKeyrings.signTransaction.mockRejectedValueOnce(wrappedRefusal);
  const { confirm, response, receipt } = await open(
    transaction,
    from,
    ledgerType
  );
  expect(await confirm()).toBe(true);
  await expect(response).rejects.toMatchObject({ code: 4001 });
  expect(service.getRequest(receipt.requestId)).toMatchObject({
    status: 'rejected',
    outcomeReason: 'deviceRejected',
    hardwareErrorCode: 'device_rejected',
  });

  // Cancel calls Ledger cleanUp() when cancelPendingWork/cancel are absent.
  let finish!: (value: typeof signed) => void;
  const late = new Promise<typeof signed>((resolve) => {
    finish = resolve;
  });
  const started = new Promise<void>((resolve) => {
    mockKeyrings.signTransaction.mockImplementationOnce(() => {
      resolve();
      return late;
    });
  });
  const ledgerDevice = { type: ledgerType, cleanUp: jest.fn() };
  mockKeyrings.getKeyringForAccount.mockResolvedValueOnce(ledgerDevice);
  const second = await start(transaction, {
    type: ledgerType,
    address: from,
    brandName: 'Ledger',
  });
  const secondRef = second.claim();
  const decision = service.decideApproval(secondRef, 'confirm');
  await started;
  expect(service.cancelRequest(second.receipt.requestId)).toBe(true);
  expect(ledgerDevice.cleanUp).toHaveBeenCalledTimes(1);
  await expect(second.response).rejects.toMatchObject({ code: 4001 });
  expect(await decision).toBe(false);
  finish(signed);
});

it('binds Keystone QR session exclusively to the active terminal request and refuses cross-request submit/cancel', async () => {
  const qrType = SUPPORTED_HARDWARE_KEYRINGS[6];
  const signId = '11111111-2222-4333-8444-555555555555';
  let state: {
    sign?: {
      request?: {
        requestId: string;
        payload: { type: string; cbor: string };
      };
    };
  } = {};
  const listeners = new Set<(s: typeof state) => void>();
  let resolveSign!: (sig: string) => void;
  const device = {
    type: qrType,
    getMemStore: () => ({
      getState: () => state,
      subscribe: (fn: (s: typeof state) => void) => listeners.add(fn),
      unsubscribe: (fn: (s: typeof state) => void) => listeners.delete(fn),
    }),
    submitSignature: jest.fn((reqId: string, cbor: string) => {
      if (reqId === signId && cbor === 'aabb') resolveSign(signature);
    }),
    cancelSignRequest: jest.fn(),
  };
  mockKeyrings.getKeyringForAccount.mockResolvedValueOnce(device);
  mockKeyrings.signPersonalMessage.mockImplementationOnce(() => {
    state = {
      sign: {
        request: {
          requestId: signId,
          payload: { type: 'eth-sign-request', cbor: 'a10101' },
        },
      },
    };
    listeners.forEach((fn) => fn(state));
    return new Promise<string>((resolve) => {
      resolveSign = resolve;
    });
  });

  const { claim, response, receipt } = await start(personal, {
    type: qrType,
    address,
    brandName: 'Keystone',
  });
  const ref = claim();
  const decision = service.decideApproval(ref, 'confirm');
  await new Promise((r) => setTimeout(r, 0));

  expect(getTerminalQRSigningRequest('wrong-request-id')).toBeUndefined();
  expect(getTerminalQRSigningRequest(receipt.requestId)).toEqual({
    terminalRequestId: receipt.requestId,
    signRequestId: signId,
    payload: { type: 'eth-sign-request', cbor: 'a10101' },
  });
  expect(
    await submitTerminalQRSignature(receipt.requestId, 'wrong-sign-id', 'aabb')
  ).toBe(false);
  expect(
    await submitTerminalQRSignature(receipt.requestId, signId, 'aabb')
  ).toBe(true);
  expect(await decision).toBe(true);
  await expect(response).resolves.toBe(signature);
  expect(getTerminalQRSigningRequest(receipt.requestId)).toBeUndefined();
});

it('expires only the targeted origin on permission revocation while keeping other sites intact', async () => {
  const imKeyType = SUPPORTED_HARDWARE_KEYRINGS[5];
  const legacyTx = {
    method: 'eth_sendTransaction',
    params: [
      {
        from,
        to: address,
        chainId: 1,
        value: '0xa',
        nonce: 5,
        gas: '0x5208',
        gasPrice: '0x66',
      },
    ],
  };
  const { claim, response, receipt } = await start(legacyTx, {
    type: imKeyType,
    address: from,
    brandName: 'imKey',
  });
  const ref = claim();
  expect(service.expireRequestsForOrigin('https://other.example')).toBe(false);
  expect(service.getRequest(receipt.requestId)?.status).toBe(
    'awaitingApproval'
  );
  expect(service.expireRequestsForOrigin(receipt.origin)).toBe(true);
  expect(service.getRequest(receipt.requestId)).toMatchObject({
    status: 'expired',
    outcomeReason: 'sessionChanged',
  });
  expect(await service.decideApproval(ref, 'confirm')).toBe(false);
  await expect(response).rejects.toMatchObject({ code: 4001 });
});

it('allows blocked requests to open in Secure Terminal while refusing confirm in background and allowing reject', async () => {
  const blocked = service.submitRequest({
    origin: 'https://app.hyperliquid.xyz',
    scope: 'external',
    accountRef: address,
    chainId: 1,
    signerKind: 'hardware',
    approvalComponent: 'TerminalReview',
    confirmBlockedReason: 'extraFeeProtection',
    signingKind: 'personal_sign',
    payload: { chainId: 1, message: '0x6869' },
  });
  expect(blocked.status).toBe('awaitingApproval');
  expect(blocked.confirmBlockedReason).toBe('extraFeeProtection');
  expect(await service.decideApproval(blocked.activeApproval!, 'confirm')).toBe(
    false
  );
  expectNoSigning();
  expect(service.getRequest(blocked.requestId)?.status).toBe(
    'awaitingApproval'
  );
  expect(await service.decideApproval(blocked.activeApproval!, 'reject')).toBe(
    true
  );
  expect(service.getRequest(blocked.requestId)?.status).toBe('rejected');
});

it('cancels an in-flight hardware signing request before broadcast and calls cancelSignRequest on QR devices', async () => {
  const qrType = SUPPORTED_HARDWARE_KEYRINGS[6];
  let finish!: (value: typeof signed) => void;
  const late = new Promise<typeof signed>((resolve) => {
    finish = resolve;
  });
  const started = new Promise<void>((resolve) => {
    mockKeyrings.signTransaction.mockImplementationOnce(() => {
      resolve();
      return late;
    });
  });
  const device = { type: qrType, cancelSignRequest: jest.fn() };
  mockKeyrings.getKeyringForAccount.mockResolvedValueOnce(device);
  const { claim, response, receipt } = await start(transaction, {
    type: qrType,
    address: from,
    brandName: 'Keystone',
  });
  const ref = claim();
  const decision = service.decideApproval(ref, 'confirm');
  await started;
  expect(service.getRequest(receipt.requestId)).toMatchObject({
    status: 'signing',
    hardwareStage: 'confirming',
    hardwareDevice: { keyringType: qrType, brandName: 'Keystone' },
  });
  expect(service.cancelRequest(receipt.requestId)).toBe(true);
  expect(device.cancelSignRequest).toHaveBeenCalledTimes(1);
  await expect(response).rejects.toMatchObject({ code: 4001 });
  expect(await decision).toBe(false);
  finish(signed);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(service.getRequest(receipt.requestId)?.status).toBe('cancelled');
  expect(mockRpc).not.toHaveBeenCalled();
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
});

it('refuses to cancel a hardware transaction once broadcasting has started', async () => {
  let finishRpc!: (value: string) => void;
  const lateRpc = new Promise<string>((resolve) => {
    finishRpc = resolve;
  });
  const broadcasting = new Promise<void>((resolve) => {
    mockRpc.mockImplementationOnce(() => {
      resolve();
      return lateRpc;
    });
  });
  mockKeyrings.signTransaction.mockResolvedValueOnce(signed);
  const { confirm, response, receipt } = await open(transaction, from);
  const decision = confirm();
  await broadcasting;
  expect(service.getRequest(receipt.requestId)).toMatchObject({
    status: 'signing',
    hardwareStage: 'broadcasting',
  });
  expect(service.cancelRequest(receipt.requestId)).toBe(false);
  finishRpc(hash);
  expect(await decision).toBe(true);
  await expect(response).resolves.toBe(hash);
  expect(service.getRequest(receipt.requestId)?.status).toBe('signed');
});
