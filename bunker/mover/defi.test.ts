// Run from bunker/mover: node --test defi.test.ts
// Uses a LOCAL copy of Ethereum mainnet. It reads from a public network provider
// (or FORK_RPC) and sends nothing to it. Every transaction stays in local anvil.
import test, { after, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Mover, Destination } from '../../src/background/utils/mover/mover.ts';
import type { Asset, Deps } from '../../src/background/utils/mover/mover.ts';
import { refuse, tiedTo } from '../../src/background/utils/mover/defi.ts';
import {
  calldata,
  decodeFor,
  signWith,
  startChain,
  testKey,
} from './test/chain.ts';
import type { Chain } from './test/chain.ts';

const ETH = 10n ** 18n;
const ZERO = '0x' + '0'.repeat(40);
const MAX = 2n ** 256n - 1n;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const A_WETH = '0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const BOLD = '0x6440f144b7e50d6a8439336510312d2f54beb01d';
const NFT = '0x1a0fc0b843afd9140267d25d4e575cb37a838013';
const OPS = '0x372abd1810eaf23cb9d941bbe7596dfb2c46bc65';
const ZAPPER = '0xdccbd7a365aee086aa3b4ede8afe895b20770ae3'; // what Liquity's website uses for ETH
const STABILITY = '0x5721cbbd64fc7ae3ef44a0a3f9a790a9264cf9bf';

const old = testKey(90_001),
  next = testKey(90_002),
  spending = testKey(90_003),
  bad = testKey(90_004);
let chain: Chain;
let snap: string;
before(async () => {
  chain = await startChain(
    18_646,
    '--fork-url',
    process.env.FORK_RPC ?? 'https://ethereum-rpc.publicnode.com',
    '--chain-id',
    '1',
    '--retries',
    '10',
    '--timeout',
    '60000'
  );
  for (const a of [old, spending, bad]) {
    await chain.rpc('anvil_setBalance', [
      a.address,
      '0x' + (20_000n * ETH).toString(16),
    ]);
    await chain.rpc('anvil_impersonateAccount', [a.address]);
  }
  await chain.rpc('anvil_impersonateAccount', [next.address]);
});
after(() => chain.stop());
beforeEach(async () => {
  snap = await chain.rpc('evm_snapshot');
});
afterEach(() => chain.rpc('evm_revert', [snap]));

const receipt = async (hash: string) => {
  for (;;) {
    const r = await chain.rpc('eth_getTransactionReceipt', [hash]);
    if (r) return r;
    await new Promise((done) => setTimeout(done, 20));
  }
};
/** Uses a protocol the way its website would. */
const act = async (
  who: { address: string },
  to: string,
  value: bigint,
  sig: string,
  ...args: (string | bigint)[]
) => {
  const tx = {
    from: who.address,
    to,
    value: '0x' + value.toString(16),
    data: calldata(sig, ...args),
    gas: '0x989680',
  };
  const r = await receipt(await chain.rpc('eth_sendTransaction', [tx]));
  if (r.status !== '0x1') throw new Error('reverted');
  return r;
};
const view = async (to: string, sig: string, ...args: (string | bigint)[]) =>
  BigInt(
    (
      await chain.rpc('eth_call', [
        { to, data: calldata(sig, ...args) },
        'latest',
      ])
    ).slice(0, 66)
  );

const deps: Deps = {
  rpc: () => chain.rpc,
  nativeTwins: () => [],
  refuse,
  sign: (tx) => signWith(old.key)(tx),
  decode: decodeFor(1),
  reasonFor: (a) =>
    a.toLowerCase() === old.address.toLowerCase() ? 'nonce' : undefined,
};
const plan = async (asset: Asset, keep = 0n, over: Partial<Deps> = {}) => {
  const mover = new Mover({ ...deps, ...over });
  const to = await Destination.prove(
    deps,
    next.address,
    async () => next.address,
    [1]
  );
  const fees = { maxFee: 100n * 10n ** 9n, tip: 10n ** 9n, l1: 0n, limit: ETH };
  return {
    mover,
    step: await mover.plan({
      chainId: 1,
      from: old.address,
      to,
      asset,
      keep,
      keepNative: 0n,
      fees,
    }),
  };
};
const move = async (...a: Parameters<typeof plan>) => {
  const { mover, step } = await plan(...a);
  const s = await mover.sign(step);
  assert.equal(await mover.send(s), undefined);
  await receipt(s.hash);
  return mover.outcome(s);
};

// ------------------------------------------------------------------ Aave v3

const aWETH: Asset = { kind: 'erc20', token: A_WETH };
const deposit = async () => {
  await act(old, WETH, 20n * ETH, 'deposit()');
  await act(old, WETH, 0n, 'approve(address,uint256)', POOL, MAX);
  await act(
    old,
    POOL,
    0n,
    'supply(address,uint256,address,uint16)',
    WETH,
    10n * ETH,
    old.address,
    0n
  );
};

test('Aave: a deposit with no loan moves, and the new address can withdraw it', async () => {
  await deposit();
  assert.deepEqual(await tiedTo(chain.rpc, 1, old.address), []);
  assert.equal(await move(aWETH), 'arrived');
  assert.ok(
    (await view(A_WETH, 'balanceOf(address)', next.address)) >= 10n * ETH - 2n
  ); // Aave rounds down
  assert.ok(
    (await view(A_WETH, 'balanceOf(address)', old.address)) < 10n ** 15n
  ); // interest since the plan
  await chain.rpc('anvil_setBalance', [next.address, '0xde0b6b3a7640000']);
  await act(
    next,
    POOL,
    0n,
    'withdraw(address,uint256,address)',
    WETH,
    MAX,
    next.address
  );
  assert.ok(
    (await view(WETH, 'balanceOf(address)', next.address)) >= 10n * ETH - 2n
  );
});

test('Aave: with a loan, its deposits stay until it is repaid; other tokens still move', async () => {
  await deposit();
  await act(
    old,
    POOL,
    0n,
    'borrow(address,uint256,uint256,uint16,address)',
    USDC,
    1_000_000_000n,
    2n,
    0n,
    old.address
  );
  assert.deepEqual(await tiedTo(chain.rpc, 1, old.address), [
    'Aave Core loan: repay it first. It cannot move',
  ]);
  await assert.rejects(plan(aWETH), /Repay your Aave Core loan first/);
  await assert.rejects(
    plan(aWETH, 5n * ETH),
    /Repay your Aave Core loan first/
  ); // not even a part
  await plan({ kind: 'erc20', token: WETH });
  // The loan itself is a token whose transfers Aave refuses.
  const provider = '0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD';
  const got = await chain.rpc('eth_call', [
    {
      to: provider,
      data: calldata('getReserveTokensAddresses(address)', USDC),
    },
    'latest',
  ]);
  await assert.rejects(
    plan({ kind: 'erc20', token: '0x' + got.slice(-40) }),
    (e: any) => /revert/i.test(e.message + JSON.stringify(e.data ?? ''))
  );
  // Repay from other money, and the deposit is free.
  await act(old, WETH, 0n, 'transfer(address,uint256)', spending.address, 1n);
  const slot = (await import('node:child_process'))
    .execFileSync('cast', ['index', 'address', old.address, '9'])
    .toString()
    .trim();
  await chain.rpc('anvil_setStorageAt', [
    USDC,
    slot,
    '0x' + 2_000_000_000n.toString(16).padStart(64, '0'),
  ]);
  await act(old, USDC, 0n, 'approve(address,uint256)', POOL, MAX);
  await act(
    old,
    POOL,
    0n,
    'repay(address,uint256,uint256,address)',
    USDC,
    MAX,
    2n,
    old.address
  );
  assert.equal(await move(aWETH), 'arrived');
});

// --------------------------------------------------------------- Liquity V2

const OPEN =
  'openTroveWithRawETH((address,uint256,uint256,uint256,uint256,uint256,uint256,address,uint256,address,address,address))';
/** Opens a loan as Liquity's website does, through its helper. */
const openLoan = async (
  manager = ZERO,
  receiver = manager
): Promise<Asset & { id: bigint }> => {
  const params = [
    old.address,
    0n,
    0n,
    3000n * ETH,
    0n,
    0n,
    ETH / 20n,
    ZERO,
    MAX,
    ZERO,
    manager,
    receiver,
  ];
  // Large, because Liquity refuses small new loans while a whole branch is short of collateral.
  const r = await act(
    old,
    ZAPPER,
    10_000n * ETH,
    OPEN,
    `(${params.join(',')})`
  );
  const log = r.logs.find(
    (l: any) => l.address.toLowerCase() === NFT && l.topics.length === 4
  );
  return { kind: 'erc721', token: NFT, id: BigInt(log.topics[3]) };
};
const state = async (id: bigint) => {
  const got = await chain.rpc('eth_call', [
    {
      to: '0x7bcb64b2c9206a5b699ed43363f6f98d4776cf5a',
      data: calldata('getLatestTroveData(uint256)', id),
    },
    'latest',
  ]);
  return {
    debt: BigInt(got.slice(0, 66)),
    coll: BigInt('0x' + got.slice(66, 130)),
  };
};

test('Liquity: a loan opened on its website moves whole, and the new address controls it', async () => {
  const loan = await openLoan();
  const ways: [string, string, ...bigint[]][] = [
    [OPS, 'withdrawColl(uint256,uint256)', ETH],
    [OPS, 'withdrawBold(uint256,uint256,uint256)', ETH, MAX],
    [ZAPPER, 'withdrawCollToRawETH(uint256,uint256)', ETH],
    [ZAPPER, 'withdrawBold(uint256,uint256,uint256)', ETH, MAX],
  ];
  const may = (
    who: { address: string },
    to: string,
    sig: string,
    ...args: bigint[]
  ) =>
    chain.rpc('eth_call', [
      { from: who.address, to, data: calldata(sig, ...args) },
      'latest',
    ]);
  for (const [at, sig, ...args] of ways)
    await may(old, at, sig, loan.id, ...args);
  const before = await state(loan.id);
  assert.equal(await move(loan), 'arrived');
  const after = await state(loan.id);
  assert.equal(after.coll, before.coll);
  assert.ok(after.debt >= before.debt && after.debt < before.debt + ETH); // the debt came along, plus interest
  assert.equal(
    await view(NFT, 'ownerOf(uint256)', loan.id),
    BigInt(next.address)
  );
  // The old key can no longer take anything out, directly or through the helper. The new one can.
  for (const [at, sig, ...args] of ways) {
    await assert.rejects(may(old, at, sig, loan.id, ...args), /revert/, sig);
    await may(next, at, sig, loan.id, ...args);
  }
});

test('Liquity: a spending address can defend the loan, and the sealed address signs nothing', async () => {
  const loan = await openLoan();
  await move(loan);
  await act(
    old,
    BOLD,
    0n,
    'transfer(address,uint256)',
    spending.address,
    500n * ETH
  );
  const was = await state(loan.id);
  await act(spending, ZAPPER, ETH, 'addCollWithRawETH(uint256)', loan.id);
  await act(spending, BOLD, 0n, 'approve(address,uint256)', ZAPPER, MAX);
  await act(
    spending,
    ZAPPER,
    0n,
    'repayBold(uint256,uint256)',
    loan.id,
    500n * ETH
  );
  const now = await state(loan.id);
  assert.equal(now.coll, was.coll + ETH);
  assert.ok(now.debt < was.debt - 499n * ETH);
  assert.equal(
    await chain.rpc('eth_getTransactionCount', [next.address, 'latest']),
    '0x0'
  );
});

test('Liquity: a manager set on the loan is refused. Without the check it could still take collateral', async () => {
  const loan = await openLoan();
  await act(
    old,
    OPS,
    0n,
    'setRemoveManager(uint256,address)',
    loan.id,
    bad.address
  );
  await assert.rejects(
    plan(loan),
    new RegExp(`${bad.address} may withdraw`, 'i')
  );
  const id = await chain.rpc('evm_snapshot');
  assert.equal(
    await move(loan, 0n, { refuse: async () => undefined }),
    'arrived'
  );
  const had = await view(WETH, 'balanceOf(address)', old.address);
  await act(bad, OPS, 0n, 'withdrawColl(uint256,uint256)', loan.id, 2n * ETH);
  assert.equal(
    await view(WETH, 'balanceOf(address)', old.address),
    had + 2n * ETH
  ); // it even lands at the old address
  await chain.rpc('evm_revert', [id]);
  // Clearing it is enough, but only if the website's helper hides no other manager.
  await act(
    old,
    OPS,
    0n,
    'setRemoveManagerWithReceiver(uint256,address,address)',
    loan.id,
    ZERO,
    ZERO
  );
  assert.equal(await move(loan), 'arrived');
});

test('Liquity: a manager hidden inside the website helper is refused too', async () => {
  const loan = await openLoan(bad.address);
  await assert.rejects(
    plan(loan),
    new RegExp(`${bad.address} may withdraw`, 'i')
  );
  const id = await chain.rpc('evm_snapshot');
  await move(loan, 0n, { refuse: async () => undefined });
  const had = BigInt(
    await chain.rpc('eth_getBalance', [bad.address, 'latest'])
  );
  await act(
    bad,
    ZAPPER,
    0n,
    'withdrawCollToRawETH(uint256,uint256)',
    loan.id,
    2n * ETH
  );
  assert.ok(
    BigInt(await chain.rpc('eth_getBalance', [bad.address, 'latest'])) >
      had + ETH
  );
  await chain.rpc('evm_revert', [id]);
  // Clearing only the outer manager leaves the hidden one, ready for the day the helper is used again.
  const outer = await chain.rpc('evm_snapshot');
  await act(
    old,
    OPS,
    0n,
    'setRemoveManagerWithReceiver(uint256,address,address)',
    loan.id,
    ZERO,
    ZERO
  );
  await assert.rejects(plan(loan), new RegExp(`at ${ZAPPER}`, 'i'));
  await chain.rpc('evm_revert', [outer]);
  await act(
    old,
    ZAPPER,
    0n,
    'setRemoveManagerWithReceiver(uint256,address,address)',
    loan.id,
    ZERO,
    ZERO
  );
  assert.equal(await move(loan), 'arrived');
});

test('Liquity: someone who can change the interest rate is refused', async () => {
  const loan = await openLoan();
  const id = await chain.rpc('evm_snapshot');
  await act(
    old,
    OPS,
    0n,
    'setInterestIndividualDelegate(uint256,address,uint128,uint128,uint256,uint256,uint256,uint256,uint256)',
    loan.id,
    bad.address,
    ETH / 200n,
    2n * ETH,
    0n,
    0n,
    0n,
    MAX,
    0n
  );
  await assert.rejects(
    plan(loan),
    new RegExp(`${bad.address} may change`, 'i')
  );
  await act(old, OPS, 0n, 'removeInterestIndividualDelegate(uint256)', loan.id);
  await plan(loan);
  await chain.rpc('evm_revert', [id]);
  for (const [manager, stops] of [
    [spending, false],
    [old, true],
  ] as const) {
    const each = await chain.rpc('evm_snapshot');
    await act(
      manager,
      OPS,
      0n,
      'registerBatchManager(uint128,uint128,uint128,uint128,uint128)',
      ETH / 200n,
      ETH,
      ETH / 20n,
      0n,
      3600n
    );
    await act(
      old,
      OPS,
      0n,
      'setInterestBatchManager(uint256,address,uint256,uint256,uint256)',
      loan.id,
      manager.address,
      0n,
      0n,
      MAX
    );
    if (stops) await assert.rejects(plan(loan), /The old address sets/);
    else await plan(loan); // most loans use an outside batch manager. It cannot withdraw
    await chain.rpc('evm_revert', [each]);
  }
});

test('Liquity: a Stability Pool deposit is listed; BOLD itself moves', async () => {
  await openLoan();
  await act(
    old,
    STABILITY,
    0n,
    'provideToSP(uint256,bool)',
    1000n * ETH,
    'false'
  );
  assert.deepEqual(await tiedTo(chain.rpc, 1, old.address), [
    'Liquity WETH Stability Pool: withdraw it first. It cannot move',
  ]);
  assert.equal(await move({ kind: 'erc20', token: BOLD }), 'arrived');
  await act(old, STABILITY, 0n, 'withdrawFromSP(uint256,bool)', MAX, 'true');
  assert.deepEqual(await tiedTo(chain.rpc, 1, old.address), []);
});

// ------------------------------------------------------------------- limits

test('the address lists match the contracts, for every market and branch', async () => {
  const source = (await import('node:fs')).readFileSync(
    new URL('../../src/background/utils/mover/defi.ts', import.meta.url),
    'utf8'
  );
  const branches = [
    ...source.matchAll(
      /nft: '(0x\w+)',\s+operations: '(0x\w+)',\s+stability: '(0x\w+)',\s+surplus: '(0x\w+)',\s+zappers: \[\s*'(0x\w+)',\s+'(0x\w+)',?\s*\]/g
    ),
  ];
  assert.equal(branches.length, 3);
  for (const [, nft, ops, sp, surplus, ...zappers] of branches) {
    const manager = await view(nft, 'troveManager()');
    assert.equal(
      await view(surplus, 'borrowerOperationsAddress()'),
      BigInt(ops)
    );
    assert.equal(
      await view(
        '0x' + manager.toString(16).padStart(40, '0'),
        'borrowerOperations()'
      ),
      BigInt(ops)
    );
    assert.equal(await view(sp, 'troveManager()'), manager);
    for (const z of zappers)
      assert.equal(await view(z, 'borrowerOperations()'), BigInt(ops));
  }
  const markets = [...source.matchAll(/^  (\w+): '(0x\w{40})',/gm)];
  assert.equal(markets.length, 4);
  for (const [, name, provider] of markets) {
    const got = await chain.rpc('eth_call', [
      { to: provider, data: calldata('getMarketId()') },
      'latest',
    ]);
    const id = Buffer.from(got.slice(2), 'hex').toString();
    assert.match(
      id,
      {
        Core: /Aave Ethereum Market/i,
        Prime: /Lido/i,
        EtherFi: /EtherFi/i,
        Horizon: /Horizon/i,
      }[name]!
    );
  }
});

test('a failed or odd reading stops the move and is never "nothing found"', async () => {
  const loan: Asset = { kind: 'erc721', token: NFT, id: 1n };
  for (const reply of ['0x', null, '0x00', {}]) {
    const rpc = async () => reply;
    await assert.rejects(
      refuse(rpc, 1, old.address, loan, 'latest'),
      /Could not read/
    );
    await assert.rejects(
      refuse(rpc, 1, old.address, aWETH, 'latest'),
      /Could not check Aave Core/
    );
    assert.equal(
      (await tiedTo(rpc, 1, old.address)).filter((n) =>
        n.includes('could not check')
      ).length,
      10
    );
  }
  // Fail each reading in turn, with good answers before it. Every one must stop the check.
  const one = '0x' + '0'.repeat(63) + '1';
  const word = (a: string) => a.slice(2).toLowerCase().padStart(64, '0');
  for (const [asset, readings, good] of [
    [loan, 5, () => '0x' + '0'.repeat(256)],
    [aWETH, 4, () => one + one.slice(2).repeat(5)], // the first market has a loan
  ] as const) {
    for (let failing = 1; failing <= readings; failing++) {
      let n = 0;
      const rpc = async () => (++n === failing ? '0x' : good());
      await assert.rejects(
        refuse(rpc, 1, old.address, asset, 'latest'),
        /Could not/,
        `reading ${failing}`
      );
    }
  }
  // Each kind of leftover is noticed by itself.
  for (const [selector, name] of [
    ['0xfc7e286d', 'Stability'],
    ['0x7b4c6287', 'Stability'],
    ['0x9b56d6c9', 'liquidation'],
  ]) {
    const rpc = async (_m: string, [c]: any) =>
      '0x' +
      (c.data.startsWith(selector) ? word('0x1') : word('0x0')).repeat(6);
    const notes = await tiedTo(rpc, 1, old.address);
    assert.equal(notes.length, 3);
    assert.ok(notes.every((x) => x.includes(name)));
  }
  assert.equal((await tiedTo(chain.rpc, 10, old.address)).length, 1);
});
