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
import { consumeTerminalSignedReceipt } from '@/background/service/terminalSigning/signedReceiptVault';

beforeAll(() => {
  setTerminalHardwareExecutionEnabledForTesting(true);
});

afterAll(() => {
  setTerminalHardwareExecutionEnabledForTesting(false);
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
