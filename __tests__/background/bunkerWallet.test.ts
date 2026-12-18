jest.mock('@/background/service/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

import { readFileSync } from 'fs';
import { resolve } from 'path';
import * as ts from 'typescript';
import { BunkerService } from '@/background/service/bunker';
import KeystoneKeyring from '@/background/service/keyring/eth-keystone-keyring';
import { scanExposure } from '@/background/utils/exposure';

// Run the real controller methods without booting every background service.
const NAMES = [
  'getBunkerStatus',
  'scanBunkerExposure',
  'retireBunkerAddress',
  'resetBunkerRecord',
  'setBunkerEnabled',
  'verifyPassword',
  'getEncryptionPublicKey',
];
const source = ts.createSourceFile(
  'wallet.ts',
  readFileSync(
    resolve(__dirname, '../../src/background/controller/wallet.ts'),
    'utf8'
  ),
  ts.ScriptTarget.Latest,
  true
);
const methods: string[] = [];
const visit = (node: ts.Node) => {
  if (
    ts.isPropertyDeclaration(node) &&
    NAMES.includes(node.name.getText(source))
  ) {
    methods.push(node.getText(source));
  }
  ts.forEachChild(node, visit);
};
visit(source);

const address = `0x${'11'.repeat(20)}`;

const setup = async (saved?: unknown) => {
  const disk: any = { bunker: saved };
  const bunkerService = new BunkerService({
    get: async (key) => disk[key],
    set: async (key, value) => {
      disk[key] = value;
    },
  });
  await bunkerService.init();
  const keyring = {
    getEncryptionPublicKey: jest.fn(async () => 'key'),
  };
  const counts: Record<string, string> = { eth: '0x0', custom: '0x1' };
  const signed: unknown[] = [];
  const scope = {
    bunkerService,
    scanExposure,
    signTextHistoryService: {
      getHistory: () => signed,
      isFull: () => signed.length >= 2,
    },
    KEYRING_CLASS: { GNOSIS: 'Gnosis', HARDWARE: { KEYSTONE: 'Keystone' } },
    ethErrors: {},
    t: (key: string) => key,
    keyringService: {
      verifyPassword: async (password: string) => {
        if (password !== 'right') throw new Error('Incorrect password');
      },
      getKeyringClassForType: () => KeystoneKeyring,
      getKeyringForAccount: async () => keyring,
    },
    getChainList: (net?: string) => [
      { name: 'Ethereum', serverId: 'eth' },
      ...(net === 'mainnet' ? [] : [{ name: 'Added', serverId: 'custom' }]),
    ],
    RPCService: {
      requestDefaultRPC: async ({ chainServerId }) => counts[chainServerId],
    },
    keyring,
  };
  const {
    outputText,
  } = ts.transpileModule(
    `class W { #getKeyringByType() { return keyring; } ${methods.join('\n')} }`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  );
  // eslint-disable-next-line no-new-func
  const wallet = new Function(
    ...Object.keys(scope),
    `${outputText}; return new W();`
  )(...Object.values(scope));
  return { wallet, bunkerService, keyring, counts, signed };
};

test('every method under test was found in the controller', () => {
  expect(methods).toHaveLength(NAMES.length);
});

test('an added network cannot unseal an address', async () => {
  const { wallet, bunkerService } = await setup();
  const scan = await wallet.scanBunkerExposure(address);
  expect(scan).toEqual({ exposed: false, checked: 1, failed: [] });
  expect(bunkerService.reasonFor(address)).toBeUndefined();
  // The page can say what was checked without asking again.
  expect(wallet.getBunkerStatus(address).checked).toMatchObject({
    networks: 1,
    failed: 0,
  });
});

test('a transaction on a built-in network is recorded', async () => {
  const { wallet, bunkerService, counts } = await setup();
  counts.eth = '0x2';
  await wallet.scanBunkerExposure(address);
  expect(bunkerService.reasonFor(address)).toBe('nonce');
});

test('messages signed for websites are reported, and do not unseal', async () => {
  const { wallet, bunkerService, signed } = await setup();
  signed.push({ text: 'Sign in' });
  expect(wallet.getBunkerStatus(address)).toEqual({
    damaged: false,
    enabled: false,
    sealed: false,
    reason: undefined,
    checked: undefined,
    messages: 1,
    historyFull: false,
  });
  signed.push({ text: 'Sign in again' });
  expect(wallet.getBunkerStatus(address).historyFull).toBe(true);
  await wallet.scanBunkerExposure(address);
  expect(bunkerService.reasonFor(address)).toBeUndefined();
});

test('a wrong password changes nothing', async () => {
  const { wallet, bunkerService } = await setup();
  await expect(wallet.setBunkerEnabled('wrong', true)).rejects.toThrow();
  expect(bunkerService.isEnabled()).toBe(false);
  await wallet.setBunkerEnabled('right', true);
  await expect(wallet.setBunkerEnabled('wrong', false)).rejects.toThrow();
  await expect(wallet.retireBunkerAddress('wrong', address)).rejects.toThrow();
  expect(bunkerService.isEnabled()).toBe(true);
  expect(bunkerService.reasonFor(address)).toBeUndefined();
});

test('turning the mode on cancels a waiting Keystone request', async () => {
  const { wallet } = await setup();
  const interaction = new KeystoneKeyring().getInteraction() as any;
  const keystone = new KeystoneKeyring() as any;
  const waiting = interaction.requestSignature({
    toUR: () => ({ type: 'eth-sign-request', cbor: Buffer.from('a1', 'hex') }),
    getRequestId: () => Buffer.from('11111111111141118111111111111111', 'hex'),
  });
  const cancelled = expect(waiting).rejects.toThrow('Tx_canceled');
  expect(keystone.getMemStore().getState().sign.request).toBeTruthy();
  await wallet.setBunkerEnabled('right', true);
  await cancelled;
  expect(keystone.getMemStore().getState().sign?.request).toBeFalsy();
});

test('the encryption key is refused when sealed and recorded when not', async () => {
  const { wallet, bunkerService, keyring } = await setup();
  await bunkerService.setEnabled(true);
  const ask = () => wallet.getEncryptionPublicKey({ address, type: 'x' });
  await expect(ask()).rejects.toThrow('page.bunker.refused');
  expect(keyring.getEncryptionPublicKey).not.toHaveBeenCalled();
  await bunkerService.setEnabled(false);
  await expect(ask()).resolves.toBe('key');
  expect(bunkerService.reasonFor(address)).toBe('signed');
});

test('the status says whether a signature would be refused', async () => {
  const { wallet } = await setup();
  expect(wallet.getBunkerStatus(address)).toMatchObject({
    damaged: false,
    sealed: false,
  });
  await wallet.setBunkerEnabled('right', true);
  expect(wallet.getBunkerStatus(address).sealed).toBe(true);
  await wallet.retireBunkerAddress('right', address);
  expect(wallet.getBunkerStatus(address).sealed).toBe(false);
});

test('a damaged record is reported, and only the password replaces it', async () => {
  const error = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  const { wallet, bunkerService } = await setup({ enabled: 'yes' });
  expect(wallet.getBunkerStatus(address)).toMatchObject({
    damaged: true,
    sealed: true,
  });
  await expect(wallet.resetBunkerRecord('wrong')).rejects.toThrow();
  expect(bunkerService.isLoaded()).toBe(false);
  await wallet.resetBunkerRecord('right');
  expect(wallet.getBunkerStatus(address)).toMatchObject({
    damaged: false,
    enabled: true,
    sealed: true,
  });
  error.mockRestore();
});

test('a published encryption key counts as a signature', async () => {
  const { wallet, bunkerService } = await setup();
  await wallet.getEncryptionPublicKey({ address, type: 'HD Key Tree' });
  expect(bunkerService.reasonFor(address)).toBe('signed');
});
