// Test stand-in for the seal: the standalone prototype of
// src/background/service/bunker.ts, with the same rules. Used only by the tests.
/**
 * Bunker mode: the record of which addresses have revealed their public key,
 * and the one check that runs before any signature.
 *
 * Rules:
 *  1. Entries in `seen` are never removed.
 *  2. Mode on: only an address known to be exposed can sign. One that merely
 *     attempted a signature (it may have been cancelled) stays refused.
 *  3. Mode off: the attempt is recorded before the key is used. If storage
 *     fails, signing continues and the entry is kept in memory until a write
 *     succeeds. Switching the mode on fails until then.
 *  4. If init() has not completed, nothing signs.
 *
 * Absence from `seen` means "nothing recorded". It never means "safe".
 */
export type Reason =
  | 'attempted'
  | 'nonce'
  | 'delegated'
  | 'imported'
  | 'retired';

export type BunkerState = {
  enabled: boolean;
  seen: Record<string, { at: number; reason: Reason }>;
};

type Storage = {
  get: (key: string) => Promise<any>;
  set: (key: string, value: any) => Promise<void>;
};

const KEY = 'bunker';

export class SealedAddressError extends Error {
  constructor(address: string) {
    super(`Sealed address ${address}: signing would reveal its public key`);
    this.name = 'SealedAddressError';
  }
}

export class BunkerService {
  private state?: BunkerState;
  private unsaved = false;
  private queue: Promise<unknown> = Promise.resolve();
  private storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;
  }

  init = async () => {
    const saved = await this.storage.get(KEY);
    this.state = { enabled: false, seen: {}, ...saved };
  };

  isEnabled = () => this.loaded().enabled;

  /** Why this address is recorded, or undefined if nothing is recorded. */
  reasonFor = (address: string): Reason | undefined =>
    this.loaded().seen[address.toLowerCase()]?.reason;

  setEnabled = (enabled: boolean) =>
    this.inTurn(() => this.save({ ...this.loaded(), enabled }));

  markExposed = (address: string, reason: Exclude<Reason, 'attempted'>) =>
    this.inTurn(async () => {
      const known = this.reasonFor(address);
      if (known && known !== 'attempted') return;
      await this.save(this.withEntry(address, reason));
    });

  /** Call immediately before a key is used. Throwing means: do not sign. */
  beforeSign = (address: string) =>
    this.inTurn(async () => {
      const known = this.reasonFor(address);
      if (this.isEnabled()) {
        if (known && known !== 'attempted') return;
        throw new SealedAddressError(address);
      }
      if (known && !this.unsaved) return;
      const next = known ? this.loaded() : this.withEntry(address, 'attempted');
      try {
        await this.save(next);
      } catch (e) {
        // Mode is off: a full disk must not lock ordinary users out of signing.
        console.error('[bunker] signature attempt not saved yet', e);
        this.state = next;
        this.unsaved = true;
      }
    });

  private loaded = () => {
    if (!this.state) throw new Error('Bunker record not loaded');
    return this.state;
  };

  private withEntry = (address: string, reason: Reason): BunkerState => {
    const s = this.loaded();
    const entry = { at: Date.now(), reason };
    return { ...s, seen: { ...s.seen, [address.toLowerCase()]: entry } };
  };

  /** Writes the whole state, so one success also saves earlier failures. */
  private save = async (next: BunkerState) => {
    await this.storage.set(KEY, next);
    this.state = next;
    this.unsaved = false;
  };

  /** One operation at a time: each check and its write cannot be split. */
  private inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const result = this.queue.then(job);
    this.queue = result.catch(() => undefined);
    return result;
  };
}
