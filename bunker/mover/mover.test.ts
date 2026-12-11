// Run from bunker/mover: node --test mover.test.ts
// Needs Node 22.18+, Foundry (anvil, cast, forge with solc 0.8.24) and this repository's node_modules.
// Everything runs on a local chain with anvil's published development keys.
import test, { after, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  Mover,
  Destination,
  encode,
} from '../../src/background/utils/mover/mover.ts';
import type {
  Asset,
  Deps,
  Fees,
  Request,
  Step,
} from '../../src/background/utils/mover/mover.ts';
import { BunkerService } from './test/seal.ts';
import {
  accounts,
  keys,
  fresh,
  signWith,
  decodeFor,
  startChain,
} from './test/chain.ts';
import type { Chain } from './test/chain.ts';

const ID = 31337;
const [A, , THIEF] = accounts;
const NEW = fresh(0xb2);
const ETH = 10n ** 18n;
const native: Asset = { kind: 'native' };
const erc20 = (token: string): Asset => ({ kind: 'erc20', token });
const fees: Fees = {
  maxFee: 3_000_000_000n,
  tip: 1_000_000_000n,
  l1: 0n,
  limit: ETH,
};
const higher: Fees = { ...fees, maxFee: 6_000_000_000n, tip: 2_000_000_000n };
const OK = 0,
  FALSE = 1,
  PAUSED = 2,
  FEE = 3,
  LIES = 4,
  NO_RETURN = 5,
  LEAVES_ONE = 6; // Token20 modes

let chain: Chain;
let snap: string;
before(async () => {
  chain = await startChain(18_645);
});
after(() => chain.stop());
beforeEach(async () => {
  snap = await chain.rpc('evm_snapshot');
  await chain.rpc('evm_setAutomine', [false]);
});
afterEach(async () => {
  for (const a of accounts)
    await chain.rpc('anvil_removePoolTransactions', [a]);
  await chain.rpc('evm_revert', [snap]);
  await chain.rpc('evm_setAutomine', [true]);
});

const mine = () => chain.rpc('evm_mine');
/** Deploys need mining at once; the tests themselves mine by hand. */
const deploy = async (...a: Parameters<Chain['deploy']>) => {
  await chain.rpc('evm_setAutomine', [true]);
  const at = await chain.deploy(...a);
  await chain.rpc('evm_setAutomine', [false]);
  return at;
};
const pad = (v: bigint | number | string) =>
  BigInt(v).toString(16).padStart(64, '0');
const setMode = async (token: string, mode: number) => {
  await chain.rpc('eth_sendTransaction', [
    { from: THIEF, to: token, data: '0x24b8ba5f' + pad(mode) },
  ]);
  await mine();
};

/** A wallet: the real seal, the real transaction library, and a log of what it did. */
const wallet = async (over: Partial<Deps> = {}, exposed = [A]) => {
  const disk: any = {};
  const bunker = new BunkerService({
    get: async (k) => disk[k],
    set: async (k, v) => {
      disk[k] = v;
    },
  });
  await bunker.init();
  await bunker.setEnabled(true);
  for (const a of exposed) await bunker.markExposed(a, 'nonce');
  const log: string[] = [];
  const deps: Deps = {
    rpc: () => async (m, p) => {
      if (m === 'eth_sendRawTransaction') log.push('send');
      return chain.rpc(m, p);
    },
    nativeTwins: () => [fresh(0xab).toUpperCase().replace('X', 'x')],
    reasonFor: bunker.reasonFor,
    refuse: async () => undefined,
    sign: async (tx) => {
      await bunker.beforeSign(tx.from);
      log.push('sign');
      return signWith(keys[0])(tx);
    },
    decode: decodeFor(ID),
    ...over,
  };
  const mover = new Mover(deps);
  const to = await Destination.prove(deps, NEW, async () => NEW, [ID]);
  /** `keep` is of the asset moved, native or token. */
  const req = (
    asset: Asset,
    keep = 0n,
    f = fees,
    more: Partial<Request> = {}
  ): Request => ({
    chainId: ID,
    from: A,
    to,
    asset,
    fees: f,
    ...(asset.kind === 'native'
      ? { keepNative: keep }
      : { keep, keepNative: 0n }),
    ...more,
  });
  const plan = (...a: Parameters<typeof req>) => mover.plan(req(...a));
  const signed = async (...a: Parameters<typeof plan>) =>
    mover.sign(await plan(...a));
  const move = async (...a: Parameters<typeof plan>) => {
    const s = await signed(...a);
    assert.equal(await mover.send(s), undefined);
    await mine();
    return { s, outcome: await mover.outcome(s) };
  };
  const where = async (asset: Asset) => {
    const x = await mover.whereIs(ID, A, to, asset);
    return [x.old, x.new];
  };
  return { mover, deps, bunker, log, to, req, plan, signed, move, where };
};
/** The same wallet with one network method answering differently. */
const withRpc = (
  w: Awaited<ReturnType<typeof wallet>>,
  method: string,
  change: (reply: any, p: any) => any
) =>
  new Mover({
    ...w.deps,
    rpc: () => async (m, p) =>
      m === method ? change(await chain.rpc(m, p), p) : chain.rpc(m, p),
  });

// ---------------------------------------------------------------- the job

test('empty an address: tokens, NFTs, then native coin, all to the new address', async () => {
  const assets: [Asset, bigint][] = [
    [erc20(await deploy('Token20', 1000n, OK)), 1000n],
    [erc20(await deploy('Token20', 77n, NO_RETURN)), 77n],
    [{ kind: 'erc721', token: await deploy('Nft721', 9n), id: 9n }, 1n],
    [{ kind: 'erc1155', token: await deploy('Nft1155', 4n, 30n), id: 4n }, 30n],
  ];
  const w = await wallet();
  for (const [asset, n] of assets) {
    assert.equal((await w.move(asset)).outcome, 'arrived');
    assert.deepEqual(await w.where(asset), [0n, n]);
    await assert.rejects(w.plan(asset), /Nothing to move at block/);
  }
  assert.equal((await w.move(native)).outcome, 'arrived');
  const [old, now] = (await w.where(native)) as bigint[];
  assert.ok(old < ETH / 1000n && now > 9999n * ETH - ETH / 100n);
  await assert.rejects(w.plan(native), /fee|Nothing/); // dust is left, not chased
});

test('start spending: the savings leave and the kept amounts stay', async () => {
  const token = erc20(await deploy('Token20', 1000n, OK));
  const w = await wallet();
  await w.move(token, 40n);
  await w.move(native, ETH);
  assert.deepEqual(await w.where(token), [40n, 960n]);
  const [old] = (await w.where(native)) as bigint[];
  assert.ok(old >= ETH && old < ETH + ETH / 1000n);
  await assert.rejects(w.plan(token, 40n), /Nothing to move/);
});

test('it only ever makes four kinds of transaction, all paying the new address', async () => {
  const w = await wallet();
  const assets: Asset[] = [
    native,
    erc20(await deploy('Token20', 1000n, OK)),
    { kind: 'erc721', token: await deploy('Nft721', 3n), id: 3n },
    { kind: 'erc1155', token: await deploy('Nft1155', 8n, 20n), id: 8n },
  ];
  const ends = [0, 0, 1, 1]; // which argument is the recipient
  for (const [i, asset] of assets.entries()) {
    const { raw } = await w.signed(asset);
    const tx = w.deps.decode(raw);
    assert.equal(
      tx.data.slice(0, 10),
      ['0x', '0xa9059cbb', '0x42842e0e', '0xf242432a'][i]
    );
    const paid = i
      ? '0x' + tx.data.slice(10 + ends[i] * 64, 74 + ends[i] * 64).slice(24)
      : tx.to;
    assert.equal(paid, NEW);
    assert.equal(tx.value > 0n, i === 0);
  }
});

// ------------------------------------------------- wrong or exposed destination

test('a destination that the backup does not give is refused', async () => {
  const { deps } = await wallet();
  await assert.rejects(
    Destination.prove(deps, NEW, async () => fresh(0xb3), [ID]),
    /backup gives a different/
  );
});

test('a destination in the seal record is refused, even if only attempted', async () => {
  const w = await wallet();
  await w.bunker.setEnabled(false);
  await w.bunker.beforeSign(fresh(7));
  await assert.rejects(
    Destination.prove(w.deps, fresh(7), async () => fresh(7), [ID]),
    /recorded as exposed/
  );
});

test('a destination with a transaction or code on any chain is refused', async () => {
  const { deps } = await wallet();
  for (const [m, v] of [
    ['anvil_setNonce', '0x1'],
    ['anvil_setCode', '0x00'],
  ]) {
    const at = fresh(m.length);
    await chain.rpc(m, [at, v]);
    const two: Deps = {
      ...deps,
      rpc: (id) =>
        id === 2
          ? chain.rpc
          : async (x) => (x === 'eth_getCode' ? '0x' : '0x0'),
    };
    await assert.rejects(
      Destination.prove(two, at, async () => at, [1, 2]),
      /already used on chain 2/
    );
  }
});

test('a chain that cannot be checked blocks the destination until accepted by name', async () => {
  const { deps } = await wallet();
  for (const bad of [
    undefined,
    null,
    '',
    '0x',
    {},
    { jsonrpc: '2.0', result: null },
  ]) {
    const d: Deps = {
      ...deps,
      rpc: (id) => (id === 5 ? async () => bad : chain.rpc),
    };
    await assert.rejects(
      Destination.prove(d, NEW, async () => NEW, [ID, 5]),
      /Could not check chains 5/
    );
    await Destination.prove(d, NEW, async () => NEW, [ID, 5], [5]);
  }
});

test('a destination used or exposed after it was proven is refused, and nothing is signed', async () => {
  const w = await wallet();
  const step = await w.plan(native);
  for (const [m, v, undo] of [
    ['anvil_setNonce', '0x1', '0x0'],
    ['anvil_setCode', '0x00', '0x'],
  ]) {
    await chain.rpc(m, [NEW, v]);
    await mine();
    await assert.rejects(w.plan(native), /already used on this chain/);
    await chain.rpc(m, [NEW, undo]);
    await mine();
  }
  await w.bunker.markExposed(NEW, 'imported');
  await assert.rejects(w.mover.sign(step), /now recorded as exposed/);
  assert.deepEqual(w.log, []);
});

test('an address that was not proven cannot be a destination', async () => {
  const w = await wallet();
  const fake = { address: THIEF } as any;
  await assert.rejects(
    w.mover.plan(w.req(native, 0n, fees, { to: fake })),
    /Not a proven/
  );
  await assert.rejects(
    w.mover.sign({ ...(await w.plan(native)), to: fake }),
    /Not a proven/
  );
});

test('a sealed source is refused until it is retired; a cancelled attempt is not enough', async () => {
  const w = await wallet({}, []);
  await assert.rejects(w.plan(native), /Retire this address first/);
  await w.bunker.setEnabled(false);
  await w.bunker.beforeSign(A);
  await assert.rejects(w.plan(native), /Retire this address first/);
  await w.bunker.markExposed(A, 'retired');
  assert.equal((await w.plan(native)).nonce, 0);
});

// ---------------------------------------------------------------- signing

test('a device that refuses: nothing is broadcast', async () => {
  const w = await wallet({
    sign: async () => {
      throw new Error('unplugged');
    },
  });
  await assert.rejects(w.signed(native), /unplugged/);
  assert.deepEqual(w.log, []);
});

test('a signer that changes any field is refused, and nothing is broadcast', async () => {
  const token = erc20(await deploy('Token20', 5n, OK));
  const stolen = encode({
    ...(await (await wallet()).plan(token)),
    to: { address: THIEF },
  } as Step).data;
  const changes = [
    { to: THIEF },
    { value: 1n },
    { nonce: 99 },
    { gas: 1n },
    { maxFee: ETH },
    { tip: 2n },
    { chainId: 1 },
    { data: stolen },
  ];
  for (const change of changes) {
    const w = await wallet({
      sign: (tx) => signWith(keys[0])({ ...tx, ...change }),
    });
    await assert.rejects(
      w.signed(token),
      /signer changed|chain ?id/i,
      Object.keys(change)[0]
    );
    assert.deepEqual(w.log, []);
  }
  await assert.rejects(
    (await wallet({ sign: signWith(keys[1]) })).signed(token),
    /signer changed from/
  );
});

test('only bytes that sign() compared can be sent', async () => {
  const w = await wallet();
  const s = await w.signed(native);
  const raw = await signWith(keys[0])({ ...w.deps.decode(s.raw), to: THIEF });
  await assert.rejects(w.mover.send({ ...s, raw }), /Only bytes checked/);
  assert.throws(() => {
    (s as any).raw = raw;
  }, TypeError);
  assert.equal(w.log.includes('send'), false);
});

// ------------------------------- reverted, dropped, replaced, interrupted

test('reverted: the asset is still at the old address, and can be planned again', async () => {
  const at = await deploy('Token20', 500n, OK);
  const w = await wallet();
  const s = await w.signed(erc20(at));
  await setMode(at, PAUSED);
  await w.mover.send(s);
  await mine();
  assert.equal(await w.mover.outcome(s), 'reverted');
  assert.deepEqual(await w.where(erc20(at)), [500n, 0n]);
  await assert.rejects(w.plan(erc20(at)), /paused|revert/);
  await setMode(at, OK);
  assert.equal((await w.move(erc20(at))).outcome, 'arrived');
});

test('dropped: it stays waiting, and planning again reuses the same nonce', async () => {
  const w = await wallet();
  const s = await w.signed(native);
  await w.mover.send(s);
  await chain.rpc('anvil_dropTransaction', [s.hash]);
  await mine();
  assert.equal(await w.mover.outcome(s), 'waiting');
  assert.equal((await w.plan(native)).nonce, s.step.nonce);
  await w.mover.send(s);
  await mine(); // sending the same bytes again also works
  assert.equal(await w.mover.outcome(s), 'arrived');
});

test('stuck: a new plan needs "replace", and only one of the two can land', async () => {
  const token = erc20(await deploy('Token20', 100n, OK));
  const w = await wallet();
  const first = await w.signed(token, 60n);
  await w.mover.send(first);
  await assert.rejects(w.plan(token, 60n, higher), /still waiting/);
  const second = await w.signed(token, 60n, higher, { replace: true });
  await w.mover.send(second);
  await mine();
  assert.notEqual(await w.mover.outcome(first), 'arrived');
  assert.equal(await w.mover.outcome(second), 'arrived');
  await w.mover.send(first);
  await mine(); // an old copy turning up later changes nothing
  assert.deepEqual(await w.where(token), [60n, 40n]);
});

test('replacing with another asset, amount or destination: exactly one lands', async () => {
  const [x, y] = [
    await deploy('Token20', 100n, OK),
    await deploy('Token20', 100n, OK),
  ].map(erc20);
  const w = await wallet();
  const other = await Destination.prove(
    w.deps,
    fresh(0xc3),
    async () => fresh(0xc3),
    [ID]
  );
  const tries = [
    { asset: x, keep: 60n },
    { asset: x, keep: 10n },
    { asset: y, keep: 60n },
    { asset: x, keep: 60n, to: other },
  ];
  const all = [];
  for (const [i, t] of tries.entries()) {
    // each one replaces the last, at twice the fee
    const f = {
      ...fees,
      maxFee: fees.maxFee << BigInt(i),
      tip: fees.tip << BigInt(i),
    };
    all.push(
      await w.mover.sign(
        await w.mover.plan({ ...w.req(x, 0n, f), replace: true, ...t })
      )
    );
    assert.equal(await w.mover.send(all[i]), undefined);
  }
  await mine();
  for (const s of all) await w.mover.send(s); // and all of them again, late
  await mine();
  assert.deepEqual(await Promise.all(all.map(w.mover.outcome)), [
    'nonce used',
    'nonce used',
    'nonce used',
    'arrived',
  ]);
  assert.equal(
    Number(await chain.rpc('eth_getTransactionCount', [A, 'latest'])),
    all[0].step.nonce + 1
  );
});

test('replacing without raising the fee: the network refuses, and the first one still counts', async () => {
  const w = await wallet();
  const first = await w.signed(native);
  await w.mover.send(first);
  assert.match(
    (await w.mover.send(await w.signed(native, 5n, fees, { replace: true })))!,
    /underpriced/
  );
  await mine();
  assert.equal(await w.mover.outcome(first), 'arrived');
});

test('several transactions waiting: refused, with a way out', async () => {
  const w = await wallet();
  for (let i = 0; i < 2; i++)
    await chain.rpc('eth_sendTransaction', [
      { from: A, to: THIEF, value: '0x1' },
    ]);
  await assert.rejects(
    w.plan(native, 0n, higher, { replace: true }),
    /activity list/
  );
});

test('someone else used the nonce: never "arrived"', async () => {
  const w = await wallet();
  const s = await w.signed(native);
  await chain.rpc('eth_sendTransaction', [
    { from: A, to: THIEF, value: '0x1' },
  ]);
  await mine();
  await w.mover.send(s);
  assert.equal(await w.mover.outcome(s), 'nonce used');
});

test('the chain moves while a plan is being read: the old answer cannot land', async () => {
  const token = erc20(await deploy('Token20', 100n, OK));
  const w = await wallet();
  const first = await w.signed(token, 60n);
  let done = false;
  // Right after the plan has chosen its block, the first copy is mined.
  const racing = withRpc(w, 'eth_getBlockByNumber', async (r) => {
    if (!done) {
      done = true;
      await w.mover.send(first);
      await mine();
    }
    return r;
  });
  const stale = await racing.plan(w.req(token, 60n, higher, { replace: true }));
  assert.equal(stale.nonce, first.step.nonce);
  assert.ok(await w.mover.send(await w.mover.sign(stale)));
  await mine();
  assert.deepEqual(await w.where(token), [60n, 40n]);
});

test('the block is replaced by another while a plan is being read: refused', async () => {
  const w = await wallet();
  let n = 0;
  const reorg = withRpc(w, 'eth_getBlockByNumber', (r) =>
    n++ ? { ...r, hash: '0x00' } : r
  );
  await assert.rejects(reorg.plan(w.req(native)), /The chain changed/);
});

test('KNOWN LIMIT: a source that lies about the nonce can make a transfer wait for later', async () => {
  const token = erc20(await deploy('Token20', 100n, OK));
  const w = await wallet();
  const liar = withRpc(w, 'eth_getTransactionCount', (r, p) =>
    p[0] === A ? '0x' + (Number(r) + 1).toString(16) : r
  );
  await w.mover.send(await w.mover.sign(await liar.plan(w.req(token, 60n))));
  await w.move(token, 60n, higher, { replace: true });
  await mine();
  assert.deepEqual(await w.where(token), [20n, 80n]); // less was kept, and the rest is still the user's
});

test('closed at any point: a new session with no stored state finishes correctly', async () => {
  const token = erc20(await deploy('Token20', 100n, OK));
  const jobs: [Asset, bigint][] = [
    [token, 10n],
    [native, ETH],
  ];
  // Count every network call and signature of a full run, then stop at each of them.
  const run = async (stopAt: number, effect: boolean) => {
    let hits = 0,
      dead = false;
    const w = await wallet();
    const guard = async <T>(job: () => Promise<T>): Promise<T> => {
      const last = ++hits === stopAt;
      if (dead || (last && !effect)) {
        dead = true;
        throw new Error('closed');
      }
      const r = await job();
      if (last) {
        dead = true;
        throw new Error('closed');
      }
      return r;
    };
    const m = new Mover({
      ...w.deps,
      rpc: () => (x, p) => guard(() => chain.rpc(x, p)),
      sign: (tx) => guard(() => w.deps.sign(tx)),
    });
    try {
      for (const [a, keep] of jobs) {
        await m.send(await m.sign(await m.plan(w.req(a, keep))));
        if (dead) break;
        await mine();
      }
    } catch (e: any) {
      assert.equal(e.message, 'closed');
    }
    return hits;
  };
  const clean = await chain.rpc('evm_snapshot');
  const total = await run(Infinity, true);
  await chain.rpc('evm_revert', [clean]);
  assert.ok(total > 20);
  for (let stop = 1; stop <= total; stop++)
    for (const effect of [false, true])
      for (const blocks of [0, 1]) {
        const id = await chain.rpc('evm_snapshot');
        const start = Number(
          await chain.rpc('eth_getTransactionCount', [A, 'latest'])
        );
        await run(stop, effect);
        if (blocks) await mine();
        const w = await wallet(); // a new session: nothing carried over
        for (const [a, keep] of jobs) {
          const step = await w
            .plan(a, keep, higher, { replace: true })
            .catch((e) => {
              assert.match(
                e.message,
                /Nothing to move|tenth|beyond what you keep/
              );
            });
          if (step) {
            await w.mover.send(await w.mover.sign(step));
            await mine();
          }
        }
        const at = `stop ${stop} ${effect} ${blocks}`;
        assert.deepEqual(await w.where(token), [10n, 90n], at);
        const [old] = (await w.where(native)) as bigint[];
        assert.ok(old >= ETH && old < ETH + ETH / 100n, at);
        assert.equal(
          Number(await chain.rpc('eth_getTransactionCount', [A, 'latest'])),
          start + 2,
          at
        );
        await chain.rpc('anvil_removePoolTransactions', [A]);
        await chain.rpc('evm_revert', [id]);
      }
});

test('a reorg that removes the transfer takes "arrived" back', async () => {
  const w = await wallet();
  const s = await w.signed(native);
  const id = await chain.rpc('evm_snapshot');
  await w.mover.send(s);
  await mine();
  assert.equal(await w.mover.outcome(s), 'arrived');
  await chain.rpc('evm_revert', [id]);
  assert.equal(await w.mover.outcome(s), 'waiting');
});

// --------------------------------------------------------- awkward tokens

test('a token that cannot move is refused before signing', async () => {
  const w = await wallet();
  await assert.rejects(
    w.plan(erc20(await deploy('Token20', 5n, FALSE))),
    /token refuses/
  );
  await assert.rejects(
    w.plan(erc20(await deploy('Token20', 6n, PAUSED))),
    /paused|revert/
  );
  await assert.rejects(w.plan(erc20(fresh(0xee))), /Could not read/); // no contract there
});

test('status 1 without a balance change is not "arrived"', async () => {
  const w = await wallet();
  const token = erc20(await deploy('Token20', 5n, LIES)); // true when simulated, false when mined
  assert.equal((await w.move(token)).outcome, 'unproven');
  assert.deepEqual(await w.where(token), [5n, 0n]);
});

test('a token that takes a fee, or leaves one unit behind, is reported as it is', async () => {
  const w = await wallet();
  const [fee, one] = [
    erc20(await deploy('Token20', 1000n, FEE)),
    erc20(await deploy('Token20', 1000n, LEAVES_ONE)),
  ];
  assert.equal((await w.move(fee)).outcome, 'arrived');
  assert.deepEqual(await w.where(fee), [0n, 990n]);
  assert.equal((await w.move(one)).outcome, 'arrived');
  assert.deepEqual(await w.where(one), [1n, 999n]);
});

test('a token with exactly the same balance as the native coin still moves', async () => {
  const coins = BigInt(await chain.rpc('eth_getBalance', [A, 'latest']));
  const token = erc20(await deploy('Token20', coins, OK));
  await chain.rpc('anvil_setBalance', [A, '0x' + coins.toString(16)]);
  assert.equal((await (await wallet()).move(token)).outcome, 'arrived');
});

test('the native coin under a token address is refused', async () => {
  const w = await wallet();
  await assert.rejects(w.plan(erc20(fresh(0xab))), /This is the native coin/);
});

test('a position that needs care is refused with its reason', async () => {
  const token = erc20(await deploy('Token20', 5n, OK));
  const w = await wallet({
    refuse: async (_rpc, id, from, asset) =>
      id === ID && from === A && asset === token ? 'Repay first' : undefined,
  });
  await assert.rejects(w.plan(token), /Repay first/);
  await w.plan(native);
  const cut = await wallet({
    refuse: async () => {
      throw new Error('could not read');
    },
  });
  await assert.rejects(cut.plan(token), /could not read/);
});

test('KNOWN LIMIT: if an approved spender takes tokens after the plan, less than "keep" may stay', async () => {
  const at = await deploy('Token20', 100n, OK);
  const w = await wallet();
  const s = await w.signed(erc20(at), 50n);
  await chain.rpc('eth_sendTransaction', [
    { from: THIEF, to: at, data: '0xf2d5d56b' + pad(A) + pad(40) },
  ]);
  await mine();
  await w.mover.send(s);
  await mine();
  assert.deepEqual(await w.where(erc20(at)), [10n, 50n]); // the rest is at the user's own new address
});

// ------------------------------------------------------- network and fees

test('the fee limit, a missing fee and a poor bargain stop the plan', async () => {
  const token = erc20(await deploy('Token20', 5n, OK));
  const w = await wallet();
  await assert.rejects(
    w.plan(token, 0n, { ...fees, limit: 1000n }),
    /above your limit/
  );
  await assert.rejects(
    withRpc(w, 'eth_getBalance', () => '0x1').plan(w.req(token)),
    /Not enough native/
  );
  await assert.rejects(
    withRpc(w, 'eth_getBalance', () => '0x2386f26fc10').plan(w.req(native)),
    /beyond what you keep/
  );
  const coins = BigInt(await chain.rpc('eth_getBalance', [A, 'latest']));
  await assert.rejects(
    w.plan(native, coins - ETH / 10_000n),
    /more than a tenth/
  );
  await assert.rejects(w.plan(token, -1n), /negative/);
  await assert.rejects(w.plan(native, -1n), /negative/);
  await assert.rejects(
    w.plan(native, 0n, fees, { keep: 1n }),
    /Use keepNative/
  );
  const { gas, maxFee } = await w.plan(token);
  await assert.rejects(
    w.plan(token, 0n, { ...fees, l1: 1n, limit: gas * maxFee }),
    /above your limit/
  );
});

test('the native coin to keep is not touched by token fees either', async () => {
  const token = erc20(await deploy('Token20', 5n, OK));
  const w = await wallet();
  const coins = BigInt(await chain.rpc('eth_getBalance', [A, 'latest']));
  const { gas, maxFee } = await w.plan(token);
  const cost = gas * maxFee;
  assert.equal(
    (await w.plan(token, 0n, fees, { keepNative: coins - cost })).amount,
    5n
  );
  await assert.rejects(
    w.plan(token, 0n, fees, { keepNative: coins - cost + 1n }),
    /beyond what you keep/
  );
});

test('native coin: value, worst fee, rollup fee and the kept amount add up exactly', async () => {
  const w = await wallet();
  const coins = BigInt(await chain.rpc('eth_getBalance', [A, 'latest']));
  const s = await w.plan(native, ETH, { ...fees, l1: 777n });
  assert.equal(s.amount + s.gas * s.maxFee + 777n + ETH, coins);
});

test('the gas limit comes from the node, with a quarter added', async () => {
  const w = await wallet();
  const m = withRpc(w, 'eth_estimateGas', (_, p) => {
    // a new account may cost this one day
    assert.equal(p[0].value, '0x1'); // the whole balance would leave nothing for the fee
    return '0x31f28';
  });
  assert.equal((await m.plan(w.req(native))).gas, 255_730n);
});

test('an old block is refused until the user accepts its age', async () => {
  const w = await wallet();
  const quiet = withRpc(w, 'eth_getBlockByNumber', (r) => ({
    ...r,
    timestamp: '0x' + (Number(r.timestamp) - 7200).toString(16),
  }));
  await assert.rejects(
    quiet.plan(w.req(native)),
    /newest block is 7\d\d\d seconds old/
  );
  await quiet.plan(w.req(native, 0n, fees, { maxAge: 8000 }));
});

test('wrong network, old data, empty replies and disagreeing counts stop the plan', async () => {
  const w = await wallet();
  const bad = (method: string, reply: (r: any, p: any) => any) =>
    withRpc(w, method, reply).plan(w.req(native));
  await assert.rejects(
    bad('eth_chainId', () => '0x1'),
    /Wrong network/
  );
  await assert.rejects(
    bad('eth_getBlockByNumber', (r) => ({ ...r, timestamp: '0x1' })),
    /seconds old/
  );
  for (const m of [
    'eth_getTransactionCount',
    'eth_getBalance',
    'eth_getCode',
    'eth_chainId',
    'eth_estimateGas',
  ])
    for (const reply of [{ jsonrpc: '2.0', result: null }, 5, null, '', '0x'])
      if (m !== 'eth_getCode' || reply !== '0x')
        await assert.rejects(
          bad(m, () => reply),
          /Could not read/,
          m
        );
  await chain.rpc('anvil_setNonce', [A, '0x50']);
  await mine();
  await assert.rejects(
    bad('eth_getTransactionCount', (r, p) => (p[1] === 'pending' ? '0x0' : r)),
    /do not agree/
  );
});

test('outcome: a false receipt, an abandoned block or half a move is never "arrived"', async () => {
  const w = await wallet();
  const { s } = await w.move(native);
  const seen = (method: string, change: (r: any, p: any) => any) =>
    withRpc(w, method, change).outcome(s);
  assert.equal(
    await seen('eth_getTransactionReceipt', (r) => ({
      ...r,
      transactionHash: '0x00',
    })),
    'unclear'
  );
  assert.equal(
    await seen('eth_getBlockByNumber', (r) => ({ ...r, hash: '0x00' })),
    'unclear'
  );
  for (const who of [A, NEW]) // this side did not change
    assert.equal(
      await seen('eth_getBalance', (r, p) => (p[0] === who ? '0x5' : r)),
      'unproven'
    );
  assert.equal(
    await seen('eth_getBalance', () => {
      throw new Error('old state is gone');
    }),
    'mined'
  );
});

test('a network error is "unclear", and a failed reading is never zero', async () => {
  const w = await wallet();
  const s = await w.signed(native);
  const down = new Mover({
    ...w.deps,
    rpc: () => async () => {
      throw new Error('offline');
    },
  });
  assert.equal(await down.outcome(s), 'unclear');
  assert.deepEqual(await down.whereIs(ID, A, w.to, native), {
    time: undefined,
    old: undefined,
    new: undefined,
  });
  const cut = new Mover({
    ...w.deps,
    rpc: () => async (m, p) => {
      if (m === 'eth_sendRawTransaction') throw new Error('offline');
      return chain.rpc(m, p);
    },
  });
  assert.equal(await cut.send(await cut.sign(s.step)), 'offline');
});

test('whereIs reads both addresses at one block', async () => {
  const w = await wallet();
  const nft: Asset = {
    kind: 'erc721',
    token: await deploy('Nft721', 9n),
    id: 9n,
  };
  const s = await w.signed(nft);
  let n = 0;
  const racing = withRpc(w, 'eth_call', async (r) => {
    if (!n++) {
      await w.mover.send(s);
      await mine();
    }
    return r;
  });
  const x = await racing.whereIs(ID, A, w.to, nft);
  assert.equal(x.old! + x.new!, 1n);
});
