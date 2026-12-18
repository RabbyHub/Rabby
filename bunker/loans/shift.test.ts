// Run from bunker/loans: node --test shift.test.ts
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

const ETH = 10n ** 18n;
const MAX = 2n ** 256n - 1n;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const A_WETH = '0x4d5F47FA6A74757f35C14fD3a6Ef8E3C9BC514E8';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const DEBT_USDC = '0x72E95b8931767C79bA4EeE721354d6E99a61D004';

const old = testKey(90_011),
  next = testKey(90_012),
  other = testKey(90_013);
let chain: Chain, snap: string, shifter: string;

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
const view = async (to: string, sig: string, ...args: (string | bigint)[]) =>
  BigInt(
    (
      await chain.rpc('eth_call', [
        { to, data: calldata(sig, ...args) },
        'latest',
      ])
    ).slice(0, 66)
  );
const addressFrom = (log: any) => '0x' + log.slice(-40);

before(async () => {
  chain = await startChain(
    18_647,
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
  const out = mkdtempSync(join(tmpdir(), 'shift-'));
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
    readFileSync(join(out, 'LoanShift.sol', 'LoanShift.json'), 'utf8')
  ).bytecode.object;
  rmSync(out, { recursive: true });
  shifter = (await send(other, { data: code })).contractAddress; // anyone may deploy it; it has no owner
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
const shift = async () => {
  await act(old, A_WETH, 'approve(address,uint256)', shifter, MAX);
  const r = await act(
    old,
    shifter,
    'shift(address,address,address[],uint256)',
    next.address,
    USDC,
    `[${WETH}]`,
    7n
  );
  const created = r.logs.find(
    (l: any) =>
      l.topics[0] ===
      '0x4f51faf6c4561ff95f067657e43439f0f856d97c04d9ec9070a6199ad418e235'
  );
  return {
    safe: addressFrom(created.topics[1] ?? created.data.slice(0, 66)),
    gas: BigInt(r.gasUsed),
  };
};

test('the loan and its collateral move to a Safe owned by the new address, which signs nothing', async () => {
  await borrower();
  const debt = await view(DEBT_USDC, 'balanceOf(address)', old.address);
  const { safe, gas } = await shift();
  console.log(`  gas used: ${gas}`);
  assert.equal(await view(DEBT_USDC, 'balanceOf(address)', old.address), 0n);
  assert.ok((await view(A_WETH, 'balanceOf(address)', old.address)) === 0n);
  assert.ok((await view(DEBT_USDC, 'balanceOf(address)', safe)) >= debt);
  assert.ok((await view(A_WETH, 'balanceOf(address)', safe)) >= 10n * ETH - 2n);
  // Who controls the Safe: only the new address, alone, with no module.
  const owners = await chain.rpc('eth_call', [
    { to: safe, data: calldata('getOwners()') },
    'latest',
  ]);
  assert.equal(
    owners,
    calldata('f(address[])', `[${next.address}]`).replace(/^0x.{8}/, '0x')
  );
  assert.equal(await view(safe, 'getThreshold()'), 1n);
  const modules = await chain.rpc('eth_call', [
    {
      to: safe,
      data: calldata(
        'getModulesPaginated(address,uint256)',
        '0x0000000000000000000000000000000000000001',
        10n
      ),
    },
    'latest',
  ]);
  assert.equal(BigInt('0x' + modules.slice(2 + 128, 2 + 192)), 0n); // empty list
  // The new address has still never sent anything, so its key is still hidden.
  assert.equal(
    await chain.rpc('eth_getTransactionCount', [next.address, 'latest']),
    '0x0'
  );
  // Nothing stayed in the helper.
  for (const t of [USDC, WETH, A_WETH])
    assert.equal(await view(t, 'balanceOf(address)', shifter), 0n);
  await allowances(shifter);
  // No guard, and the standard fallback handler. Read from storage, not from events.
  const slot = async (s: string) =>
    BigInt(await chain.rpc('eth_getStorageAt', [safe, s, 'latest']));
  assert.equal(
    await slot(
      '0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8'
    ),
    0n
  ); // guard
  assert.equal(
    await slot(
      '0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5'
    ),
    BigInt('0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99')
  );
  // The same Aave rules apply to the Safe: health is unchanged.
  const health = async (who: string) =>
    (
      await chain.rpc('eth_call', [
        { to: POOL, data: calldata('getUserAccountData(address)', who) },
        'latest',
      ])
    ).slice(2 + 64 * 5, 2 + 64 * 6);
  assert.ok(BigInt('0x' + (await health(safe))) > ETH);
});

test('only the new address can use the Safe later', async () => {
  await borrower();
  const { safe } = await shift();
  const exec = (who: { address: string }) => {
    const data = calldata(
      'withdraw(address,uint256,address)',
      WETH,
      ETH,
      who.address
    );
    // Safe accepts a call from an owner with this signature form, v = 1
    const sig =
      '0x' + who.address.slice(2).padStart(64, '0') + '0'.repeat(64) + '01';
    return act(
      who,
      safe,
      'execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)',
      POOL,
      0n,
      data,
      0n,
      0n,
      0n,
      0n,
      '0x' + '0'.repeat(40),
      '0x' + '0'.repeat(40),
      sig
    );
  };
  await assert.rejects(exec(old), /reverted/);
  await assert.rejects(exec(other), /reverted/);
  await chain.rpc('anvil_setBalance', [next.address, '0xde0b6b3a7640000']);
  await exec(next);
  assert.equal(await view(WETH, 'balanceOf(address)', next.address), ETH);
});

test("nobody can move someone else's loan, or run the setup step alone", async () => {
  await borrower();
  await borrower(other); // with a loan of its own, so only the approval stands in the way
  await act(old, A_WETH, 'approve(address,uint256)', shifter, MAX);
  const had = await view(A_WETH, 'balanceOf(address)', old.address);
  await assert.rejects(
    act(
      other,
      shifter,
      'shift(address,address,address[],uint256)',
      other.address,
      USDC,
      `[${WETH}]`,
      1n
    ),
    /reverted/
  );
  assert.ok((await view(A_WETH, 'balanceOf(address)', old.address)) >= had);
  await assert.rejects(
    act(
      other,
      shifter,
      'prepare(address,uint256,address[],uint8)',
      USDC,
      1n,
      `[${WETH}]`,
      0
    ),
    /reverted/
  );
  await assert.rejects(
    act(old, shifter, 'onMorphoFlashLoan(uint256,bytes)', 1n, '0x'),
    /reverted/
  );
});

test('if any step fails, nothing moves', async () => {
  await borrower();
  // The deposit was not approved, so step 3 fails after the loan was already repaid inside the transaction.
  await assert.rejects(
    act(
      old,
      shifter,
      'shift(address,address,address[],uint256)',
      next.address,
      USDC,
      `[${WETH}]`,
      7n
    )
  );
  assert.ok(
    (await view(DEBT_USDC, 'balanceOf(address)', old.address)) >=
      10_000_000_000n
  );
  assert.ok(
    (await view(A_WETH, 'balanceOf(address)', old.address)) >= 10n * ETH - 2n
  );
});

test('a USDT loan moves too, though USDT returns nothing from approve', async () => {
  const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
  await send(old, { to: WETH, data: calldata('deposit()'), value: 10n * ETH });
  await act(old, WETH, 'approve(address,uint256)', POOL, MAX);
  await act(
    old,
    POOL,
    'supply(address,uint256,address,uint16)',
    WETH,
    10n * ETH,
    old.address,
    0n
  );
  await act(
    old,
    POOL,
    'borrow(address,uint256,uint256,uint16,address)',
    USDT,
    5_000_000_000n,
    2n,
    0n,
    old.address
  );
  const debtToken =
    '0x' +
    (await view(POOL, 'getReserveVariableDebtToken(address)', USDT))
      .toString(16)
      .padStart(40, '0');
  await act(old, A_WETH, 'approve(address,uint256)', shifter, MAX);
  await act(
    old,
    shifter,
    'shift(address,address,address[],uint256)',
    next.address,
    USDT,
    `[${WETH}]`,
    3n
  );
  assert.equal(await view(debtToken, 'balanceOf(address)', old.address), 0n);
  assert.equal(await view(USDT, 'balanceOf(address)', shifter), 0n);
});

test('it refuses an owner that could never act, and an empty collateral entry', async () => {
  await borrower();
  await act(old, A_WETH, 'approve(address,uint256)', shifter, MAX);
  for (const owner of [shifter, POOL, old.address, '0x' + '0'.repeat(40)])
    await assert.rejects(
      act(
        old,
        shifter,
        'shift(address,address,address[],uint256)',
        owner,
        USDC,
        `[${WETH}]`,
        1n
      ),
      /reverted/
    );
  await assert.rejects(
    act(
      old,
      shifter,
      'shift(address,address,address[],uint256)',
      next.address,
      USDC,
      `[${WETH},${USDC}]`,
      1n
    ),
    /reverted/
  );
  await act(
    old,
    shifter,
    'shift(address,address,address[],uint256)',
    next.address,
    USDC,
    `[${WETH}]`,
    1n
  );
});
