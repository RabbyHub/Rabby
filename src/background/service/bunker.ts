import { ethErrors } from 'eth-rpc-errors';
import { z } from 'zod';
import { storage } from 'background/webapi';
import i18n from './i18n';

/**
 * Bunker mode: the record of which addresses have revealed their public key,
 * and the one check that runs before any signature.
 *
 * Rules:
 *  1. Entries in `seen` are never removed.
 *  2. Mode on: only an address known to be exposed can sign. One that merely
 *     attempted a signature (it may have been cancelled) stays refused.
 *  3. Mode off: the attempt is recorded before the key is used. If storage
 *     fails, signing continues and the entry stays in memory. Every write
 *     saves the whole record, so switching the mode on fails until it is saved.
 *  4. If the record is not loaded, or is damaged, nothing signs.
 *  5. A signature that this wallet produced is recorded as `signed`. That is
 *     knowledge, not a guess, so the address counts as exposed afterwards.
 *  6. `checked` keeps the last network check that found nothing, so the page
 *     can say what was checked and when. It never unseals anything.
 *
 * Absence from `seen` means "nothing recorded". It never means "safe".
 *
 * This service does not use createPersistStore: that helper does not wait for
 * its write and shares the store with every window. Here the record must be
 * on disk before a key is used, and only the password-checked methods of the
 * wallet controller may change it.
 */
const reasonSchema = z.enum(['attempted', 'signed', 'nonce', 'retired']);

const bunkerStateSchema = z.object({
  enabled: z.boolean().default(false),
  seen: z
    .record(z.string(), z.object({ at: z.number(), reason: reasonSchema }))
    .default(() => ({})),
  checked: z
    .record(
      z.string(),
      z.object({ at: z.number(), networks: z.number(), failed: z.number() })
    )
    .default(() => ({})),
});

export type Reason = z.output<typeof reasonSchema>;
export type BunkerState = z.output<typeof bunkerStateSchema>;

type Storage = {
  get: (key: string) => Promise<any>;
  set: (key: string, value: any) => Promise<void>;
};

const KEY = 'bunker';

export class BunkerService {
  private state?: BunkerState;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private storage: Storage) {}

  init = async () => {
    const saved = bunkerStateSchema.safeParse(
      (await this.storage.get(KEY)) ?? {}
    );
    // A damaged record stays unloaded, so nothing signs (rule 4). Reading it
    // as "mode off" would let every sealed address sign.
    if (saved.success) this.state = saved.data;
    else console.error('[bunker] damaged record', saved.error);
  };

  /** False until `init` has read a valid record. Then nothing signs. */
  isLoaded = () => !!this.state;

  isEnabled = () => this.loaded().enabled;

  /** True when `beforeSign` would refuse this address right now. */
  isSealed = (address: string) => {
    const known = this.reasonFor(address);
    return this.isEnabled() && (!known || known === 'attempted');
  };

  /**
   * Replaces a record that could not be read. The new record has the mode on
   * and nothing recorded, so every address is sealed until it is checked or
   * unsealed again. It never runs over a record that loaded.
   */
  reset = () =>
    this.inTurn(async () => {
      if (this.state) throw new Error('Bunker record is readable');
      await this.save({ enabled: true, seen: {}, checked: {} });
    });

  /** Why this address is recorded, or undefined if nothing is recorded. */
  reasonFor = (address: string): Reason | undefined =>
    this.loaded().seen[address.toLowerCase()]?.reason;

  /** The last network check that found nothing, if there was one. */
  checkedFor = (address: string) =>
    this.loaded().checked[address.toLowerCase()];

  /** A check found no transaction. `failed`: networks that did not answer. */
  markChecked = (address: string, networks: number, failed: number) =>
    this.inTurn(async () => {
      const s = this.loaded();
      const entry = { at: Date.now(), networks, failed };
      const next = {
        ...s,
        checked: { ...s.checked, [address.toLowerCase()]: entry },
      };
      try {
        await this.save(next);
      } catch (e) {
        // Only a note for the screen. Keep it in memory.
        console.error('[bunker] check result not saved yet', e);
        this.state = next;
      }
    });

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
      if (known && known !== 'attempted') return;
      if (this.isEnabled()) {
        // The tag lets the UI tell this refusal from a failure worth a retry.
        throw ethErrors.rpc.transactionRejected({
          message: i18n.t('page.bunker.refused'),
          data: { bunker: 'sealed' },
        });
      }
      if (known) return;
      const next = this.withEntry(address, 'attempted');
      try {
        await this.save(next);
      } catch (e) {
        // Mode is off: a full disk must not lock ordinary users out of signing.
        console.error('[bunker] signature attempt not saved yet', e);
        this.state = next;
      }
    });

  /** Call after this wallet produced a signature. The key is public now. */
  afterSign = (address: string) =>
    this.inTurn(async () => {
      const known = this.reasonFor(address);
      if (known && known !== 'attempted') return;
      const next = this.withEntry(address, 'signed');
      try {
        await this.save(next);
      } catch (e) {
        // The signature exists either way. Keep the fact in memory.
        console.error('[bunker] signature not saved yet', e);
        this.state = next;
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
  };

  /** One operation at a time: each check and its write cannot be split. */
  private inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const result = this.queue.then(job);
    this.queue = result.catch(() => undefined);
    return result;
  };
}

export default new BunkerService(storage);
