// Stands in for the keyring's password encryption: keeps the last map.
let mockEncrypted: Record<string, string> = {};
const mockEncryptWithPassword = jest.fn(
  async (vaults: Record<string, string>) => {
    mockEncrypted = { ...vaults };
    return 'encrypted';
  }
);

jest.mock('background/utils', () => ({
  createPersistStore: jest.fn(
    async ({ template }: { template: Record<string, unknown> }) => ({
      ...template,
    })
  ),
}));

jest.mock('@/background/service', () => ({
  keyringService: {
    get encryptWithPassword() {
      return mockEncryptWithPassword;
    },
    decryptWithPassword: jest.fn(async () => ({ ...mockEncrypted })),
    isUnlocked: () => true,
  },
}));

jest.mock('@/eventBus', () => ({
  __esModule: true,
  default: { emit: jest.fn(), addEventListener: jest.fn() },
}));

jest.mock('@/constant', () => ({ EVENTS: {} }));

import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import perpsService from '@/background/service/perps';

// Derives the address with @noble directly, independent of the helpers
// perps.ts uses.
const addressOf = (vault: string) => {
  const publicKey = secp256k1.getPublicKey(
    hexToBytes(vault.replace(/^0x/, '')),
    false
  );
  return `0x${bytesToHex(keccak_256(publicKey.slice(1)).slice(-20))}`;
};

const deriveAgentAddress = (vault: string): string =>
  ((perpsService as unknown) as {
    deriveAgentAddress: (vault: string) => string;
  }).deriveAgentAddress(vault);

describe('perpsService agent wallet keys', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockEncrypted = {};
    await perpsService.init();
  });

  it('derives the address of a known key, with or without 0x', () => {
    const key = `${'00'.repeat(31)}01`;
    const expected = '0x7e5f4552091a69125d5dfcb7b8c2659029395bdf';
    expect(deriveAgentAddress(`0x${key}`)).toBe(expected);
    expect(deriveAgentAddress(key)).toBe(expected);
  });

  it('rejects a vault that is not a valid private key', () => {
    expect(() => deriveAgentAddress(`0x${'00'.repeat(32)}`)).toThrow();
  });

  it('creates a random 32-byte vault and stores its address', async () => {
    const master = '0x00000000000000000000000000000000000000AA';
    const first = await perpsService.createAgentWallet(master);
    const second = await perpsService.createAgentWallet(master);

    expect(first.vault).toMatch(/^0x[0-9a-f]{64}$/);
    expect(second.vault).not.toBe(first.vault);
    expect(first.agentAddress).toBe(addressOf(first.vault));
    expect(second.agentAddress).toBe(addressOf(second.vault));
    expect(mockEncryptWithPassword).toHaveBeenLastCalledWith(
      { [master.toLowerCase()]: second.vault },
      true,
      'perps'
    );
  });
});
