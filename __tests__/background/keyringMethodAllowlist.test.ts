import fs from 'fs';
import path from 'path';

const wallet = fs.readFileSync(
  path.resolve(__dirname, '../../src/background/controller/wallet.ts'),
  'utf8'
);

describe('keyring methods the UI can call by name', () => {
  it('every method-by-name call in the wallet controller is allowlisted', () => {
    const calls = wallet.split(/keyring\[methodName\]\.call/).length - 1;
    const checks =
      wallet.split(/REQUEST_KEYRING_METHOD_ALLOWLIST\.has\(methodName\)/)
        .length - 1;
    expect(calls).toBe(2);
    expect(checks).toBe(calls);
  });

  it('the allowlist has no signing method except the checked Keystone one', () => {
    const list = wallet.match(
      /REQUEST_KEYRING_METHOD_ALLOWLIST = new Set\(\[([\s\S]*?)\]\)/
    )![1];
    expect(list.match(/'(sign|export|decrypt)\w*'/g)).toEqual([
      "'exportCurrentSignRequestIdIfExist'",
      "'signTransactionUrViaUSB'",
    ]);
  });
});
