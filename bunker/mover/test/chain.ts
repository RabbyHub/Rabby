// A local anvil chain, anvil's published development keys, and the same
// transaction library Rabby uses (read from this repository's node_modules).
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Tx } from '../../../src/background/utils/mover/mover.ts';

const here = dirname(fileURLToPath(import.meta.url));
const { TransactionFactory } = createRequire(
  join(here, '../../../package.json')
)('@ethereumjs/tx');
const { Common, Hardfork } = createRequire(join(here, '../../../package.json'))(
  '@ethereumjs/common'
);
const MNEMONIC = 'test test test test test test test test test test test junk';
const cast = (...a: string[]) =>
  execFileSync('cast', a, { stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();

export const keys = Array.from({ length: 4 }, (_, i) =>
  cast('wallet', 'private-key', MNEMONIC, String(i))
);
export const accounts = keys.map((k) => cast('wallet', 'address', k));
export const fresh = (n: number) =>
  '0x' + n.toString(16).padStart(2, '0').repeat(20);

export const common = (chainId: number) =>
  Common.custom({ chainId }, { hardfork: Hardfork.London });
const hex = (v: bigint | number) => '0x' + BigInt(v).toString(16);
const bytes = (h: string) => Uint8Array.from(Buffer.from(h.slice(2), 'hex'));
const str = (b: Uint8Array) => '0x' + Buffer.from(b).toString('hex');

export const signWith = (key: string) => async (t: Tx) =>
  str(
    TransactionFactory.fromTxData(
      {
        type: 2,
        chainId: t.chainId,
        nonce: t.nonce,
        to: t.to,
        value: t.value,
        data: t.data,
        gasLimit: t.gas,
        maxFeePerGas: t.maxFee,
        maxPriorityFeePerGas: t.tip,
      },
      { common: common(t.chainId) }
    )
      .sign(bytes(key))
      .serialize()
  );

export const decodeFor = (chainId: number) => (
  raw: string
): Tx & { hash: string } => {
  const t = TransactionFactory.fromSerializedData(bytes(raw), {
    common: common(chainId),
  });
  if (t.type !== 2 || t.accessList.length)
    throw new Error('Unexpected transaction type');
  return {
    chainId: Number(t.chainId),
    from: t.getSenderAddress().toString(),
    nonce: Number(t.nonce),
    to: t.to.toString(),
    value: t.value,
    data: str(t.data),
    gas: t.gasLimit,
    maxFee: t.maxFeePerGas,
    tip: t.maxPriorityFeePerGas,
    hash: str(t.hash()),
  };
};

/** A published test key that has no history on mainnet, for the local copy of it. */
export const testKey = (i: number) => {
  const key = cast('wallet', 'private-key', MNEMONIC, String(i));
  return { key, address: cast('wallet', 'address', key) };
};
export const calldata = (sig: string, ...args: (string | bigint)[]) =>
  cast('calldata', sig, ...args.map(String));

export const startChain = async (port: number, ...more: string[]) => {
  const proc = spawn('anvil', [
    '--port',
    String(port),
    '--silent',
    '--mnemonic',
    MNEMONIC,
    ...more,
  ]);
  const rpc = async (method: string, params: unknown[] = []): Promise<any> => {
    const res = await fetch(`http://127.0.0.1:${port}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const r: any = await res.json();
    if (r.error) throw new Error(r.error.message);
    return r.result;
  };
  for (let i = 0; ; i++) {
    try {
      await rpc('eth_chainId');
      break;
    } catch (e) {
      if (i > 300) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const out = mkdtempSync(join(tmpdir(), 'mover-'));
  execFileSync(
    'forge',
    [
      'build',
      '--root',
      here,
      '--contracts',
      here,
      '--out',
      out,
      '--cache-path',
      join(out, 'cache'),
      '--use',
      '0.8.24',
      '--offline',
    ],
    { stdio: 'ignore' }
  );
  const code = (n: string) =>
    JSON.parse(readFileSync(join(out, 'Tokens.sol', `${n}.json`), 'utf8'))
      .bytecode.object;
  const word = (v: bigint | number) => BigInt(v).toString(16).padStart(64, '0');
  const codes = {
    Token20: code('Token20'),
    Nft721: code('Nft721'),
    Nft1155: code('Nft1155'),
  };
  rmSync(out, { recursive: true });
  const deploy = async (
    name: keyof typeof codes,
    ...args: (bigint | number)[]
  ): Promise<string> => {
    const hash = await rpc('eth_sendTransaction', [
      {
        from: accounts[0],
        data: codes[name] + args.map(word).join(''),
        gas: hex(3_000_000),
      },
    ]);
    for (;;) {
      const r = await rpc('eth_getTransactionReceipt', [hash]);
      if (r) return r.contractAddress;
      await new Promise((done) => setTimeout(done, 10));
    }
  };
  return { rpc, deploy, stop: () => proc.kill() };
};
export type Chain = Awaited<ReturnType<typeof startChain>>;
