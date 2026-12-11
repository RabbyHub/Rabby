// Run from bunker/loans: node --test convert.test.ts
// On a LOCAL copy of Ethereum mainnet. Reads from a public provider (or FORK_RPC)
// and sends nothing to it.
import test, { after, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calldata, startChain, testKey } from '../mover/test/chain.ts';
import type { Chain } from '../mover/test/chain.ts';
import { refuse } from '../mover/defi.ts';

const ETH = 10n ** 18n;
const MAX = 2n ** 256n - 1n;
const ZERO = '0x' + '0'.repeat(40);
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const A_WETH = '0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const DEBT_USDC = '0x72E95b8931767C79bA4EeE721354d6E99a61D004';
const CURVE = '0xefc6516323fbd28e80b85a497b65a86243a54b3e';
const OPS = '0x372abd1810eaf23cb9d941bbe7596dfb2c46bc65';
const NFT = '0x1a0fc0b843afd9140267d25d4e575cb37a838013';
const TROVES = '0x7bcb64b2c9206a5b699ed43363f6f98d4776cf5a';
const CONVERT =
  'convert(address,uint256,uint256,uint256,uint256,uint256,uint256)';
const LATER = 2n ** 40n; // a deadline far ahead

const old = testKey(90_021),
  next = testKey(90_022),
  other = testKey(90_023);
let chain: Chain, snap: string, helper: string;

const receipt = async (hash: string) => {
  for (;;) {
    const r = await chain.rpc('eth_getTransactionReceipt', [hash]);
    if (r) return r;
    await new Promise((done) => setTimeout(done, 20));
  }
};
const send = async (
  who: { address: string },
  tx: { to?: string; data: string; value?: bigint }
) => {
  const r = await receipt(
    await chain.rpc('eth_sendTransaction', [
      {
        from: who.address,
        to: tx.to,
        data: tx.data,
        value: '0x' + (tx.value ?? 0n).toString(16),
        gas: '0x1c9c380',
      },
    ])
  );
  if (r.status !== '0x1') throw new Error('reverted');
  return r;
};
const act = (
  who: { address: string },
  to: string,
  sig: string,
  ...args: (string | bigint)[]
) => send(who, { to, data: calldata(sig, ...args) });
const words = async (to: string, sig: string, ...args: (string | bigint)[]) =>
  (
    await chain.rpc('eth_call', [
      { to, data: calldata(sig, ...args) },
      'latest',
    ])
  )
    .slice(2)
    .match(/.{64}/g)!
    .map((w: string) => BigInt('0x' + w));
const view = async (to: string, sig: string, ...args: (string | bigint)[]) =>
  (await words(to, sig, ...args))[0];

before(async () => {
  chain = await startChain(
    18_648,
    '--fork-url',
    process.env.FORK_RPC ?? 'https://ethereum-rpc.publicnode.com',
    '--chain-id',
    '1',
    '--retries',
    '10',
    '--timeout',
    '60000'
  );
  for (const a of [old, next, other])
    await chain.rpc('anvil_impersonateAccount', [a.address]);
  for (const a of [old, other])
    await chain.rpc('anvil_setBalance', [
      a.address,
      '0x' + (100n * ETH).toString(16),
    ]);
  const out = mkdtempSync(join(tmpdir(), 'convert-'));
  execFileSync(
    'forge',
    [
      'build',
      '--root',
      import.meta.dirname,
      '--contracts',
      '.',
      '--out',
      out,
      '--cache-path',
      join(out, 'c'),
      '--use',
      '0.8.24',
      '--offline',
    ],
    { stdio: 'ignore' }
  );
  const code = JSON.parse(
    readFileSync(join(out, 'LoanToLiquity.sol', 'LoanToLiquity.json'), 'utf8')
  ).bytecode.object;
  rmSync(out, { recursive: true });
  helper = (await send(other, { data: code })).contractAddress; // anyone may deploy it; it has no owner
});
after(() => chain.stop());
beforeEach(async () => {
  snap = await chain.rpc('evm_snapshot');
});
afterEach(() => chain.rpc('evm_revert', [snap]));

/** An ordinary Aave user: 10 WETH deposited, 10,000 USDC borrowed. */
const borrower = async (who = old) => {
  await send(who, { to: WETH, data: calldata('deposit()'), value: 10n * ETH });
  await act(who, WETH, 'approve(address,uint256)', POOL, MAX);
  await act(
    who,
    POOL,
    'supply(address,uint256,address,uint16)',
    WETH,
    10n * ETH,
    who.address,
    0n
  );
  await act(
    who,
    POOL,
    'borrow(address,uint256,uint256,uint16,address)',
    USDC,
    10_000_000_000n,
    2n,
    0n,
    who.address
  );
};
/** What the helper may still spend afterwards, of each token: must be nothing. */
const allowances = async (helper: string) => {
  for (const t of [
    USDC,
    WETH,
    A_WETH,
    '0x6440f144b7e50d6a8439336510312d2f54beb01d',
    '0xdAC17F958D2ee523a2206206994597C13D831ec7',
  ])
    for (const to of [
      POOL,
      '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
      '0x372abd1810eaf23cb9d941bbe7596dfb2c46bc65',
      '0xefc6516323fbd28e80b85a497b65a86243a54b3e',
    ])
      assert.equal(
        await view(t, 'allowance(address,address)', helper, to),
        0n,
        `${t} to ${to}`
      );
};
/** What the wallet would work out before asking for a signature: BOLD needed to buy back the debt, plus 0.5%. */
const boldFor = async (debt: bigint) =>
  ((await view(CURVE, 'get_dx(int128,int128,uint256)', 0n, 1n, debt)) * 1005n) /
  1000n;
const convert = async (bold?: bigint, spare?: bigint, deadline = LATER) => {
  const debt = await view(DEBT_USDC, 'balanceOf(address)', old.address);
  await act(old, A_WETH, 'approve(address,uint256)', helper, MAX);
  bold ??= await boldFor(debt + 10n);
  // The wallet asks for most of the expected spare USDC, so front-running can take little.
  if (spare === undefined) {
    const left =
      (await view(CURVE, 'get_dy(int128,int128,uint256)', 0n, 1n, bold)) -
      debt -
      10n;
    spare = left > 0n ? (left * 9n) / 10n : 0n;
  }
  const r = await act(
    old,
    helper,
    CONVERT,
    next.address,
    0n,
    bold,
    spare,
    ETH / 20n,
    50n * ETH,
    deadline
  );
  const minted = r.logs.find(
    (l: any) => l.address.toLowerCase() === NFT && l.topics.length === 4
  );
  return { id: BigInt(minted.topics[3]), gas: BigInt(r.gasUsed), debt };
};

test('the Aave loan becomes a Liquity loan at the new address, which signs nothing', async () => {
  await borrower();
  const { id, gas } = await convert();
  console.log(`  gas used: ${gas}`);
  assert.equal(await view(DEBT_USDC, 'balanceOf(address)', old.address), 0n);
  assert.equal(await view(A_WETH, 'balanceOf(address)', old.address), 0n);
  assert.equal(await view(NFT, 'ownerOf(uint256)', id), BigInt(next.address));
  const [debt, coll] = await words(TROVES, 'getLatestTroveData(uint256)', id);
  assert.ok(coll > 10n * ETH - ETH / 20n && coll <= 10n * ETH, `coll ${coll}`);
  assert.ok(debt > 9_900n * ETH && debt < 10_200n * ETH, `debt ${debt}`); // about the same in dollars, plus Liquity's fee
  // Nobody else has any power over it: no manager, no receiver, no delegate. The same check the mover uses agrees.
  assert.deepEqual(await words(OPS, 'removeManagerReceiverOf(uint256)', id), [
    0n,
    0n,
  ]);
  assert.equal(
    (await words(OPS, 'getInterestIndividualDelegateOf(uint256)', id))[0],
    0n
  );
  assert.equal(
    await refuse(
      chain.rpc,
      1,
      next.address,
      { kind: 'erc721', token: NFT, id },
      'latest'
    ),
    undefined
  );
  // The new address has never sent anything, and the helper kept nothing.
  assert.equal(
    await chain.rpc('eth_getTransactionCount', [next.address, 'latest']),
    '0x0'
  );
  for (const t of [
    USDC,
    WETH,
    A_WETH,
    '0x6440f144b7e50d6a8439336510312d2f54beb01d',
  ])
    assert.equal(await view(t, 'balanceOf(address)', helper), 0n);
  await allowances(helper);
  assert.ok((await view(USDC, 'balanceOf(address)', next.address)) > 0n); // the spare USDC reached the new address
});

test('only the new address can take anything out; anyone can add collateral to protect it', async () => {
  await borrower();
  const { id } = await convert();
  for (const who of [old, other]) {
    await assert.rejects(
      act(who, OPS, 'withdrawColl(uint256,uint256)', id, ETH),
      /reverted/
    );
    await assert.rejects(
      act(who, OPS, 'withdrawBold(uint256,uint256,uint256)', id, ETH, MAX),
      /reverted/
    );
  }
  // A spending address defends the loan. The sealed and the new address sign nothing.
  await send(other, { to: WETH, data: calldata('deposit()'), value: ETH });
  await act(other, WETH, 'approve(address,uint256)', OPS, MAX);
  const before = (await words(TROVES, 'getLatestTroveData(uint256)', id))[1];
  await act(other, OPS, 'addColl(uint256,uint256)', id, ETH);
  assert.equal(
    (await words(TROVES, 'getLatestTroveData(uint256)', id))[1],
    before + ETH
  );
  await chain.rpc('anvil_setBalance', [next.address, '0xde0b6b3a7640000']);
  await act(next, OPS, 'withdrawColl(uint256,uint256)', id, ETH);
});

test("nobody can convert someone else's loan or call the middle step", async () => {
  await borrower();
  await borrower(other); // with a loan of its own, so only the approval stands in the way
  await act(old, A_WETH, 'approve(address,uint256)', helper, MAX);
  await assert.rejects(
    act(
      other,
      helper,
      CONVERT,
      other.address,
      0n,
      10_100n * ETH,
      0n,
      ETH / 20n,
      50n * ETH,
      LATER
    ),
    /reverted/
  );
  await assert.rejects(
    act(other, helper, 'onMorphoFlashLoan(uint256,bytes)', 1n, '0x'),
    /reverted/
  );
  assert.ok(
    (await view(A_WETH, 'balanceOf(address)', old.address)) >= 10n * ETH - 2n
  );
});

test('if the BOLD cannot buy back the debt, or Liquity refuses, nothing moves', async () => {
  await borrower();
  for (const bold of [9_000n * ETH, 1_000n * ETH]) {
    // too little to buy back; below Liquity's minimum
    await assert.rejects(convert(bold), /reverted/);
    assert.ok(
      (await view(DEBT_USDC, 'balanceOf(address)', old.address)) >=
        10_000_000_000n
    );
    assert.ok(
      (await view(A_WETH, 'balanceOf(address)', old.address)) >= 10n * ETH - 2n
    );
  }
});

test('it refuses a late transaction, a swap that leaves too little, and an owner that could never act', async () => {
  await borrower();
  const debt = await view(DEBT_USDC, 'balanceOf(address)', old.address);
  const bold = await boldFor(debt + 10n);
  await assert.rejects(convert(bold, undefined, 1n), /reverted/); // deadline long past
  const expected =
    (await view(CURVE, 'get_dy(int128,int128,uint256)', 0n, 1n, bold)) - debt;
  await assert.rejects(convert(bold, expected + 1_000_000n), /reverted/); // what a front-runner would leave
  for (const owner of [helper, POOL, old.address])
    await assert.rejects(
      act(
        old,
        helper,
        CONVERT,
        owner,
        0n,
        bold,
        0n,
        ETH / 20n,
        50n * ETH,
        LATER
      ),
      /reverted/
    );
  assert.ok(
    (await view(DEBT_USDC, 'balanceOf(address)', old.address)) >=
      10_000_000_000n
  );
  const { id } = await convert();
  // The loan id mixes in the caller, so another address using the same owner and number gets a different one.
  const ids = async (caller: string) =>
    BigInt(
      (await import('node:child_process'))
        .execFileSync('cast', [
          'keccak',
          calldata(
            'f(address,address,uint256)',
            helper,
            next.address,
            BigInt(
              execFileSync('cast', [
                'keccak',
                calldata('f(address,uint256)', caller, 0n).replace(
                  /^0x.{8}/,
                  '0x'
                ),
              ])
                .toString()
                .trim()
            )
          ).replace(/^0x.{8}/, '0x'),
        ])
        .toString()
        .trim()
    );
  assert.equal(await ids(old.address), id);
  assert.notEqual(await ids(other.address), id);
});
