/**
 * Mover: "move all of this asset, except what I keep, to my next address".
 *
 * One asset, one transaction, one signature at a time. It empties an exposed
 * address. It is also how a sealed address starts spending: the savings leave
 * for a fresh address and the kept amount stays, to be spent from the old one
 * with the wallet's ordinary send screen.
 *
 * Rules:
 *  1. No recipient can be typed, pasted or passed in as text. The only one is
 *     a Destination: an address this wallet just derived again from its backup.
 *  2. A transfer uses the next nonce the network reports. Of all transfers made
 *     for one nonce, at most one can land. Nothing is stored: to resume or
 *     retry, plan again.
 *  3. Nothing is broadcast until the signed bytes match the plan exactly.
 *  4. Only the chain says what happened. A broadcast error never does.
 *
 * It never says "safe". It says where an asset is, or that it could not check.
 * A network source that lies can cause a failed transfer, a fee up to `limit`,
 * or a wrong amount, left behind or sent to the new address. It can say
 * "arrived" when nothing did, and hide that the destination was used elsewhere.
 * It cannot choose who receives.
 */
export type Asset =
  | { kind: 'native' }
  | { kind: 'erc20'; token: string }
  | { kind: 'erc721' | 'erc1155'; token: string; id: bigint };

export type Fees = {
  maxFee: bigint;
  tip: bigint;
  l1: bigint; // rollup data fee to hold back, with a margin. 0n elsewhere
  limit: bigint; // the most this transfer may cost. On rollups `l1` is an estimate
};

/** "Move all of `asset` from `from` to `to`, except what I keep." */
export type Request = {
  chainId: number;
  from: string;
  to: Destination;
  asset: Asset;
  fees: Fees;
  keep?: bigint; // of a token: how much stays
  keepNative: bigint; // native coin no transfer may touch, not even for its fee
  replace?: boolean; // work over the one transaction that is waiting. Raise the fee
  maxAge?: number; // seconds. Raise it only if the user accepts an older block
};

/** One transfer, ready to review and sign. */
export type Step = {
  chainId: number;
  from: string;
  nonce: number;
  to: Destination;
  asset: Asset;
  amount: bigint;
  gas: bigint;
  maxFee: bigint;
  tip: bigint;
};
export type Tx = {
  chainId: number;
  from: string;
  nonce: number;
  to: string;
  value: bigint;
  data: string;
  gas: bigint;
  maxFee: bigint;
  tip: bigint;
};
export type Signed = { step: Step; raw: string; hash: string };
export type Rpc = (method: string, params: unknown[]) => Promise<any>;

export type Deps = {
  rpc: (chainId: number) => Rpc; // uncached, with a timeout
  nativeTwins: (chainId: number) => string[]; // token addresses that are the native coin itself
  reasonFor: (address: string) => string | undefined; // the seal's record
  /** Why this asset should not move now, for positions that need care. See defi.ts. */
  refuse: (
    rpc: Rpc,
    chainId: number,
    from: string,
    asset: Asset,
    block: string
  ) => Promise<string | undefined>;
  sign: (tx: Tx) => Promise<string>; // signs only. Must not broadcast
  decode: (raw: string) => Tx & { hash: string }; // `from` is the recovered signer
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const word = (v: string | bigint) => BigInt(v).toString(16).padStart(64, '0');

/** Reads a hex number. An empty or odd reply must never read as zero. */
const num = (v: unknown) => {
  if (typeof v !== 'string' || !/^0x[0-9a-f]+$/i.test(v))
    throw new Error('Could not read the network');
  return BigInt(v);
};

/** How much of an asset an address holds at a block. Throws if it cannot tell. */
const held = async (rpc: Rpc, a: Asset, who: string, block: string) => {
  if (a.kind === 'native')
    return num(await rpc('eth_getBalance', [who, block]));
  const data =
    a.kind === 'erc20'
      ? '0x70a08231' + word(who)
      : a.kind === 'erc721'
      ? '0x6352211e' + word(a.id)
      : '0x00fdd58e' + word(who) + word(a.id);
  const got = num(await rpc('eth_call', [{ to: a.token, data }, block]));
  return a.kind === 'erc721' ? (got === BigInt(who) ? 1n : 0n) : got;
};

/** Has this address sent a transaction, or does it have code? */
const used = async (rpc: Rpc, who: string, block: string) => {
  const count = num(await rpc('eth_getTransactionCount', [who, block]));
  const code = await rpc('eth_getCode', [who, block]);
  if (typeof code !== 'string' || !code.startsWith('0x'))
    throw new Error('Could not read the network');
  return count > 0n || code !== '0x';
};

/** An address that may receive. Only Destination.prove can make one. */
export class Destination {
  readonly address: string;
  private constructor(address: string) {
    this.address = address;
  }

  /**
   * `derive` derives the address now, from the backup, asking for any
   * passphrase again. `loaded` is the same account in the wallet's signer.
   * `chains` is every network the wallet knows. One that cannot be checked
   * blocks the address unless the user accepted that network by name.
   */
  static prove = async (
    d: Deps,
    loaded: string,
    derive: () => Promise<string>,
    chains: number[],
    accepted: number[] = []
  ) => {
    if (!same(await derive(), loaded))
      throw new Error('The backup gives a different address');
    if (d.reasonFor(loaded))
      throw new Error('This address is recorded as exposed');
    const unknown: number[] = [];
    await Promise.all(
      chains.map(async (id) => {
        const was = await used(d.rpc(id), loaded, 'latest').catch(
          () => undefined
        );
        if (was)
          throw new Error(`This address was already used on chain ${id}`);
        if (was === undefined && !accepted.includes(id)) unknown.push(id);
      })
    );
    if (unknown.length)
      throw new Error(`Could not check chains ${unknown.join(', ')}`);
    return new Destination(loaded);
  };
}

/** The only place a transaction is made. */
export const encode = ({ asset: a, amount, to, ...rest }: Step): Tx => {
  if (a.kind === 'native')
    return { ...rest, to: to.address, value: amount, data: '0x' };
  const data =
    a.kind === 'erc20'
      ? '0xa9059cbb' + word(to.address) + word(amount)
      : a.kind === 'erc721'
      ? '0x42842e0e' + word(rest.from) + word(to.address) + word(a.id)
      : '0xf242432a' +
        word(rest.from) +
        word(to.address) +
        word(a.id) +
        word(amount) +
        word(160n) +
        word(0n);
  return { ...rest, to: a.token, value: 0n, data };
};

export class Mover {
  private d: Deps;
  private checked = new WeakSet<Signed>(); // what sign() compared. Only this may be sent
  constructor(deps: Deps) {
    this.d = deps;
  }

  /**
   * Reads the chain and works out one transfer, or throws the reason there is
   * none. Signs nothing. Move native coin last: the others need it for fees.
   */
  plan = async ({
    chainId,
    from,
    to,
    asset,
    fees,
    keep = 0n,
    keepNative,
    replace = false,
    maxAge = 3600,
  }: Request): Promise<Step> => {
    this.checkEnds(from, to);
    if (keep < 0n || keepNative < 0n)
      throw new Error('Keep cannot be negative');
    if (asset.kind === 'native' && keep)
      throw new Error('Use keepNative for native coin');
    const twins = this.d.nativeTwins(chainId);
    if (asset.kind === 'erc20' && twins.some((t) => same(t, asset.token)))
      throw new Error('This is the native coin. Move it as native coin');

    const rpc = this.d.rpc(chainId);
    if (num(await rpc('eth_chainId', [])) !== BigInt(chainId))
      throw new Error('Wrong network');
    const head = await rpc('eth_getBlockByNumber', ['latest', false]);
    const block: string = head.number;
    const age = Math.round(Date.now() / 1000 - Number(num(head.timestamp)));
    if (age > maxAge)
      throw new Error(
        `The newest block is ${age} seconds old, by this computer's clock`
      );

    const nonce = Number(
      num(await rpc('eth_getTransactionCount', [from, block]))
    );
    const waiting =
      Number(num(await rpc('eth_getTransactionCount', [from, 'pending']))) -
      nonce;
    if (waiting < 0)
      throw new Error('The network answers do not agree. Try again');
    if (waiting > 1)
      throw new Error(
        'Several transactions are waiting. Finish or cancel them in the activity list'
      );
    if (waiting && !replace)
      throw new Error('A transaction from this address is still waiting');
    if (await used(rpc, to.address, block))
      throw new Error('The destination was already used on this chain');

    const coins = await held(rpc, { kind: 'native' }, from, block);
    const amount =
      asset.kind === 'native'
        ? coins - keepNative
        : (await held(rpc, asset, from, block)) - keep;
    const step: Step = {
      chainId,
      from,
      nonce,
      to,
      asset,
      amount,
      gas: 0n,
      maxFee: fees.maxFee,
      tip: fees.tip,
    };
    if (amount <= 0n) throw new Error(`Nothing to move at block ${num(block)}`);

    const no = await this.d.refuse(rpc, chainId, from, asset, block);
    if (no) throw new Error(no);

    const tx = encode(asset.kind === 'native' ? { ...step, amount: 1n } : step);
    const call = {
      from,
      to: tx.to,
      data: tx.data,
      value: '0x' + tx.value.toString(16),
    };
    // Some tokens answer "false" instead of failing. Their receipt looks like success.
    if (
      asset.kind === 'erc20' &&
      /^0x0{64}$/.test(await rpc('eth_call', [call, block]))
    )
      throw new Error('The token refuses this transfer');
    step.gas = (num(await rpc('eth_estimateGas', [call, block])) * 5n) / 4n;
    const cost = step.gas * fees.maxFee + fees.l1;
    if (cost > fees.limit) throw new Error('The fee is above your limit');
    if (cost > coins - keepNative)
      throw new Error(
        'Not enough native coin for the fee, beyond what you keep'
      );
    if (asset.kind === 'native') {
      step.amount -= cost;
      if (step.amount < cost * 10n)
        throw new Error('The fee could be more than a tenth of it');
    }
    // The readings above belong together only if that block is still the one we started from.
    if ((await rpc('eth_getBlockByNumber', [block, false]))?.hash !== head.hash)
      throw new Error('The chain changed. Try again');
    return step;
  };

  /** Signs and compares. Nothing has left this computer yet. */
  sign = async (step: Step): Promise<Signed> => {
    this.checkEnds(step.from, step.to);
    const tx = encode(step);
    const raw = await this.d.sign(tx);
    const got = this.d.decode(raw);
    for (const k of Object.keys(tx) as (keyof Tx)[])
      if (!same(String(got[k]), String(tx[k])))
        throw new Error(`The signer changed ${k}`);
    const signed = Object.freeze({ step, raw, hash: got.hash });
    this.checked.add(signed);
    return signed;
  };

  /** Broadcasts. Repeating it is harmless. The returned error is for display only. */
  send = async (signed: Signed): Promise<string | undefined> => {
    if (!this.checked.has(signed))
      throw new Error('Only bytes checked by sign() can be sent');
    try {
      await this.d.rpc(signed.step.chainId)('eth_sendRawTransaction', [
        signed.raw,
      ]);
    } catch (e: any) {
      return String(e?.message ?? e);
    }
  };

  /**
   * What became of one transaction.
   * 'waiting': not mined yet, or dropped. 'reverted': mined, and it failed.
   * 'arrived': mined, and in that block the old address lost some of the asset
   * and the new one gained some. 'unproven': mined, but the balances do not show
   * it. 'mined': those balances could not be read. 'nonce used': something used
   * this nonce, and the node has no receipt for ours. 'unclear': no usable answer.
   * For anything but 'arrived', show whereIs.
   */
  outcome = async ({ step: s, hash }: Signed) => {
    const rpc = this.d.rpc(s.chainId);
    try {
      const count = num(
        await rpc('eth_getTransactionCount', [s.from, 'latest'])
      ); // before the receipt
      const r = await rpc('eth_getTransactionReceipt', [hash]);
      if (!r) return count > BigInt(s.nonce) ? 'nonce used' : 'waiting';
      if (!same(r.transactionHash, hash)) return 'unclear';
      if (
        (await rpc('eth_getBlockByNumber', [r.blockNumber, false])).hash !==
        r.blockHash
      )
        return 'unclear';
      if (num(r.status) !== 1n) return 'reverted';
      const before = '0x' + (num(r.blockNumber) - 1n).toString(16);
      const change = async (who: string) =>
        (await held(rpc, s.asset, who, r.blockNumber)) -
        (await held(rpc, s.asset, who, before));
      const moved = (async () =>
        (await change(s.from)) < 0n && (await change(s.to.address)) > 0n)();
      return await moved.then(
        (yes) => (yes ? 'arrived' : 'unproven'),
        () => 'mined'
      );
    } catch {
      return 'unclear';
    }
  };

  /** Where an asset was at one block, and when that was. Missing: could not check. */
  whereIs = async (
    chainId: number,
    from: string,
    to: Destination,
    asset: Asset
  ) => {
    const rpc = this.d.rpc(chainId);
    const head = await rpc('eth_getBlockByNumber', ['latest', false]).catch(
      () => undefined
    );
    const at = async (who: string) =>
      head?.number
        ? held(rpc, asset, who, head.number).catch(() => undefined)
        : undefined;
    return {
      time: head?.timestamp && Number(head.timestamp),
      old: await at(from),
      new: await at(to.address),
    };
  };

  private checkEnds = (from: string, to: Destination) => {
    if (!(to instanceof Destination))
      throw new Error('Not a proven destination');
    if (this.d.reasonFor(to.address))
      throw new Error('The destination is now recorded as exposed');
    const why = this.d.reasonFor(from); // recorded, so it cannot be the destination
    if (!why || why === 'attempted')
      throw new Error('Retire this address first: signing exposes it');
  };
}
