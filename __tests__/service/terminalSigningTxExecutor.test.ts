/** @jest-environment node */
import { TransactionFactory } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import {
  buildTransaction,
  createKeyringTxExecutor,
  parseTerminalTx,
} from '@/background/service/terminalSigning/txExecutor';
import type { KeyringTxPayload } from '@/background/service/terminalSigning/txExecutor';
import { TerminalSigningService } from '@/background/service/terminalSigning/service';
import {
  bindTerminalPayload,
  consumeTerminalSignedReceipt,
  settleTerminalPayload,
  terminalPayloadExecutor,
} from '@/background/service/terminalSigning/signedReceiptVault';

const to = ('0x' + 'ab'.repeat(20)) as `0x${string}`;
const method = 'eth_sendTransaction';
const origin = 'https://example.org';
const payload = { chainId: 1, to, value: '123', data: '0x1234' };

// Fixed signature components exercise actual sender recovery without keys.
function setup(legacy = false) {
  const tx = TransactionFactory.fromTxData({
    chainId: 1,
    to,
    value: 123,
    data: '0x1234',
    gasLimit: 82500,
    nonce: 5,
    ...(legacy
      ? { type: 0, gasPrice: 12 }
      : { type: 2, maxFeePerGas: 102, maxPriorityFeePerGas: 2 }),
  });
  const signed = tx.addSignature(legacy ? 37n : 1n, 1n, 2n);
  const accountRef = signed.getSenderAddress().toString();
  const hash = bytesToHex(signed.hash());
  const keyringType = legacy ? 'Simple Key Pair' : 'HD Key Tree';
  const keyring = { type: keyringType };
  const keyringService = {
    getKeyringForAccount: jest.fn(async () => keyring),
    isUnlocked: jest.fn(() => true),
    signPersonalMessage: jest.fn(),
    signTypedMessage: jest.fn(),
    signTransaction: jest.fn().mockResolvedValue(signed),
  };
  const service = new TerminalSigningService();
  const request = {
    ...service.submitRequest({
      origin,
      accountRef,
      signerKind: 'software',
      scope: 'external',
      signingKind: method,
      payload,
      chainId: 1,
    }),
    status: 'signing' as const,
    activeApproval: undefined,
  };
  const { requestId, revision } = request;
  const record: KeyringTxPayload = {
    signingKind: method,
    requestId,
    revision,
    keyringType,
    accountRef,
    from: accountRef,
    payload: { ...payload },
  };
  const rpcResults = {
    eth_getTransactionCount: '0x5',
    eth_estimateGas: '0xd6d8',
    eth_gasPrice: '0xc',
    eth_maxPriorityFeePerGas: '0x2',
    eth_getBlockByNumber: { baseFeePerGas: '0x32' },
    eth_sendRawTransaction: hash,
  };
  const rpc = jest.fn(
    async (name: string, _params: unknown[]) => rpcResults[name]
  );
  const isBlocked = jest.fn(async () => false);
  const resolveNetwork = jest.fn(() => ({
    supports1559: !legacy,
    requestETHRpc: rpc,
    isBlocked,
  }));
  const onVerifiedTxHash = jest.fn();
  const resolvePayload = jest.fn((): KeyringTxPayload | undefined => record);
  const executor = createKeyringTxExecutor({
    keyringService,
    resolveNetwork,
    resolvePayload,
    onVerifiedTxHash,
  });
  const execute = () => executor.execute(request);
  const broadcasts = () =>
    rpc.mock.calls.filter(([name]) => name === 'eth_sendRawTransaction');
  return {
    execute,
    executor,
    request,
    record,
    keyring,
    keyringService,
    hash,
    signed,
    tx,
    rpc,
    broadcasts,
    onVerifiedTxHash,
    resolveNetwork,
    resolvePayload,
    isBlocked,
  };
}

it.each([true, false])(
  'fills missing nonce, gas and fees and broadcasts once (legacy=%s)',
  async (legacy) => {
    const {
      execute,
      tx,
      signed,
      hash,
      rpc,
      keyringService,
      keyring,
      request,
      broadcasts,
      onVerifiedTxHash,
    } = setup(legacy);
    expect(await execute()).toBe('signed');
    expect(rpc).toHaveBeenCalledWith('eth_getTransactionCount', [
      request.accountRef,
      'pending',
    ]);
    expect(rpc).toHaveBeenCalledWith('eth_estimateGas', [
      {
        from: request.accountRef,
        to,
        value: '0x7b',
        data: payload.data,
      },
    ]);
    const [signer, built, from] = keyringService.signTransaction.mock.calls[0];
    expect(signer).toBe(keyring);
    expect(from).toBe(request.accountRef);
    expect(built.toJSON()).toEqual(tx.toJSON());
    expect(broadcasts()).toEqual([
      ['eth_sendRawTransaction', [bytesToHex(signed.serialize())]],
    ]);
    expect(onVerifiedTxHash).toHaveBeenCalledWith(
      hash,
      expect.objectContaining({
        from: request.accountRef,
        to,
        gas: '0x14244',
        nonce: '0x5',
        chainId: 1,
      })
    );
  }
);

it.each([
  { from: to },
  { revision: 2 },
  { requestId: 'other' },
  { keyringType: 'Ledger' },
  { payload: { ...payload, chainId: 10 } },
  { payload: { ...payload, to: '0x' + '12'.repeat(20) } },
  { payload: { ...payload, value: '124' } },
  { payload: { ...payload, data: '0x5678' } },
  { payload: { ...payload, nonce: 3 } },
  { gasPrice: '1', maxPriorityFeePerGas: '1' },
])('rejects a conflicting binding %j before signing', async (change) => {
  const { record, execute, keyringService, rpc } = setup();
  Object.assign(record, change);
  expect(await execute()).toBe('rejected');
  expect(keyringService.signTransaction).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it.each([
  { authorizationList: [] },
  { calls: [] },
  { accessList: [] },
  { input: '0x1111' },
  { gas: '10', gasLimit: '11' },
  { chainId: 10 },
])('rejects unsupported or conflicting wire fields %j', (extra) => {
  expect(() =>
    parseTerminalTx({ ...payload, from: to, ...extra }, 1)
  ).toThrow();
});

it('refuses hardware even when lookup returns it for a software account', async () => {
  const { keyring, execute, keyringService } = setup();
  keyring.type = 'Ledger';
  expect(await execute()).toBe('rejected');
  expect(keyringService.signTransaction).not.toHaveBeenCalled();
});

it('retains the provider blocked-address check', async () => {
  const { execute, keyringService, isBlocked } = setup();
  isBlocked.mockResolvedValue(true);
  expect(await execute()).toBe('rejected');
  expect(keyringService.signTransaction).not.toHaveBeenCalled();
});

it.each(['wrong sender', 'wrong transaction', 'sealed'])(
  'withholds the signed bytes on %s',
  async (failure) => {
    const {
      execute,
      tx,
      keyringService,
      resolvePayload,
      broadcasts,
      onVerifiedTxHash,
      signed,
    } = setup();
    keyringService.signTransaction.mockImplementation(async () => {
      if (failure === 'wrong sender') return tx.addSignature(0n, 1n, 2n);
      if (failure === 'wrong transaction') return setup(true).signed;
      resolvePayload.mockReturnValue(undefined);
      return signed;
    });
    expect(await execute()).toBe('uncertain');
    expect(broadcasts()).toHaveLength(0);
    expect(onVerifiedTxHash).not.toHaveBeenCalled();
  }
);

it.each(['timeout', '0x1234', '0x' + 'ef'.repeat(32)])(
  'never retries or publishes an ambiguous result %s',
  async (result) => {
    const { execute, rpc, broadcasts, onVerifiedTxHash } = setup();
    const respond = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (name, params) => {
      if (name !== 'eth_sendRawTransaction') return respond(name, params);
      if (result === 'timeout') throw new Error(result);
      return result;
    });
    expect(await execute()).toBe('uncertain');
    expect(broadcasts()).toHaveLength(1);
    expect(onVerifiedTxHash).not.toHaveBeenCalled();
  }
);

it.each([
  {},
  { method: 'personal_sign' },
  { origin: 'https://wrong.org' },
  { approvalId: 'other' },
  { accountRef: to },
])(
  'binds and burns a transaction receipt on first consumption %j',
  async (change) => {
    const { request, record, resolveNetwork, keyringService, hash } = setup();
    const ref = {
      requestId: request.requestId,
      approvalId: 'original',
      origin,
      method,
      accountRef: request.accountRef,
    };
    bindTerminalPayload(
      request,
      { id: ref.approvalId, data: {} },
      { ...record, resolveNetwork },
      keyringService
    );
    expect(await terminalPayloadExecutor(request)!.execute(request)).toBe(
      'signed'
    );
    expect(settleTerminalPayload(request.requestId, true)).toBe(true);
    expect(consumeTerminalSignedReceipt({ ...ref, ...change })).toBe(
      Object.keys(change).length ? undefined : hash
    );
    expect(consumeTerminalSignedReceipt(ref)).toBeUndefined();
  }
);

it('keeps a transaction fixture on dryRun even with a software executor', async () => {
  const { executor, resolvePayload, rpc, keyringService } = setup();
  const service = new TerminalSigningService(executor);
  const fixture = service.submitFixture('matched-transaction');
  await service.decideApproval(fixture.activeApproval!, 'confirm');
  expect(service.getRequest(fixture.requestId)?.outcomeReason).toBe('dryRun');
  expect(resolvePayload).not.toHaveBeenCalled();
  expect(keyringService.getKeyringForAccount).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it('applies validated EIP-1559 and legacy gasOverride in buildTransaction without altering tx intent', async () => {
  const { record, resolveNetwork } = setup();
  const tx1559 = await buildTransaction(record, resolveNetwork(), {
    gasLimit: '0x30d40',
    maxFeePerGas: '0x77359400',
    maxPriorityFeePerGas: '0x3b9aca00',
  });
  expect(tx1559.type).toBe(2);
  expect(tx1559.gasLimit).toBe(200_000n);
  expect('maxFeePerGas' in tx1559 && tx1559.maxFeePerGas).toBe(2_000_000_000n);
  expect('maxPriorityFeePerGas' in tx1559 && tx1559.maxPriorityFeePerGas).toBe(
    1_000_000_000n
  );

  const txLegacyFallback = await buildTransaction(
    record,
    { ...resolveNetwork(), supports1559: false },
    {
      gasLimit: '0x186a0',
      maxFeePerGas: '0xb2d05e00',
      maxPriorityFeePerGas: '0x3b9aca00',
    }
  );
  expect(txLegacyFallback.type).toBe(0);
  expect(txLegacyFallback.gasLimit).toBe(100_000n);
  expect('gasPrice' in txLegacyFallback && txLegacyFallback.gasPrice).toBe(
    3_000_000_000n
  );

  await expect(
    buildTransaction(record, resolveNetwork(), {
      gasLimit: '0x100',
    })
  ).rejects.toThrow();
  await expect(
    buildTransaction(record, resolveNetwork(), {
      maxFeePerGas: '0x3b9aca00',
      maxPriorityFeePerGas: '0x77359400',
    })
  ).rejects.toThrow();
  await expect(
    buildTransaction(record, resolveNetwork(), {
      gasPrice: '0x3b9aca00',
      maxFeePerGas: '0x77359400',
    })
  ).rejects.toThrow();
});

it('fails closed in decideApproval on invalid or disallowed gasOverride without consuming approval', async () => {
  const { executor, request } = setup();
  const service = new TerminalSigningService(executor);
  service.onSessionBoundary({
    locked: false,
    accountRef: request.accountRef,
    chainId: 1,
  });
  const submitted = service.submitRequest({
    origin,
    scope: 'external',
    accountRef: request.accountRef,
    chainId: 1,
    signerKind: 'software',
    approvalComponent: 'TerminalReview',
    signingKind: 'eth_sendTransaction',
    payload: { chainId: 1, to, value: '0x0', data: '0x1234' },
  });
  const ref = submitted.activeApproval!;

  // Invalid gas limit -> rejected before consuming approval
  expect(
    await service.decideApproval(ref, 'confirm', {
      gasOverride: { gasLimit: '0x10' },
    })
  ).toBe(false);
  expect(service.getRequest(submitted.requestId)?.status).toBe(
    'awaitingApproval'
  );

  // gasOverride on reject -> rejected before consuming approval
  expect(
    await service.decideApproval(ref, 'reject', {
      gasOverride: { gasLimit: '0x5208' },
    })
  ).toBe(false);
  expect(service.getRequest(submitted.requestId)?.status).toBe(
    'awaitingApproval'
  );
});
