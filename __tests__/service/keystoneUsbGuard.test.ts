import { UR, UREncoder } from '@ngraveio/bc-ur';
import KeystoneKeyring from '@/background/service/keyring/eth-keystone-keyring';

const encode = (hex: string) =>
  new UREncoder(new UR(Buffer.from(hex, 'hex'), 'eth-sign-request'), Infinity)
    .nextPart()
    .toUpperCase();

describe('Keystone USB signing', () => {
  const keyring: any = new KeystoneKeyring();
  const device = { signTransactionFromUr: jest.fn(async () => 'signed') };
  const setPending = (cbor?: string) =>
    keyring.getMemStore().updateState({
      sign: cbor
        ? {
            request: {
              requestId: '1',
              payload: { type: 'eth-sign-request', cbor },
            },
          }
        : {},
    });

  beforeEach(() => {
    device.signTransactionFromUr.mockClear();
    keyring.getKeystoneDevice = async () => device;
  });
  afterAll(() => setPending());

  it('refuses when no guarded request is pending', async () => {
    setPending();
    await expect(
      keyring.signTransactionUrViaUSB(encode('a10102'))
    ).rejects.toThrow('No matching sign request');
    expect(device.signTransactionFromUr).not.toHaveBeenCalled();
  });

  it('refuses a request other than the pending one', async () => {
    setPending('a10102');
    await expect(
      keyring.signTransactionUrViaUSB(encode('a10103'))
    ).rejects.toThrow('No matching sign request');
    expect(device.signTransactionFromUr).not.toHaveBeenCalled();
  });

  it('sends the pending request', async () => {
    setPending('a10102');
    const ur = encode('a10102');
    await expect(keyring.signTransactionUrViaUSB(ur)).resolves.toBe('signed');
    expect(device.signTransactionFromUr).toHaveBeenCalledWith(ur);
  });
});
