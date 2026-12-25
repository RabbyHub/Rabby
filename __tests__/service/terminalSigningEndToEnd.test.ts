/** @jest-environment node */
import { LegacyTransaction } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import {
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import {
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
} from './terminalSigningE2EHarness';
import eventBus from '@/eventBus';
import transactionHistory from '@/background/service/transactionHistory';
import { TerminalSigningService } from '@/background/service/terminalSigning/service';
import { consumeTerminalSignedReceipt } from '@/background/service/terminalSigning/signedReceiptVault';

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
  expect(mockSignTextHistory.createHistory).toHaveBeenCalledWith({
    address,
    origin: session.origin,
    text: 'hi',
    type: 'personalSign',
  });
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
  expect(mockSignTextHistory.createHistory).toHaveBeenCalledWith({
    address: typedAddress,
    origin: session.origin,
    text: JSON.stringify(typed),
    type: 'ethSignTypedDataV4',
  });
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
  expect(mockSignTextHistory.createHistory).not.toHaveBeenCalled();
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
  const fixture = isolated.submitFixture('personal-message', {
    approvalComponent: 'TerminalReview',
  });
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

it.each([
  ['eth_signTypedData', 'ethSignTypedData'],
  ['eth_signTypedData_v1', 'ethSignTypedDataV1'],
] as const)(
  'signs %s end-to-end through rpcFlow with single-use receipt short-circuit',
  async (method, historyType) => {
    const v1Fields = [
      { type: 'string', name: 'Message', value: 'Legacy V1 E2E' },
    ];
    const v1Address = recoverTypedSignature({
      data: v1Fields as any,
      signature,
      version: SignTypedDataVersion.V1,
    });
    const { response, current, receipt, claim } = await start(
      { method, params: [v1Fields, v1Address] },
      { ...account, address: v1Address }
    );
    current.data.params!.data[0] = [];
    await service.decideApproval(claim(), 'confirm');
    await expect(response).resolves.toBe(signature);
    expect(mockKeyrings.signTypedMessage).toHaveBeenCalledTimes(1);
    expect(mockKeyrings.signTypedMessage).toHaveBeenCalledWith(
      { type: account.type },
      { from: v1Address, data: v1Fields },
      { version: 'V1' }
    );
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
    expect(mockSignTextHistory.createHistory).toHaveBeenCalledWith({
      address: v1Address,
      origin: session.origin,
      text: JSON.stringify(v1Fields),
      type: historyType,
    });
  }
);

it('signs eth_signTypedData_v3 end-to-end through rpcFlow with single-use receipt short-circuit', async () => {
  const v3Address = recoverTypedSignature({
    data: typed,
    signature,
    version: SignTypedDataVersion.V3,
  });
  const { response, current, receipt, claim } = await start(
    {
      method: 'eth_signTypedData_v3',
      params: [v3Address, JSON.stringify(typed)],
    },
    { ...account, address: v3Address }
  );
  current.data.params!.data[1] = '{}';
  await service.decideApproval(claim(), 'confirm');
  await expect(response).resolves.toBe(signature);
  expect(mockKeyrings.signTypedMessage).toHaveBeenCalledTimes(1);
  expect(mockKeyrings.signTypedMessage).toHaveBeenCalledWith(
    { type: account.type },
    { from: v3Address, data: typed },
    { version: 'V3' }
  );
  expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  expect(mockSignTextHistory.createHistory).toHaveBeenCalledWith({
    address: v3Address,
    origin: session.origin,
    text: JSON.stringify(typed),
    type: 'ethSignTypedDataV3',
  });
});
