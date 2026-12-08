import { EventEmitter } from 'events';
import HdKeyring from '@rabby-wallet/eth-hd-keyring';
import { TransactionFactory } from '@ethereumjs/tx';
import { hexToBytes } from '@ethereumjs/util';

jest.mock('@/background/service/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

// A published test phrase. Never use it for real funds.
const PHRASE = 'test test test test test test test test test test test junk';
const ETH = 10n ** 18n;

const events = new EventEmitter();
const keyring: any = new HdKeyring({ mnemonic: PHRASE, activeIndexes: [0] });
const [FROM] = keyring._addressFromIndex(0);
const [SECOND] = keyring._addressFromIndex(1);
const [THIRD] = keyring._addressFromIndex(2);

jest.mock('@/background/service/keyring', () => ({
  __esModule: true,
  default: {
    keyrings: [],
    on: (name: string, fn: () => void) => events.on(name, fn),
    getKeyringClassForType: () => HdKeyring,
    persistAllKeyrings: jest.fn(async () => true),
    // The keyring's own signTransaction, with the key copied into a
    // Uint8Array of this test window (jsdom rejects Node's Buffer).
    signTransaction: (k: any, tx: any, from: string) =>
      tx.sign(Uint8Array.from(k.getPrivateKeyFor(from))),
  },
}));

// What this copy of Rabby knows about website use, by lowercase address.
const web = { signed: [] as string[], connected: [] as string[] };
jest.mock('@/background/service/signTextHistory', () => ({
  __esModule: true,
  default: {
    getHistory: (address: string) =>
      web.signed.includes(address.toLowerCase()) ? [{}] : [],
  },
}));
jest.mock('@/background/service/permission', () => ({
  __esModule: true,
  default: {
    getConnectedSites: () =>
      web.connected.map((address) => ({ account: { address } })),
  },
}));

// One built-in network with a stored node, one that is read through Rabby's
// server (matic), and one whose reads through that server fail (xdai).
const chains = [
  { id: 1, serverId: 'eth', enum: 'ETH' },
  { id: 100, serverId: 'xdai', enum: 'GNOSIS' },
  { id: 137, serverId: 'matic', enum: 'POLYGON' },
  // Not built in: the mover has no node for it.
  { id: 5, serverId: 'goerli', enum: 'GOERLI', isTestnet: true },
];
const server = { calls: [] as any[], down: false, nodeDown: false };
// Stands in for the extension's storage.
const disk: Record<string, any> = {};
jest.mock('background/webapi', () => ({
  __esModule: true,
  storage: {
    get: async (key: string) => disk[key],
    set: async (key: string, value: any) => {
      disk[key] = value;
    },
  },
}));
jest.mock('@/utils/chain', () => ({
  ...jest.requireActual('@/utils/chain'),
  findChain: ({ id }: { id: number }) => chains.find((c) => c.id === id),
  getChainList: () => chains.filter((c) => !c.isTestnet),
}));

jest.mock('@/background/service/openapi', () => ({
  __esModule: true,
  default: {
    gasMarketV2: async () => [
      { level: 'normal', price: 3_000_000_000, priority_price: 1_000_000_000 },
    ],
    ethRpc: async (serverId: string, arg: any) => {
      server.calls.push({ serverId, ...arg });
      if (serverId !== 'matic' || server.down) throw new Error('timeout');
      return answer(arg.method, arg.params);
    },
  },
}));

// A tiny chain: enough answers for one native transfer.
const net = {
  counts: {} as Record<string, number>,
  balances: {} as Record<string, bigint>,
  sent: [] as string[],
};
const quantity = (value: bigint | number) => '0x' + BigInt(value).toString(16);
const answer = (method: string, params: any[]) => {
  const who = String(params[0]).toLowerCase();
  switch (method) {
    case 'eth_chainId':
      return '0x1';
    case 'eth_getBlockByNumber':
      return {
        number: '0x10',
        hash: '0xaa',
        timestamp: quantity(Math.floor(Date.now() / 1000)),
      };
    case 'eth_getTransactionCount':
      return quantity(net.counts[who] || 0);
    case 'eth_getCode':
      return '0x';
    case 'eth_getBalance':
      return quantity(net.balances[who] || 0n);
    case 'eth_estimateGas':
      return '0x5208';
    case 'eth_sendRawTransaction':
      net.sent.push(params[0]);
      return '0x00';
    default:
      return null;
  }
};
jest.mock('@/background/service/rpc', () => ({
  __esModule: true,
  default: {
    getDefaultRPC: (serverId: string) =>
      serverId === 'eth' ? { rpcUrl: ['https://rpc.example'] } : undefined,
    defaultRPCRequest: async (_url: string, method: string, params: any[]) => {
      if (server.nodeDown) throw new Error('timeout of 10000ms exceeded');
      return answer(method, params);
    },
  },
}));

import keyringService from '@/background/service/keyring';
import bunkerService from '@/background/service/bunker';
import moverService from '@/background/service/mover';

const native = { kind: 'native' as const };

beforeAll(async () => {
  (keyringService as any).keyrings.push(keyring);
  await bunkerService.init();
});

beforeEach(async () => {
  (bunkerService as any).state = { enabled: true, seen: {} };
  await bunkerService.markExposed(FROM, 'retired');
  net.counts = { [FROM.toLowerCase()]: 5 };
  net.balances = { [FROM.toLowerCase()]: ETH };
  net.sent = [];
  web.signed = [];
  web.connected = [];
  server.calls = [];
  server.down = server.nodeDown = false;
  Object.keys(disk).forEach((key) => delete disk[key]);
  keyring.accounts
    .filter((account: string) => account !== FROM.toLowerCase())
    .forEach((account: string) => keyring.removeAccount(account));
  moverService.reset();
});

test('bunker mode must be on, so the new address stays sealed', async () => {
  await bunkerService.setEnabled(false);
  await expect(moverService.findDestination(FROM, [100])).rejects.toThrow(
    'Turn on bunker mode first'
  );
});

test('a network that cannot be checked blocks the address until accepted', async () => {
  await expect(moverService.findDestination(FROM)).rejects.toThrow(
    'Could not check chains 100'
  );
  expect(keyring.accounts).toHaveLength(1);
});

test('the destination is the next unused address of the same seed phrase', async () => {
  net.counts[SECOND.toLowerCase()] = 1; // someone used it before
  const found = await moverService.findDestination(FROM, [100]);
  expect(found).toEqual({ address: THIRD, index: 3 });
  expect(keyring.accounts).toContain(THIRD.toLowerCase());
  expect(keyringService.persistAllKeyrings).toHaveBeenCalled();
  // Found, not exposed: the seal has no record of it.
  expect(bunkerService.reasonFor(THIRD)).toBeUndefined();
});

test('an address a website has seen is not a destination', async () => {
  web.signed = [SECOND.toLowerCase()]; // signed a login, sent nothing
  web.connected = [THIRD.toLowerCase()];
  const found = await moverService.findDestination(FROM, [100]);
  expect(found.index).toBe(4);
});

test('only a seed phrase address can be the source', async () => {
  await expect(
    moverService.findDestination(`0x${'11'.repeat(20)}`, [100])
  ).rejects.toThrow('Only seed phrase addresses');
});

test('a transfer goes only to that destination, signed by the old address', async () => {
  await moverService.findDestination(FROM, [100]);
  const keepNative = ETH / 10n;
  const plan = await moverService.plan({
    chainId: 1,
    asset: native,
    keepNative: keepNative.toString(),
  });
  const fee = 21_000n * 5n * 3_000_000_000n; // gas with its margin, at the max fee
  expect(plan).toEqual({
    from: FROM,
    to: SECOND,
    chainId: 1,
    nonce: 5,
    amount: (ETH - keepNative - fee / 4n).toString(),
    maxFeeCost: (fee / 4n).toString(),
  });

  const { hash, error } = await moverService.send();
  expect(error).toBeUndefined();
  expect(net.sent).toHaveLength(1);
  const tx: any = TransactionFactory.fromSerializedData(
    hexToBytes(net.sent[0])
  );
  expect(tx.to.toString()).toBe(SECOND.toLowerCase());
  expect(tx.getSenderAddress().toString()).toBe(FROM.toLowerCase());
  expect(tx.value.toString()).toBe(plan.amount);
  expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
  // The new address signed nothing and stays unrecorded.
  expect(bunkerService.reasonFor(SECOND)).toBeUndefined();
  // One plan, one signature.
  await expect(moverService.send()).rejects.toThrow('Plan the transfer first');
});

test('a source that is still sealed is refused', async () => {
  await moverService.findDestination(FROM, [100]);
  (bunkerService as any).state = { enabled: true, seen: {} };
  await expect(
    moverService.plan({ chainId: 1, asset: native, keepNative: '0' })
  ).rejects.toThrow('Retire this address first');
});

test('a lock drops the destination and the plan', async () => {
  await moverService.findDestination(FROM, [100]);
  await moverService.plan({ chainId: 1, asset: native, keepNative: '0' });
  events.emit('lock');
  await expect(moverService.send()).rejects.toThrow('Plan the transfer first');
  await expect(
    moverService.plan({ chainId: 1, asset: native, keepNative: '0' })
  ).rejects.toThrow('Find the new address first');
});

test("a network with no stored node is read through Rabby's server", async () => {
  await moverService.findDestination(FROM, [100]);
  const call = server.calls.find((item) => item.serverId === 'matic');
  expect(call).toMatchObject({
    method: 'eth_getTransactionCount',
    params: [SECOND, 'latest'],
  });
  expect(call.origin).toBe(encodeURIComponent(location.origin));
  // A used address there is found too.
  moverService.reset();
  server.down = true;
  await expect(moverService.findDestination(FROM, [100])).rejects.toThrow(
    'Could not check chains 137'
  );
});

test('silence and a missing node are told apart', async () => {
  await moverService.findDestination(FROM, [100]);
  server.nodeDown = true;
  await expect(
    moverService.plan({ chainId: 1, asset: native, keepNative: '0' })
  ).rejects.toThrow('The network did not answer, try again');
  await expect(
    moverService.plan({ chainId: 5, asset: native, keepNative: '0' })
  ).rejects.toThrow('No node is set up for this network');
});

test('a second search proves the same address again and adds none', async () => {
  const first = await moverService.findDestination(FROM, [100]);
  moverService.reset(); // a reload, or a lock
  const again = await moverService.findDestination(FROM, [100]);
  expect(again).toEqual(first);
  expect(keyring.accounts).toHaveLength(2);
  // Once that address is used, the search moves on.
  net.counts[SECOND.toLowerCase()] = 1;
  const next = await moverService.findDestination(FROM, [100]);
  expect(next).toEqual({ address: THIRD, index: 3 });
});

test('a saved index is only a hint', async () => {
  // Written by some window: an address this wallet never added.
  disk.bunkerMoveTo = { [FROM.toLowerCase()]: 7 };
  const found = await moverService.findDestination(FROM, [100]);
  expect(found).toEqual({ address: SECOND, index: 2 });
  disk.bunkerMoveTo = { [FROM.toLowerCase()]: 0 }; // the source itself
  moverService.reset();
  expect((await moverService.findDestination(FROM, [100])).index).toBe(3);
});

test('the new address is recorded as checked, and stays sealed', async () => {
  const found = await moverService.findDestination(FROM, [100]);
  expect(
    (bunkerService as any).state.checked[found.address.toLowerCase()]
  ).toMatchObject({ networks: 3, failed: 1 });
  expect(bunkerService.reasonFor(found.address)).toBeUndefined();
});
