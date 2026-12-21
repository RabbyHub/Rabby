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

async function send(type: 0 | 2) {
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
          nonce: 7,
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
