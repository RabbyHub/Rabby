/**
 * What the mover must know about Aave v3 and Liquity V2 on Ethereum mainnet.
 * Read-only. It makes no transaction and never exits a position.
 *
 * Their deposits and loans are ordinary tokens and NFTs, so the mover can
 * already send them. These checks stop the moves that would go wrong:
 *  1. An Aave deposit while its market still has a loan. The loan cannot follow,
 *     and less collateral brings it closer to liquidation.
 *  2. A Liquity loan that someone else may still withdraw from, or whose interest
 *     rate a delegate or the old address sets. Moving the NFT clears none of it.
 *
 * A failed reading throws. It never means "no problem".
 * NOT covered: Aave v2 and V4, Liquity V1 and the first V2 deployment, other
 * protocols, other networks. An empty list from tiedTo says nothing about those.
 */
import type { Deps, Rpc } from './mover.ts';

// PoolAddressesProvider of each market, from bgd-labs/aave-address-book.
const AAVE = {
  Core: '0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e',
  Prime: '0xcfBf336fe147D643B9Cb705648500e101504B16d',
  EtherFi: '0xeBa440B438Ad808101d1c451C1C5322c90BEFCdA',
  Horizon: '0x5D39E06b825C1F2B80bf2756a73e28eFAA128ba0',
};
// From liquity/bold, contracts/addresses/1.json. `zappers` are Liquity's own helpers.
const LIQUITY = {
  WETH: {
    nft: '0x1a0fc0b843afd9140267d25d4e575cb37a838013',
    operations: '0x372abd1810eaf23cb9d941bbe7596dfb2c46bc65',
    stability: '0x5721cbbd64fc7ae3ef44a0a3f9a790a9264cf9bf',
    surplus: '0xedbe2509e502c0320d2e7f8b6746a49b4b50e2bf',
    zappers: [
      '0x7022a4f4a2b9f0c30a5eb0b0073a8bb4c8e70c1f',
      '0xdccbd7a365aee086aa3b4ede8afe895b20770ae3',
    ],
  },
  wstETH: {
    nft: '0x857aecebf75f1012dc18e15020c97096aea31b04',
    operations: '0xa741a32f9dcfe6adba088fd0f97e90742d7d5da3',
    stability: '0x9502b7c397e9aa22fe9db7ef7daf21cd2aebe56b',
    surplus: '0x36e6cbdf68f64cf00fc3a6c634a25be32dd0a235',
    zappers: [
      '0xbd69d3e0ea967d146e925b7572b765c8e9c4127d',
      '0xe85230de04147c4ea363b21cdb801c1c19df0a56',
    ],
  },
  rETH: {
    nft: '0x7ae430e25b67f19b431e1d1dc048a5bcf24c0873',
    operations: '0xe8119fc02953b27a1b48d2573855738485a17329',
    stability: '0xd442e41019b7f5c4dd78f50dc03726c446148695',
    surplus: '0xba4a2bd8b76df84cac98eba3f4b967d8423192bf',
    zappers: [
      '0xbe8b230dcd12e246f5edc5c103cc98be68ab636f',
      '0x75036b1d6de5665c60f5c33bb4a64e8e123211a2',
    ],
  },
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const word = (v: string | bigint) => BigInt(v).toString(16).padStart(64, '0');
const address = (w: bigint) => '0x' + w.toString(16).padStart(40, '0');

/** Calls a contract and returns at least `n` whole words, or throws. */
const read = async (
  rpc: Rpc,
  to: string,
  data: string,
  n: number,
  block: string
) => {
  const got = await rpc('eth_call', [{ to, data }, block]);
  if (
    typeof got !== 'string' ||
    !/^0x([0-9a-f]{64})+$/i.test(got) ||
    got.length < 2 + 64 * n
  )
    throw new Error('Could not read the position');
  return got
    .slice(2)
    .match(/.{64}/g)!
    .map((w) => BigInt('0x' + w));
};

/** Does this address owe anything in this Aave market? */
const owes = async (rpc: Rpc, provider: string, who: string, block: string) => {
  const [pool] = await read(rpc, provider, '0x026b1d5f', 1, block); // getPool()
  const account = await read(
    rpc,
    address(pool),
    '0xbf92857c' + word(who),
    6,
    block
  ); // getUserAccountData
  return account[1] > 0n; // total debt
};

/** For Deps.refuse: why this asset should not move now, or nothing. */
export const refuse: Deps['refuse'] = async (
  rpc,
  chainId,
  from,
  asset,
  block
) => {
  if (chainId !== 1 || asset.kind === 'native') return;
  for (const [market, provider] of Object.entries(AAVE)) {
    if (asset.kind !== 'erc20') break;
    const backs = async () => {
      if (!(await owes(rpc, provider, from, block))) return false;
      const [data] = await read(rpc, provider, '0xe860accb', 1, block); // getPoolDataProvider()
      return (await read(rpc, address(data), '0xf561ae41', 2, block)).includes(
        BigInt(asset.token)
      ); // getAllATokens()
    };
    if (
      await backs().catch(() => {
        throw new Error(`Could not check Aave ${market}`);
      })
    )
      return `Repay your Aave ${market} loan first. This deposit may back it`;
  }
  for (const { nft, operations, zappers } of Object.values(LIQUITY)) {
    if (asset.kind !== 'erc721' || !same(asset.token, nft)) continue;
    const first = async (at: string, selector: string, n: number) =>
      address((await read(rpc, at, selector + word(asset.id), n, block))[0]);
    // Liquity's website makes its own helper the manager. Each helper keeps a manager of its own.
    for (const at of [operations, ...zappers]) {
      const who = await first(at, '0x0e01617c', 2); // removeManagerReceiverOf(id)
      if (BigInt(who) && !zappers.some((z) => same(z, who)))
        return `${who} may withdraw from this Liquity loan, also after a move. Remove that manager first, at ${at}`;
    }
    const delegate = await first(operations, '0x4c1306b3', 4); // getInterestIndividualDelegateOf(id)
    if (BigInt(delegate))
      return `${delegate} may change this Liquity loan's interest rate, also after a move. Remove that delegate first, at ${operations}`;
    if (same(await first(operations, '0xa0df5cd5', 1), from))
      // interestBatchManagerOf(id)
      return "The old address sets this Liquity loan's interest rate, also after a move. Leave its batch first";
  }
};

/** What stays tied to this address and needs its own exit first. */
export const tiedTo = async (
  rpc: Rpc,
  chainId: number,
  who: string,
  block = 'latest'
) => {
  if (chainId !== 1) return ['Aave and Liquity are only checked on Ethereum'];
  const notes: string[] = [];
  const look = async (
    name: string,
    what: string,
    found: () => Promise<boolean>
  ) => {
    const yes = await found().catch(() => undefined);
    if (yes !== false)
      notes.push(yes ? `${name}: ${what}` : `${name}: could not check`);
  };
  for (const [market, provider] of Object.entries(AAVE))
    await look(`Aave ${market} loan`, 'repay it first. It cannot move', () =>
      owes(rpc, provider, who, block)
    );
  for (const [coll, { stability, surplus }] of Object.entries(LIQUITY)) {
    const has = async (at: string, selector: string) =>
      (await read(rpc, at, selector + word(who), 1, block))[0] > 0n;
    await look(
      `Liquity ${coll} Stability Pool`,
      'withdraw it first. It cannot move',
      async () =>
        (await has(stability, '0xfc7e286d')) ||
        (await has(stability, '0x7b4c6287'))
    ); // deposits, stashedColl
    await look(
      `Liquity ${coll} left over from a liquidation`,
      'claim it first. It cannot move',
      () => has(surplus, '0x9b56d6c9')
    ); // getCollateral
  }
  return notes;
};
