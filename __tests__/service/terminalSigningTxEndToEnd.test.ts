/** @jest-environment node */
import SimpleKeyring from '@rabby-wallet/eth-simple-keyring';
import { TransactionFactory } from '@ethereumjs/tx';
import { bytesToHex, hexToBytes } from '@ethereumjs/util';
import {
  mockKeyrings,
  mockRpc,
  service,
  start,
} from './terminalSigningE2EHarness';
import { consumeTerminalSignedReceipt } from '@/background/service/terminalSigning/signedReceiptVault';

// An ephemeral in-memory account. Only the mocked RPC ever sees wire bytes.
const keyring = new SimpleKeyring();
const to = '0x' + 'ab'.repeat(20);
let from: string;
beforeAll(async () => {
  [from] = await keyring.addAccounts(1);
});

async function send(type: 0 | 2, supplyNonce = true) {
  mockKeyrings.getKeyringForAccount.mockResolvedValueOnce(keyring);
  mockKeyrings.signTransaction.mockImplementationOnce((ring, tx, address) =>
    ring.signTransaction(address, tx)
  );
  return start(
    {
      method: 'eth_sendTransaction',
      params: [
        {
          from,
          to,
          chainId: 1,
          ...(supplyNonce ? { nonce: 7 } : {}),
          value: '0xa',
          data: '0x1234',
          gas: '0xd6d8',
          type,
          ...(type === 2
            ? { maxFeePerGas: '0x66', maxPriorityFeePerGas: '0x2' }
            : { gasPrice: '0xc' }),
        },
      ],
    },
    { address: from, type: keyring.type, brandName: 'Private Key' }
  );
}

it.each([0, 2] as const)(
  'signs and sends type %i once and returns its exact transaction hash',
  async (type) => {
    mockRpc.mockImplementationOnce(async (_url, _method, [raw]) =>
      bytesToHex(TransactionFactory.fromSerializedData(hexToBytes(raw)).hash())
    );
    const { response, receipt, claim, current } = await send(type);
    current.data.params!.data[0].value = '0xdead';
    const ref = claim();
    expect(await service.decideApproval(ref, 'confirm')).toBe(true);
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith(
      'https://rpc.example.org',
      'eth_sendRawTransaction',
      [expect.any(String)]
    );
    const raw = mockRpc.mock.calls[0][2][0];
    const signed = TransactionFactory.fromSerializedData(hexToBytes(raw));
    expect(bytesToHex(signed.serialize())).toBe(raw);
    expect(signed.verifySignature()).toBe(true);
    expect(signed.getSenderAddress().toString()).toBe(from);
    expect(signed.common.chainId()).toBe(1n);
    expect(signed.to?.toString()).toBe(to);
    expect(bytesToHex(signed.data)).toBe('0x1234');
    expect(signed).toMatchObject({
      type,
      nonce: 7n,
      value: 10n,
      gasLimit: 55000n,
      ...(type === 2
        ? { maxFeePerGas: 102n, maxPriorityFeePerGas: 2n }
        : { gasPrice: 12n }),
    });
    expect(signed.hash()).toHaveLength(32);
    await expect(response).resolves.toBe(bytesToHex(signed.hash()));
    expect(service.getRequest(receipt.requestId)?.status).toBe('signed');
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  }
);

it.each(['timeout', 'wrong hash'])(
  'never retries or issues a receipt after %s',
  async (failure) => {
    if (failure === 'timeout')
      mockRpc.mockRejectedValueOnce(new Error('timeout'));
    else mockRpc.mockResolvedValueOnce('0x' + 'ff'.repeat(32));
    const { response, receipt, claim } = await send(2);
    const ref = claim();
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    await expect(response).rejects.toMatchObject({ code: 4001 });
    expect(service.getRequest(receipt.requestId)?.status).toBe('uncertain');
    expect(await service.decideApproval(ref, 'confirm')).toBe(false);
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc.mock.calls[0][1]).toBe('eth_sendRawTransaction');
    expect(consumeTerminalSignedReceipt(receipt)).toBeUndefined();
  }
);

it.each([
  ['gasAccount', 'direct'],
  ['gasless', 'direct'],
  ['gasAccount', 'missing'],
  ['gasless', 'empty'],
  ['native', 'missing'],
  ['native', 'empty'],
] as const)(
  'hands a DApp review to %s with %s RPC configuration',
  async (method, config) => {
    const services = jest.requireMock('background/service');
    const chains = jest.requireMock('@/utils/chain');
    jest.spyOn(chains, 'findChain').mockReturnValue({
      id: 1,
      enum: 'ETH',
      serverId: 'eth',
      eip: { 1559: true },
    });
    services.RPCService.getDefaultRPC = () =>
      config === 'missing'
        ? undefined
        : {
            rpcUrl: config === 'empty' ? [] : ['https://rpc.example.org'],
          };
    services.RPCService.requestDefaultRPC = jest.fn().mockResolvedValue('0x7');
    services.gasAccountService = {
      getGasAccountSig: () => ({ accountId: from, sig: 'test-session' }),
    };
    const submit = jest.fn(async ({ context: { tx } }) => {
      const signed = TransactionFactory.fromTxData({
        ...tx,
        gasLimit: tx.gas,
        type: 2,
      });
      expect(signed.getSenderAddress().toString()).toBe(from);
      return { tx_id: bytesToHex(signed.hash()) };
    });
    services.openapiService = {
      checkGasAccountTxs: jest.fn().mockResolvedValue({
        is_gas_account: true,
        balance_is_enough: true,
        chain_not_support: false,
        gas_account_cost: {
          total_cost: 1,
          gas_cost: 0.1,
          estimate_tx_cost: 0.5,
        },
      }),
      preExecTx: jest.fn().mockResolvedValue({
        pre_exec: { success: true },
        gas: { gas_used: 23000 },
      }),
      gasLessTxCheck: jest.fn().mockResolvedValue({ is_gasless: true }),
      submitTxV2: submit,
    };
    const { claim, response } = await send(2, config === 'direct');
    // Keep teardown cancellation from masking an earlier quote assertion failure.
    void response.catch(() => undefined);
    const ref = claim();
    const gasOverride = {
      gasLimit: '0xee01',
      maxFeePerGas: '0x70',
      maxPriorityFeePerGas: '0x3',
    };
    expect(
      await service.quoteGas(
        { ...ref, ownerGeneration: ref.ownerGeneration + 1 },
        gasOverride
      )
    ).toBeUndefined();
    const quote = await service.quoteGas(ref, gasOverride);
    expect(quote).toMatchObject({ status: 'ready', free: true });
    const ok = await service.decideApproval(ref, 'confirm', {
      gasOverride,
      payment:
        method === 'native' ? { method } : { method, quoteId: quote!.id },
    });
    await expect(response).resolves.toMatch(/^0x[0-9a-f]{64}$/);
    expect(ok).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0][0]).toMatchObject({
      backend_push_require: {
        gas_type:
          method === 'native'
            ? null
            : method === 'gasless'
            ? 'gasless'
            : 'gas_account',
      },
    });
    if (method === 'native')
      expect(submit.mock.calls[0][0]).not.toHaveProperty('sig');
    expect(submit.mock.calls[0][0].context.tx).toMatchObject({
      gas: '0xee01',
      maxFeePerGas: '0x70',
    });
    expect(mockRpc).not.toHaveBeenCalled();
    if (config !== 'direct') {
      expect(services.RPCService.requestDefaultRPC).toHaveBeenCalledTimes(2);
      expect(services.RPCService.requestDefaultRPC).toHaveBeenCalledWith(
        expect.objectContaining({
          chainServerId: 'eth',
          method: 'eth_getTransactionCount',
          params: [from, 'pending'],
        })
      );
    }
  }
);

it.each([
  'direct',
  'directTimeout',
  'timeout',
  'hashMismatch',
  'missingConsent',
] as const)(
  'native DApp route %s is selected before signing and never retried',
  async (scenario) => {
    const services = jest.requireMock('background/service');
    const chains = jest.requireMock('@/utils/chain');
    jest.spyOn(chains, 'findChain').mockReturnValue({
      id: 1,
      enum: 'ETH',
      serverId: 'eth',
      eip: { 1559: true },
    });
    const direct = scenario === 'direct' || scenario === 'directTimeout';
    services.RPCService.getDefaultRPC = () =>
      direct ? { rpcUrl: ['https://rpc.example.org'] } : undefined;
    services.RPCService.requestDefaultRPC = jest.fn();
    const submit = jest.fn();
    services.openapiService = { submitTxV2: submit };
    if (scenario === 'timeout') submit.mockRejectedValue(new Error('timeout'));
    if (scenario === 'hashMismatch')
      submit.mockResolvedValue({ tx_id: '0x' + '0'.repeat(64) });
    if (scenario === 'directTimeout')
      mockRpc.mockRejectedValueOnce(new Error('timeout'));
    if (scenario === 'direct')
      mockRpc.mockImplementationOnce(async (_url, _method, [raw]) =>
        bytesToHex(
          TransactionFactory.fromSerializedData(hexToBytes(raw)).hash()
        )
      );
    const { claim, response, requestId } = await send(2);
    const ref = claim();
    const accepted = await service.decideApproval(ref, 'confirm', {
      gasOverride: {
        gasLimit: '0xee01',
        maxFeePerGas: '0x70',
        maxPriorityFeePerGas: '0x3',
      },
      ...(scenario === 'missingConsent'
        ? {}
        : { payment: { method: 'native' as const } }),
    });
    if (scenario === 'direct') {
      await expect(response).resolves.toMatch(/^0x[0-9a-f]{64}$/);
      expect(accepted).toBe(true);
    } else {
      await expect(response).rejects.toMatchObject({ code: 4001 });
      expect(service.getRequest(requestId)?.status).toBe(
        scenario === 'missingConsent' ? 'rejected' : 'uncertain'
      );
    }
    expect(mockKeyrings.signTransaction).toHaveBeenCalledTimes(
      scenario === 'missingConsent' ? 0 : 1
    );
    expect(mockRpc).toHaveBeenCalledTimes(direct ? 1 : 0);
    expect(submit).toHaveBeenCalledTimes(
      direct || scenario === 'missingConsent' ? 0 : 1
    );
    expect(services.RPCService.requestDefaultRPC).not.toHaveBeenCalled();
  }
);
