/** @jest-environment node */
import { createRequire } from 'module';
import { satisfies } from 'semver';
import { SignTypedDataVersion, TypedDataUtils } from '@metamask/eth-sig-util';

// Resolve the peer from the plugin, just as it is loaded by the keyring.
const keyringRequire = createRequire(
  require.resolve('@rabby-wallet/eth-trezor-keyring')
);
const plugin = '@trezor/connect-plugin-ethereum';
const pluginRequire = createRequire(keyringRequire.resolve(plugin));
const { transformTypedData } = keyringRequire(plugin);

const types = {
  EIP712Domain: [{ name: 'chainId', type: 'uint256' }],
  Mail: [
    { name: 'count', type: 'uint256' },
    { name: 'delta', type: 'int32' },
  ],
};
const mail = (count: string) => ({
  types,
  primaryType: 'Mail',
  domain: { chainId: 1 },
  message: { count, delta: '-7' },
});

describe('Trezor EIP-712 encoding', () => {
  it('provides the plugin with a compatible eth-sig-util', () => {
    const peer = '@metamask/eth-sig-util';
    const peerRequire = createRequire(pluginRequire.resolve(peer));
    const { version } = peerRequire('../package.json');
    const { peerDependencies } = pluginRequire('../package.json');
    expect(satisfies(version, peerDependencies[peer])).toBe(true);
  });

  it('rejects fractional integers before passing hashes to the bridge', () => {
    expect(() => transformTypedData(mail('1.5'), true)).toThrow();
  });

  it.each(['42', '0x2a'])('matches the wallet hashes for %s', (count) => {
    const data = mail(count);
    const { V4 } = SignTypedDataVersion;
    const { hashStruct } = TypedDataUtils;
    const result = transformTypedData(data, true);
    expect(result.domain_separator_hash).toBe(
      hashStruct('EIP712Domain', data.domain, types, V4).toString('hex')
    );
    expect(result.message_hash).toBe(
      hashStruct('Mail', data.message, types, V4).toString('hex')
    );
  });
});
