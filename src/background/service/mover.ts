import { Common, Hardfork } from '@ethereumjs/common';
import { RLP } from '@ethereumjs/rlp';
import { TransactionFactory } from '@ethereumjs/tx';
import type { FeeMarketEIP1559TxData } from '@ethereumjs/tx';
import { bytesToHex, hexToBytes } from '@ethereumjs/util';
import {
  CAN_ESTIMATE_L1_FEE_CHAINS,
  CHAINS_ENUM,
  INTERNAL_REQUEST_ORIGIN,
  KEYRING_CLASS,
} from 'consts';
import { storage } from 'background/webapi';
import { findChain, getChainList } from '@/utils/chain';
import { isSameAddress } from 'background/utils';
import { Destination, Mover } from '../utils/mover/mover';
import type { Asset, Deps, Signed, Step, Tx } from '../utils/mover/mover';
import { refuse, tiedTo } from '../utils/mover/defi';
import bunkerService from './bunker';
import keyringService from './keyring';
import permissionService from './permission';
import signTextHistoryService from './signTextHistory';
import RPCService from './rpc';
import openapiService from './openapi';

/**
 * Connects the mover (utils/mover/mover.ts) to Rabby: default RPCs, the seed
 * phrase keyring and the bunker record.
 *
 * The UI sends choices only: which address, network and asset, and how much to
 * keep. The destination and the plan are made and kept here, so no window can
 * pass in a recipient or a transaction. Amounts cross to the UI as decimal
 * strings, because the message bridge cannot carry a bigint.
 *
 * First version: seed phrase addresses without a passphrase, on built-in
 * networks that have no separate rollup data fee.
 */

// Token addresses that are the network's native coin itself, by chain id.
const NATIVE_TWINS: Record<number, string[]> = {
  137: ['0x0000000000000000000000000000000000001010'], // Polygon POL
  42220: ['0x471EcE3750Da237f93B8E339c536989b8978a438'], // Celo CELO
};

// How many addresses after the last one in use are tried as the destination.
const CANDIDATES = 5;
// The review shows the real worst case. This only bounds a broken estimate.
const MAX_GAS = 1_000_000n;
// Where the chosen destination index is kept, by lowercase source address.
const SAVED = 'bunkerMoveTo';
const NO_NODE = 'No node is set up for this network';
const NO_ANSWER = 'The network did not answer, try again';

// A node that answers with an error sends a numeric code and a message. Any
// other failure (timeout, no connection, a bad reply) is no answer at all.
const fromNode = (e: any) =>
  e && typeof e.code === 'number' && typeof e.message === 'string';

export type MoveChoice = {
  chainId: number;
  asset:
    | { kind: 'native' }
    | { kind: 'erc20'; token: string }
    | { kind: 'erc721' | 'erc1155'; token: string; id: string };
  keep?: string; // of a token: how much stays, in its smallest unit
  keepNative: string; // native coin that stays, in wei
  replace?: boolean;
};

// The same settings the provider controller signs with.
const commonFor = (chainId: number) =>
  Common.custom({ chainId }, { hardfork: Hardfork.Prague, eips: [7702] });

const toTxData = (tx: Tx) =>
  ({
    type: 2,
    chainId: BigInt(tx.chainId),
    nonce: BigInt(tx.nonce),
    to: tx.to,
    value: tx.value,
    data: tx.data,
    gasLimit: tx.gas,
    maxFeePerGas: tx.maxFee,
    maxPriorityFeePerGas: tx.tip,
  } as FeeMarketEIP1559TxData);

const decode: Deps['decode'] = (raw) => {
  const bytes = hexToBytes(raw);
  // A type 2 transaction starts with 0x02. Nothing else is accepted.
  if (bytes[0] !== 2) throw new Error('Unexpected transaction type');
  // The chain id is the first field. The library needs it to read the rest.
  const [chainId] = RLP.decode(bytes.slice(1)) as Uint8Array[];
  const tx: any = TransactionFactory.fromSerializedData(bytes, {
    common: commonFor(Number(BigInt(bytesToHex(chainId)))),
  });
  if (tx.accessList.length) throw new Error('Unexpected access list');
  return {
    chainId: Number(tx.chainId),
    from: tx.getSenderAddress().toString(),
    nonce: Number(tx.nonce),
    to: tx.to.toString(),
    value: tx.value,
    data: bytesToHex(tx.data),
    gas: tx.gasLimit,
    maxFee: tx.maxFeePerGas,
    tip: tx.maxPriorityFeePerGas,
    hash: bytesToHex(tx.hash()),
  };
};

const seedKeyringOf = (address: string) => {
  const keyring: any = keyringService.keyrings.find(
    (item: any) =>
      item.type === KEYRING_CLASS.MNEMONIC &&
      item.mnemonic &&
      item.accounts.some((account: string) => isSameAddress(account, address))
  );
  if (!keyring) {
    throw new Error('Only seed phrase addresses can be moved for now');
  }
  if (keyring.needPassphrase || keyring.isSlip39) {
    throw new Error('Passphrase and SLIP-39 wallets are not supported yet');
  }
  return keyring;
};

const deps: Deps = {
  // Uncached reads from the network's default nodes, never from one a user or
  // a website added. A built-in network with no stored node is read through
  // Rabby's own server, as RPCService.requestDefaultRPC does. Neither path
  // goes through RpcCache, so a reading stays at the block it was asked for.
  rpc: (chainId) => async (method, params) => {
    const chain = findChain({ id: chainId });
    if (!chain || chain.isTestnet || !getChainList('mainnet').includes(chain)) {
      throw new Error(NO_NODE);
    }
    const urls = RPCService.getDefaultRPC(chain.serverId)?.rpcUrl || [];
    let first: unknown;
    try {
      if (!urls.length) {
        return await openapiService.ethRpc(chain.serverId, {
          origin: encodeURIComponent(INTERNAL_REQUEST_ORIGIN),
          method,
          params,
        });
      }
      for (const url of urls) {
        try {
          return await RPCService.defaultRPCRequest(url, method, params);
        } catch (e) {
          // An answer from a node outranks another node's silence.
          if (!first || (fromNode(e) && !fromNode(first))) first = e;
        }
      }
    } catch (e) {
      first = e;
    }
    throw fromNode(first) ? first : new Error(NO_ANSWER);
  },
  nativeTwins: (chainId) => NATIVE_TWINS[chainId] || [],
  reasonFor: (address) => bunkerService.reasonFor(address),
  refuse,
  // Signs only. Other keyrings may broadcast while "signing" (WalletConnect,
  // Coinbase) or need a device screen, so they are refused before the call.
  sign: async (tx) => {
    const keyring = seedKeyringOf(tx.from);
    const signed = await keyringService.signTransaction(
      keyring,
      TransactionFactory.fromTxData(toTxData(tx), {
        common: commonFor(tx.chainId),
      }),
      tx.from
    );
    return bytesToHex(signed.serialize());
  },
  decode,
};

// A message signed for a website gave that site the public key, with no
// transaction anywhere. A site connected with the address is a sign of use.
// Only this copy of Rabby is covered: other wallets cannot be seen.
const knownToWebsites = (address: string) =>
  signTextHistoryService.getHistory(address).length > 0 ||
  permissionService
    .getConnectedSites()
    .some(
      (site) => site.account && isSameAddress(site.account.address, address)
    );

class MoverService {
  private mover = new Mover(deps);
  private from?: string;
  private to?: Destination;
  private step?: Step;
  private signed?: Signed;

  constructor() {
    // A plan made before a lock must not be sent after an unlock.
    keyringService.on('lock', this.reset);
  }

  reset = () => {
    this.from = this.to = this.step = this.signed = undefined;
  };

  /**
   * Finds the next address of the same seed phrase that was never used, adds
   * it to the wallet, and keeps it as the only destination for `from`.
   * `accepted`: chain ids the user agreed to leave unchecked.
   */
  findDestination = async (from: string, accepted: number[] = []) => {
    this.reset();
    if (!bunkerService.isEnabled()) {
      // Otherwise the first website login would expose the new address.
      throw new Error('Turn on bunker mode first');
    }
    const keyring = seedKeyringOf(from);
    // A second keyring from the stored phrase: the "backup" to compare with.
    const Keyring = keyringService.getKeyringClassForType(
      KEYRING_CLASS.MNEMONIC
    );
    const backup: any = new Keyring({
      mnemonic: keyring.mnemonic,
      hdPath: keyring.hdPath,
    });
    const chains = getChainList('mainnet').map((chain) => chain.id);
    // Proves one index, or says why not. Adds nothing to the wallet.
    const prove = async (index: number) => {
      const [loaded] = keyring._addressFromIndex(index);
      if (knownToWebsites(loaded)) {
        throw new Error('This address was already used on a website');
      }
      const to = await Destination.prove(
        deps,
        loaded,
        async () => backup._addressFromIndex(index)[0],
        chains,
        accepted
      );
      return { to, loaded };
    };
    const use = async (index: number, to: Destination) => {
      this.to = to;
      this.from = from;
      // So its page shows the check that was just made. `accepted` networks
      // count as not answered. This never unseals anything.
      await bunkerService.markChecked(
        to.address,
        chains.length,
        accepted.filter((id) => chains.includes(id)).length
      );
      return { address: to.address, index: index + 1 };
    };
    // Not this address: try another one.
    const spent = (e: unknown) =>
      /already used|recorded as exposed/.test((e as Error)?.message || '');

    // The address found last time is proven again instead of adding one more.
    // The saved number is only a hint: any window can write it, so it must
    // name an address this wallet already added, and pass the same proof.
    const saved = await this.savedIndex(from);
    if (
      saved !== undefined &&
      !isSameAddress(keyring._addressFromIndex(saved)[0], from) &&
      keyring.accounts.some((account: string) =>
        isSameAddress(account, keyring._addressFromIndex(saved)[0])
      )
    ) {
      try {
        const { to } = await prove(saved);
        return await use(saved, to);
      } catch (e) {
        if (!spent(e)) throw e;
      }
    }

    const indexes: number[] = keyring.accounts.map(
      (account: string) => keyring.getInfoByAddress(account)?.index ?? 0
    );
    const start = Math.max(...indexes) + 1;
    let lastError: unknown;
    for (let index = start; index < start + CANDIDATES; index++) {
      let found: { to: Destination; loaded: string };
      try {
        found = await prove(index);
      } catch (e) {
        lastError = e;
        if (spent(e)) continue;
        throw e;
      }
      keyring.activeAccounts([index]);
      await keyringService.persistAllKeyrings();
      await this.saveIndex(from, index);
      return use(index, found.to);
    }
    throw lastError;
  };

  private savedIndex = async (from: string) => {
    const all = await storage.get(SAVED).catch(() => undefined);
    const index = all?.[from.toLowerCase()];
    return Number.isSafeInteger(index) && index >= 0
      ? (index as number)
      : undefined;
  };

  private saveIndex = async (from: string, index: number) => {
    try {
      const all = (await storage.get(SAVED)) || {};
      await storage.set(SAVED, { ...all, [from.toLowerCase()]: index });
    } catch (e) {
      // Only costs one more address on the next search.
      console.error('[mover] destination index not saved', e);
    }
  };

  /** Reads the chain and works out one transfer. Signs nothing. */
  plan = async (choice: MoveChoice) => {
    const { from, to } = this.ends();
    this.step = this.signed = undefined;
    const chain = findChain({ id: choice.chainId });
    if (!chain) throw new Error('Unknown network');
    if (CAN_ESTIMATE_L1_FEE_CHAINS.includes(chain.enum)) {
      throw new Error('Networks with a rollup data fee are not supported yet');
    }
    if (chain.enum === CHAINS_ENUM.LINEA) {
      // Its gas price depends on the transaction itself.
      throw new Error('Linea is not supported yet');
    }
    // Asked directly: service/gasMarket imports controller code, and a
    // service that loads the controller breaks the background's start.
    const levels = await openapiService.gasMarketV2({
      chainId: chain.serverId,
    });
    const level = levels.find((item) => item.level === 'normal');
    if (!level) throw new Error('Could not read the gas price');
    const maxFee = BigInt(Math.ceil(level.price));
    const tip = BigInt(Math.ceil(level.priority_price ?? level.price));
    const { asset: chosen } = choice;
    const asset: Asset =
      'id' in chosen
        ? { kind: chosen.kind, token: chosen.token, id: BigInt(chosen.id) }
        : chosen;
    const step = await this.mover.plan({
      chainId: choice.chainId,
      from,
      to,
      asset,
      fees: { maxFee, tip, l1: 0n, limit: maxFee * MAX_GAS },
      keep: BigInt(choice.keep || 0),
      keepNative: BigInt(choice.keepNative || 0),
      replace: choice.replace,
    });
    this.step = step;
    return {
      from,
      to: to.address,
      chainId: step.chainId,
      nonce: step.nonce,
      amount: step.amount.toString(),
      maxFeeCost: (step.gas * step.maxFee).toString(),
    };
  };

  /** Signs the planned transfer, compares it with the plan, and sends it. */
  send = async () => {
    if (!this.step) throw new Error('Plan the transfer first');
    const step = this.step;
    this.step = undefined; // one plan, one signature
    this.signed = await this.mover.sign(step);
    const error = await this.mover.send(this.signed);
    return { hash: this.signed.hash, error };
  };

  /** What became of the last transfer, and where the asset is now. */
  outcome = async () => {
    if (!this.signed) throw new Error('Nothing was sent');
    const { step } = this.signed;
    const where = await this.mover.whereIs(
      step.chainId,
      step.from,
      step.to,
      step.asset
    );
    return {
      result: await this.mover.outcome(this.signed),
      time: where.time,
      old: where.old?.toString(),
      new: where.new?.toString(),
    };
  };

  /** Positions that stay tied to the old address and need their own exit. */
  tied = (chainId: number) => {
    const { from } = this.ends();
    return tiedTo(deps.rpc(chainId), chainId, from);
  };

  private ends = () => {
    if (!this.from || !this.to) throw new Error('Find the new address first');
    return { from: this.from, to: this.to };
  };
}

export default new MoverService();
