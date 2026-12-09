import EventEmitter from 'events';
import { TypedTransaction } from '@ethereumjs/tx';
import {
  bytesToHex,
  hexToBytes,
  hashPersonalMessage,
  toChecksumAddress,
} from '@ethereumjs/util';
import { SignTypedDataVersion, TypedDataUtils } from '@metamask/eth-sig-util';
import { v4 as uuidv4 } from 'uuid';
import eventBus from '@/eventBus';
import { EVENTS } from '@/constant/events';
import { isSameAddress } from '@/background/utils';
import {
  BURNER_KEY_SLOTS,
  BurnerCardError,
  BurnerSignature,
  ownershipMessageHeader,
  personalMessageDigest,
  publicKeyToAddress,
  verifyCardSignature,
} from '@/utils/burner/burnerCard';

const keyringType = 'Burner Hardware';

/** The gateway session lasts 10 minutes; a request never outlives it. */
const SIGN_REQUEST_TIMEOUT = 10 * 60 * 1000;

export interface BurnerAccount {
  address: string;
  keyNo: number;
  /** Compressed public key of the slot, hex without 0x. */
  publicKey: string;
}

export type BurnerSignKind = 'transaction' | 'personal_message' | 'typed_data';

/** A card and the signature that proves the user holds it. */
export interface BurnerCardToAdd {
  publicKey: string;
  keyNo: number;
  message: string;
  signature: BurnerSignature;
}

/** What the signing page needs to ask the card. Never contains a PIN. */
export interface BurnerSignRequest {
  id: string;
  address: string;
  keyNo: number;
  digest: string;
  kind: BurnerSignKind;
}

interface PendingRequest {
  request: BurnerSignRequest;
  resolve: (sig: BurnerSignature) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * One account per Burner card. The keyring only knows addresses; signing goes
 * through a request that the approval page answers with the card's signature
 * (the PIN never reaches the background). Every signature is checked against
 * the account before it is used.
 */
class BurnerKeyring extends EventEmitter {
  static type = keyringType;
  type = keyringType;
  signingDiagnosticsProvider = 'burner';
  accounts: BurnerAccount[] = [];

  private cardToAdd?: BurnerAccount;
  private pending?: PendingRequest;

  constructor(opts: { accounts?: BurnerAccount[] } = {}) {
    super();
    this.deserialize(opts);
  }

  serialize() {
    return Promise.resolve({ accounts: this.accounts });
  }

  deserialize(opts: { accounts?: BurnerAccount[] } = {}) {
    this.accounts = opts.accounts || [];
    return Promise.resolve();
  }

  getAccounts() {
    return Promise.resolve(this.accounts.map((a) => a.address));
  }

  /**
   * Accepts a card only with a signature of the ownership message by the
   * card's key, so a typo or a different card can never be added.
   */
  setCardToAdd({ publicKey, keyNo, message, signature }: BurnerCardToAdd) {
    if (!(BURNER_KEY_SLOTS as readonly number[]).includes(keyNo)) {
      throw new Error('Unexpected key slot');
    }
    const address = publicKeyToAddress(publicKey);
    if (!message.startsWith(ownershipMessageHeader(address, keyNo))) {
      throw new Error('The ownership message does not match this card.');
    }
    verifyCardSignature(
      { signature: { raw: signature } },
      personalMessageDigest(message),
      address
    );
    this.cardToAdd = { address, keyNo, publicKey };
  }

  addAccounts() {
    const card = this.cardToAdd;
    this.cardToAdd = undefined;
    if (!card) return Promise.reject(new Error('No Burner card to add'));
    if (this.accounts.some((a) => isSameAddress(a.address, card.address))) {
      return Promise.reject(
        new Error('The address you are trying to import is duplicate')
      );
    }
    this.accounts.push(card);
    return Promise.resolve([card.address]);
  }

  removeAccount(address: string) {
    this.accounts = this.accounts.filter(
      (a) => !isSameAddress(a.address, address)
    );
  }

  exportAccount() {
    return Promise.reject(new Error('Not supported on this device'));
  }

  getSignRequest(): BurnerSignRequest | undefined {
    return this.pending?.request;
  }

  /** Called by the approval page with the card's answer. Verifies before resolving. */
  submitSignature(id: string, signature: BurnerSignature) {
    const pending = this.pending;
    if (!pending || pending.request.id !== id) {
      throw new Error('This signing request is no longer active.');
    }
    let verified: BurnerSignature;
    try {
      verified = verifyCardSignature(
        { signature: { raw: signature } },
        pending.request.digest,
        pending.request.address
      );
    } catch (e) {
      this.settle(id);
      pending.reject(e);
      throw e;
    }
    this.settle(id);
    pending.resolve(verified);
  }

  /** Called by the approval page when the card refused or the user gave up. */
  rejectSignRequest(id: string, message: string) {
    const pending = this.pending;
    if (!pending || pending.request.id !== id) return;
    this.settle(id);
    pending.reject(
      new Error(message || 'Signing with the Burner card failed.')
    );
  }

  /** Drops the pending request: its approval was dismissed or the wallet locked. */
  cancel() {
    if (this.pending) {
      this.rejectSignRequest(this.pending.request.id, 'User cancelled');
    }
  }

  cleanUp() {
    this.cancel();
  }

  async signTransaction(address: string, tx: TypedTransaction) {
    const digest = bytesToHex(tx.getHashedMessageToSign());
    const sig = await this.requestSignature(address, digest, 'transaction');
    const r = hexToBytes(sig.r);
    const s = hexToBytes(sig.s);
    // legacy: 27/28 plus the EIP-155 offset; typed transactions: y-parity
    const signed =
      tx.type === 0
        ? tx.addSignature(BigInt(sig.v), r, s, true)
        : tx.addSignature(BigInt(sig.v - 27), r, s);
    if (!isSameAddress(signed.getSenderAddress().toString(), address)) {
      throw new BurnerCardError(
        'wrong-card',
        'The signed transaction does not come from this account.'
      );
    }
    return signed;
  }

  signMessage(address: string, data: string) {
    return this.signPersonalMessage(address, data);
  }

  async signPersonalMessage(address: string, data: string) {
    const digest = bytesToHex(hashPersonalMessage(hexToBytes(data as any)));
    return toRsvHex(
      await this.requestSignature(address, digest, 'personal_message')
    );
  }

  async signTypedData(address: string, data: any, opts: { version?: string }) {
    if (opts?.version !== 'V3' && opts?.version !== 'V4') {
      throw new Error('Burner cards only support typed data V3 and V4');
    }
    const typedData = typeof data === 'string' ? JSON.parse(data) : data;
    const digest = bytesToHex(
      TypedDataUtils.eip712Hash(
        typedData,
        opts.version === 'V4'
          ? SignTypedDataVersion.V4
          : SignTypedDataVersion.V3
      )
    );
    return toRsvHex(await this.requestSignature(address, digest, 'typed_data'));
  }

  private requestSignature(
    address: string,
    digest: string,
    kind: BurnerSignKind
  ): Promise<BurnerSignature> {
    const account = this.accounts.find((a) =>
      isSameAddress(a.address, address)
    );
    if (!account) {
      return Promise.reject(new Error('Unknown Burner account'));
    }
    if (this.pending) {
      // only one request can be on the page; the older one is abandoned
      const old = this.pending;
      this.settle(old.request.id);
      old.reject(new Error('Replaced by a newer signing request.'));
    }
    const request: BurnerSignRequest = {
      id: uuidv4(),
      address: toChecksumAddress(account.address),
      keyNo: account.keyNo,
      digest,
      kind,
    };
    return new Promise<BurnerSignature>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.rejectSignRequest(request.id, 'The signing request expired.');
      }, SIGN_REQUEST_TIMEOUT);
      this.pending = { request, resolve, reject, timer };
      eventBus.emit(EVENTS.broadcastToUI, {
        method: EVENTS.BURNER.SIGN_REQUEST,
        params: request,
      });
    });
  }

  private settle(id: string) {
    if (this.pending?.request.id !== id) return;
    clearTimeout(this.pending.timer);
    this.pending = undefined;
  }
}

const toRsvHex = (sig: BurnerSignature) =>
  `0x${sig.r.slice(2)}${sig.s.slice(2)}${sig.v.toString(16)}`;

export default BurnerKeyring;
