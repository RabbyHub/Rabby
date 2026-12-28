/** @jest-environment node */
import { FeeMarketEIP1559Transaction } from '@ethereumjs/tx';
import { bytesToHex } from '@ethereumjs/util';
import {
  recoverPersonalSignature,
  recoverTypedSignature,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import {
  createKeyringSoftwareExecutor,
  KeyringSigningPayload,
} from '@/background/service/terminalSigning/keyringExecutor';
import { TerminalSigningService } from '@/background/service/terminalSigning/service';
import type { TerminalSigningData } from '@/background/service/terminalSigning/registry';

// Fixed mock signature components and their recovered addresses. No wallet,
// key material or TestHarness fixtures are involved.
const signature = '0x' + '1'.padStart(64, '0') + '2'.padStart(64, '0') + '1c';
const personal = {
  signingKind: 'personal_sign',
  payload: { chainId: 1, message: 'hi' },
} as const;
const address = recoverPersonalSignature({ data: '0x6869', signature });
const token = `0x${'aa'.repeat(20)}` as const;
const spender = '0x' + 'bb'.repeat(20);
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
  domain: { name: 'Example', chainId: 1, verifyingContract: token },
  message: { challenge: 'sign in' },
};
const typed = {
  signingKind: 'eth_signTypedData_v4',
  payload: {
    chainId: 1,
    primaryType: data.primaryType,
    domainName: data.domain.name,
    verifyingContract: token,
    messageSummary: JSON.stringify(data.message),
  },
} as const;

function setup(
  input: TerminalSigningData = personal,
  accountRef = address,
  extra: Record<string, unknown> = {},
  signerKind: 'software' | 'hardware' = 'software',
  requestExtra: Record<string, unknown> = {}
) {
  const keyring = { type: 'Simple Key Pair' };
  const keyringService = {
    isUnlocked: jest.fn(() => true),
    getKeyringForAccount: jest.fn(async () => keyring),
    signPersonalMessage: jest.fn().mockResolvedValue(signature),
    signTypedMessage: jest.fn().mockResolvedValue(signature),
    signTransaction: jest.fn(),
  };
  const resolvePayload = jest.fn((id: string) =>
    service.getRequest(id)?.status === 'signing' ? record : undefined
  );
  const executor = createKeyringSoftwareExecutor({
    keyringService,
    resolvePayload,
  });
  const service: TerminalSigningService = new TerminalSigningService(executor);
  const session = { accountRef, chainId: 1, locked: false };
  service.onSessionBoundary(session);
  const request = service.submitRequest({
    ...input,
    origin: 'https://example.org',
    scope: 'external',
    approvalComponent: 'TerminalReview',
    signerKind,
    accountRef,
    chainId: 1,
    ...requestExtra,
  });
  const { requestId, revision } = request;
  const record = {
    ...input,
    accountRef,
    requestId,
    revision,
    keyringType: keyring.type,
    ...extra,
  } as KeyringSigningPayload;
  const confirm = () =>
    service.decideApproval(request.activeApproval!, 'confirm');
  const read = () => service.getRequest(requestId)!;
  const expectNoSigning = () => {
    expect(keyringService.signPersonalMessage).not.toHaveBeenCalled();
    expect(keyringService.signTypedMessage).not.toHaveBeenCalled();
    expect(keyringService.signTransaction).not.toHaveBeenCalled();
  };
  return {
    keyringService,
    keyring,
    resolvePayload,
    service,
    session,
    request,
    record,
    confirm,
    read,
    expectNoSigning,
  };
}

function setupTransaction(approve = false) {
  const calldata: `0x${string}` = approve
    ? `0x095ea7b3${spender.slice(2).padStart(64, '0')}${'a'.padStart(64, '0')}`
    : '0x';
  const tx = FeeMarketEIP1559Transaction.fromTxData({
    chainId: 1,
    nonce: 5,
    to: token,
    gasLimit: 55000,
    value: approve ? 0 : 10,
    maxFeePerGas: 100,
    maxPriorityFeePerGas: 1,
    data: calldata,
  });
  const signed = tx.addSignature(1n, 1n, 2n);
  const from = signed.getSenderAddress().toString();
  const test = setup(
    approve
      ? {
          signingKind: 'erc20_approve',
          payload: { chainId: 1, token, spender, amount: '10', nonce: 5 },
        }
      : {
          signingKind: 'eth_sendTransaction',
          payload: {
            chainId: 1,
            to: token,
            value: '10',
            nonce: 5,
            maxFeePerGas: '100',
            data: calldata,
          },
        },
    from,
    { serializedTx: bytesToHex(tx.serialize()) }
  );
  test.keyringService.signTransaction.mockResolvedValue(signed);
  return { ...test, tx, signed, from };
}

describe('terminal software keyring execution', () => {
  it.each(['hi', '0x6869'])(
    'signs personal_sign %s once using the approved account',
    async (message) => {
      const { confirm, read, keyring, keyringService, request } = setup({
        ...personal,
        payload: { chainId: 1, message },
      });
      expect(request).not.toHaveProperty('payload');
      expect(await confirm()).toBe(true);
      expect(await confirm()).toBe(false);
      expect(read().status).toBe('signed');
      expect(keyringService.getKeyringForAccount).toHaveBeenCalledWith(
        address,
        keyring.type
      );
      expect(keyringService.signPersonalMessage).toHaveBeenCalledTimes(1);
      expect(keyringService.signPersonalMessage).toHaveBeenCalledWith(keyring, {
        from: address,
        data: '0x6869',
      });
    }
  );

  it('passes the complete typed data and explicit V4 version to HD', async () => {
    const from = recoverTypedSignature({
      data,
      signature,
      version: SignTypedDataVersion.V4,
    });
    const { confirm, read, keyringService, keyring } = setup(typed, from, {
      typedDataJson: JSON.stringify(data),
      keyringType: 'HD Key Tree',
    });
    keyring.type = 'HD Key Tree';
    expect(await confirm()).toBe(true);
    expect(read().status).toBe('signed');
    expect(keyringService.signTypedMessage).toHaveBeenCalledWith(
      keyring,
      { from, data },
      { version: 'V4' }
    );
  });

  it.each([false, true])(
    'signs the bound EthereumJS transaction (approval=%s)',
    async (approve) => {
      const {
        confirm,
        read,
        keyringService,
        keyring,
        tx,
        from,
      } = setupTransaction(approve);
      expect(await confirm()).toBe(true);
      expect(read().status).toBe('signed');
      expect(keyringService.signTransaction).toHaveBeenCalledWith(
        keyring,
        expect.any(FeeMarketEIP1559Transaction),
        from
      );
      expect(
        keyringService.signTransaction.mock.calls[0][1].serialize()
      ).toEqual(tx.serialize());
    }
  );

  it('refuses a locked wallet before lookup', async () => {
    const { keyringService, confirm, read, expectNoSigning } = setup();
    keyringService.isUnlocked.mockReturnValue(false);
    expect(await confirm()).toBe(false);
    expect(read().status).toBe('uncertain');
    expect(keyringService.getKeyringForAccount).not.toHaveBeenCalled();
    expectNoSigning();
  });

  it.each(['hardware', 'unsupported'])(
    'never touches the keyring for %s',
    async (reason) => {
      const { keyringService, resolvePayload, confirm, read, expectNoSigning } =
        reason === 'hardware'
          ? setup(personal, address, {}, 'hardware')
          : setup({
              signingKind: 'eip7702_authorization',
              payload: { chainId: 1, delegateAddress: token, nonce: 0 },
            });
      expect(await confirm()).toBe(false);
      expect(read().status).toBe('uncertain');
      expect(resolvePayload).not.toHaveBeenCalled();
      expect(keyringService.isUnlocked).not.toHaveBeenCalled();
      expect(keyringService.getKeyringForAccount).not.toHaveBeenCalled();
      expectNoSigning();
    }
  );

  it.each([
    'Ledger Hardware',
    'Watch Address',
    'Gnosis Safe',
    'HD Key Tree',
    '',
  ])('rejects a different or non-software keyring "%s"', async (type) => {
    const { keyring, confirm, read, expectNoSigning } = setup();
    keyring.type = type;
    expect(await confirm()).toBe(false);
    expect(read().status).toBe('uncertain');
    expectNoSigning();
  });

  it.each([
    undefined,
    { requestId: 'other' },
    { revision: 2 },
    { accountRef: spender },
    { keyringType: 'Watch Address' },
    { payload: { chainId: 10, message: 'hi' } },
    { payload: { chainId: 1, message: 'changed' } },
    { payload: { chainId: 1 } },
  ])('refuses a missing or mismatched binding %j', async (patch) => {
    const {
      keyringService,
      resolvePayload,
      record,
      confirm,
      read,
      expectNoSigning,
    } = setup();
    if (patch) Object.assign(record, patch);
    else resolvePayload.mockReturnValue(undefined);
    expect(await confirm()).toBe(false);
    expect(read().status).toBe('uncertain');
    expect(keyringService.getKeyringForAccount).not.toHaveBeenCalled();
    expectNoSigning();
  });

  it.each([
    undefined,
    '{}',
    JSON.stringify({ ...data, message: { challenge: 'other' } }),
    JSON.stringify({ ...data, domain: { ...data.domain, chainId: 10 } }),
    JSON.stringify({ ...data, types: { ...data.types, EIP712Domain: [] } }),
    JSON.stringify({ ...data, types: { ...data.types, Login: [] } }),
  ])(
    'rejects missing or conflicting raw typed data %s',
    async (typedDataJson) => {
      const { confirm, expectNoSigning } = setup(typed, address, {
        typedDataJson,
      });
      expect(await confirm()).toBe(false);
      expectNoSigning();
    }
  );

  it.each([true, false])(
    'rejects substituted transaction bytes (approval=%s)',
    async (approve) => {
      const { record, confirm, expectNoSigning } = setupTransaction(approve);
      Object.assign(record, {
        serializedTx: bytesToHex(setupTransaction(!approve).tx.serialize()),
      });
      expect(await confirm()).toBe(false);
      expectNoSigning();
    }
  );

  it('checks the actual ERC-20 spender even when token and amount match', async () => {
    const { record, tx, confirm, expectNoSigning } = setupTransaction(true);
    Object.assign(record, {
      serializedTx: bytesToHex(tx.serialize()).replace(
        spender.slice(2),
        'cc'.repeat(20)
      ),
    });
    expect(await confirm()).toBe(false);
    expectNoSigning();
  });

  it.each(['approveAgent', 'approve_agent', 'agentSelfSigning'])(
    'does not route %s through a generic V4 request',
    async (action) => {
      const message = { action };
      const { confirm, expectNoSigning } = setup(
        {
          ...typed,
          payload: {
            ...typed.payload,
            messageSummary: JSON.stringify(message),
          },
        },
        address,
        {
          typedDataJson: JSON.stringify({
            ...data,
            types: {
              ...data.types,
              Login: [{ name: 'action', type: 'string' }],
            },
            message,
          }),
        }
      );
      expect(await confirm()).toBe(false);
      expectNoSigning();
    }
  );

  it('rechecks the wallet lock after the asynchronous account lookup', async () => {
    const { keyringService, confirm, expectNoSigning } = setup();
    keyringService.isUnlocked.mockReturnValueOnce(true).mockReturnValue(false);
    expect(await confirm()).toBe(false);
    expect(keyringService.getKeyringForAccount).toHaveBeenCalledTimes(1);
    expectNoSigning();
  });

  it.each([
    undefined,
    null,
    '',
    '  ',
    '0x12',
    { signature },
    '0x' + '00'.repeat(65),
    signature.slice(0, -1) + 'b',
  ])('does not accept invalid or mismatched signatures %j', async (result) => {
    const { keyringService, confirm, read } = setup();
    keyringService.signPersonalMessage.mockResolvedValue(result);
    expect(await confirm()).toBe(false);
    expect(read().status).toBe('uncertain');
    expect(keyringService.signPersonalMessage).toHaveBeenCalledTimes(1);
  });

  it('does not retry after an ambiguous keyring failure', async () => {
    const { keyringService, confirm, read } = setup();
    keyringService.signPersonalMessage.mockRejectedValue(new Error('timeout'));
    expect(await confirm()).toBe(false);
    expect(await confirm()).toBe(false);
    expect(read().status).toBe('uncertain');
    expect(keyringService.signPersonalMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects unsigned and unrelated transaction results', async () => {
    for (const result of [
      setupTransaction().tx,
      setupTransaction(true).signed,
      { txHash: '' },
    ]) {
      const { keyringService, confirm, read } = setupTransaction();
      keyringService.signTransaction.mockResolvedValue(result);
      expect(await confirm()).toBe(false);
      expect(read().status).toBe('uncertain');
      expect(keyringService.signTransaction).toHaveBeenCalledTimes(1);
    }
  });

  it('stops before signing when the session changes during keyring lookup', async () => {
    const {
      confirm,
      service,
      session,
      read,
      expectNoSigning,
      keyringService,
    } = setup();
    const pending = confirm();
    expect(keyringService.getKeyringForAccount).toHaveBeenCalledTimes(1);
    service.onSessionBoundary({ ...session, accountRef: spender });
    expect(await pending).toBe(false);
    expect(read().status).toBe('sealed');
    expectNoSigning();
  });

  it('ignores a late signature after locking seals the execution', async () => {
    const { confirm, service, session, read, keyringService } = setup();
    let finish!: (result: string) => void;
    const started = new Promise<void>((resolve) => {
      keyringService.signPersonalMessage.mockImplementation(
        () =>
          new Promise<string>((done) => {
            finish = done;
            resolve();
          })
      );
    });
    const pending = confirm();
    await started;
    service.onSessionBoundary({ ...session, locked: true });
    expect(read().status).toBe('sealed');
    finish(signature);
    expect(await pending).toBe(false);
    expect(read()).toMatchObject({
      status: 'sealed',
      outcomeReason: 'sessionChanged',
    });
    expect(keyringService.signPersonalMessage).toHaveBeenCalledTimes(1);
  });

  it('signs and verifies eth_signTypedData_v1 with strict V1 field validation', async () => {
    const v1Fields = [
      { type: 'string', name: 'Message', value: 'Hi, Alice!' },
      { type: 'uint32', name: 'A number', value: '1337' },
    ];
    const v1Address = recoverTypedSignature({
      data: v1Fields as any,
      signature,
      version: SignTypedDataVersion.V1,
    });
    const v1Json = JSON.stringify(v1Fields);
    const { confirm, read, keyringService } = setup(
      {
        signingKind: 'eth_signTypedData_v1',
        payload: { chainId: 1, messageSummary: v1Json },
      },
      v1Address,
      { typedDataJson: v1Json }
    );
    expect(await confirm()).toBe(true);
    expect(read().status).toBe('signed');
    expect(keyringService.signTypedMessage).toHaveBeenCalledWith(
      expect.anything(),
      { from: v1Address, data: v1Fields },
      { version: SignTypedDataVersion.V1 }
    );

    // Rejects extra unsigned keys or agent grant smuggling in V1
    for (const badFields of [
      [{ type: 'string', name: 'Message', value: 'Hi', extra: 'hidden' }],
      [{ type: 'string', name: 'action', value: 'approveAgent' }],
    ]) {
      const badJson = JSON.stringify(badFields);
      const bad = setup(
        {
          signingKind: 'eth_signTypedData_v1',
          payload: { chainId: 1, messageSummary: badJson },
        },
        v1Address,
        { typedDataJson: badJson }
      );
      expect(await bad.confirm()).toBe(false);
      bad.expectNoSigning();
    }
  });

  it('signs and verifies eth_signTypedData_v3 including domainless chainId/name and rejects extra fields', async () => {
    const v3Data = {
      types: {
        EIP712Domain: [{ name: 'verifyingContract', type: 'address' }],
        Mail: [
          { name: 'contents', type: 'string' },
          { name: 'note', type: 'string' },
        ],
      },
      primaryType: 'Mail' as const,
      domain: { verifyingContract: token },
      message: { contents: 'Hello V3' },
    };
    const v3Address = recoverTypedSignature({
      data: v3Data,
      signature,
      version: SignTypedDataVersion.V3,
    });
    const v3Json = JSON.stringify(v3Data);
    const { confirm, read, keyringService } = setup(
      {
        signingKind: 'eth_signTypedData_v3',
        payload: {
          chainId: 1,
          primaryType: 'Mail',
          verifyingContract: token,
          messageSummary: JSON.stringify(v3Data.message),
        },
      },
      v3Address,
      { typedDataJson: v3Json }
    );
    expect(await confirm()).toBe(true);
    expect(read().status).toBe('signed');
    expect(keyringService.signTypedMessage).toHaveBeenCalledWith(
      expect.anything(),
      { from: v3Address, data: v3Data },
      { version: SignTypedDataVersion.V3 }
    );

    // Undeclared extra key in V3 message must be rejected fail-closed
    const extraMsg = { contents: 'Hello V3', unsigned: 'spoofed' };
    const bad = setup(
      {
        signingKind: 'eth_signTypedData_v3',
        payload: {
          chainId: 1,
          primaryType: 'Mail',
          verifyingContract: token,
          messageSummary: JSON.stringify(extraMsg),
        },
      },
      v3Address,
      { typedDataJson: JSON.stringify({ ...v3Data, message: extraMsg }) }
    );
    expect(await bad.confirm()).toBe(false);
    bad.expectNoSigning();
  });

  it('signs eth_signTypedData_v4 when EIP712Domain omits chainId (matching Popup)', async () => {
    const chainlessV4 = {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'verifyingContract', type: 'address' },
        ],
        Login: [{ name: 'challenge', type: 'string' }],
      },
      primaryType: 'Login' as const,
      domain: { name: 'Example', verifyingContract: token },
      message: { challenge: 'sign in without chainId' },
    };
    const v4From = recoverTypedSignature({
      data: chainlessV4,
      signature,
      version: SignTypedDataVersion.V4,
    });
    const { confirm, read, keyringService } = setup(
      {
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 1,
          primaryType: 'Login',
          domainName: 'Example',
          verifyingContract: token,
          messageSummary: JSON.stringify(chainlessV4.message),
        },
      },
      v4From,
      { typedDataJson: JSON.stringify(chainlessV4) }
    );
    expect(await confirm()).toBe(true);
    expect(read().status).toBe('signed');
    expect(keyringService.signTypedMessage).toHaveBeenCalledWith(
      expect.anything(),
      { from: v4From, data: chainlessV4 },
      { version: SignTypedDataVersion.V4 }
    );
  });

  it('signs an explicitly reviewed high-risk external approveAgent V4 request', async () => {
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
      domain: { name: 'Exchange', chainId: 1, verifyingContract: token },
      message: { agent: spender },
    };
    const agentFrom = recoverTypedSignature({
      data: agentData,
      signature,
      version: SignTypedDataVersion.V4,
    });
    const { confirm, read, keyringService } = setup(
      {
        signingKind: 'eth_signTypedData_v4',
        payload: {
          chainId: 1,
          primaryType: 'ApproveAgent',
          domainName: 'Exchange',
          verifyingContract: token,
          messageSummary: JSON.stringify(agentData.message),
        },
      },
      agentFrom,
      { typedDataJson: JSON.stringify(agentData) },
      'software',
      { action: 'approveAgent' }
    );
    expect(read()).toMatchObject({
      riskLevel: 'high',
      policyDecision: 'review',
      policyReasons: ['agentGrant'],
    });
    expect(await confirm()).toBe(true);
    expect(read().status).toBe('signed');
    expect(keyringService.signTypedMessage).toHaveBeenCalledWith(
      expect.anything(),
      { from: agentFrom, data: agentData },
      { version: SignTypedDataVersion.V4 }
    );
  });
});
