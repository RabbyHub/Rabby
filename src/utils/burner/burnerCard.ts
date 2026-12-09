/**
 * Burner (Arx HaLo) card protocol shared by the keyring (background), the
 * signing UI and the tests. No browser APIs here: the transport that reaches
 * the card is injected through `BurnerTransport`.
 *
 * Slot choice follows libburner (MIT, arx-research/libburner,
 * burnerTagData/dataStructDecoder.ts): slot 9 if it has a key, else slot 8.
 *
 * PIN safety: a Burner card is permanently disabled after 20 wrong PINs.
 * Nothing in this file retries a command, and `BurnerPinGuard` makes sure one
 * request id can carry at most one PIN-bearing command.
 */
import {
  bytesToHex,
  ecrecover,
  hashPersonalMessage,
  hexToBytes,
  publicToAddress,
  toChecksumAddress,
} from '@ethereumjs/util';
import { secp256k1 } from '@noble/curves/secp256k1';

export const BURNER_KEY_SLOTS = [9, 8] as const;
export const BURNER_MAX_PIN_ATTEMPTS = 20;

export type BurnerKeySlot = typeof BURNER_KEY_SLOTS[number];

type DataStructType = 'compressedPublicKey' | 'keySlotFailedAuthCtr';

export type BurnerCommand =
  | {
      name: 'get_data_struct_v2';
      spec: { type: DataStructType; index: number }[];
    }
  | {
      name: 'sign';
      keyNo: number;
      digest?: string;
      message?: string;
      format?: 'text';
      password: string;
    };

/** Whatever reaches the card: the HaLo Gateway in the extension, a software key in tests. */
export interface BurnerTransport {
  exec(command: BurnerCommand): Promise<any>;
}

export interface BurnerCardInfo {
  keyNo: BurnerKeySlot;
  /** Compressed secp256k1 public key, hex without 0x. */
  publicKey: string;
  address: string;
  /** Failed PIN attempts on this slot, when the card reports it. */
  failedAttempts?: number;
}

export interface BurnerSignature {
  r: string;
  s: string;
  v: number;
}

const strip0x = (hex: string) => (hex.startsWith('0x') ? hex.slice(2) : hex);

export const publicKeyToAddress = (publicKeyHex: string) => {
  const point = secp256k1.ProjectivePoint.fromHex(strip0x(publicKeyHex));
  // drop the 0x04 prefix of the uncompressed encoding
  const raw = point.toRawBytes(false).slice(1);
  return toChecksumAddress(bytesToHex(publicToAddress(raw)));
};

// keySlotAuthFailState is deliberately not requested: some firmware (seen on
// 01.C8.000043) answers it with fail level 0, which libhalo does not know, and
// the whole read then throws on the phone.
export const READ_CARD_COMMAND: BurnerCommand = {
  name: 'get_data_struct_v2',
  spec: BURNER_KEY_SLOTS.flatMap((index) => [
    { type: 'compressedPublicKey' as const, index },
    { type: 'keySlotFailedAuthCtr' as const, index },
  ]),
};

const valueOf = (res: any, type: DataStructType, index: number) => {
  const entry = res?.[type]?.[index];
  return entry && typeof entry === 'object' && 'value' in entry
    ? entry.value
    : undefined;
};

/** Parses a get_data_struct_v2 reply: slot 9 if it has a key, else slot 8. */
export const parseCardInfo = (res: any): BurnerCardInfo => {
  for (const keyNo of BURNER_KEY_SLOTS) {
    const publicKey = valueOf(res, 'compressedPublicKey', keyNo);
    if (typeof publicKey !== 'string' || !publicKey) continue;
    const failedAttempts = valueOf(res, 'keySlotFailedAuthCtr', keyNo);
    return {
      keyNo,
      publicKey: strip0x(publicKey).toLowerCase(),
      address: publicKeyToAddress(publicKey),
      failedAttempts:
        typeof failedAttempts === 'number' ? failedAttempts : undefined,
    };
  }
  throw new BurnerCardError(
    'no-key',
    'No key found in slot 9 or 8. This does not look like a Burner card.'
  );
};

export const readCard = async (transport: BurnerTransport) =>
  parseCardInfo(await transport.exec(READ_CARD_COMMAND));

/** The lines of the ownership message that bind it to one card key. */
export const ownershipMessageHeader = (address: string, keyNo: number) =>
  [
    'Add this Burner card to Rabby Wallet.',
    `Address: ${toChecksumAddress(address)}`,
    `Key slot: ${keyNo}`,
    '',
  ].join('\n');

export const buildOwnershipMessage = ({
  address,
  keyNo,
  nonce,
  issuedAt,
}: {
  address: string;
  keyNo: number;
  nonce: string;
  issuedAt: string;
}) =>
  ownershipMessageHeader(address, keyNo) +
  [`Nonce: ${nonce}`, `Issued at: ${issuedAt}`].join('\n');

export const personalMessageDigest = (message: string | Uint8Array) =>
  bytesToHex(
    hashPersonalMessage(
      typeof message === 'string' ? new TextEncoder().encode(message) : message
    )
  );

const HALF_ORDER = secp256k1.CURVE.n >> BigInt(1);

/**
 * Reads the signature from a libhalo `sign` reply and returns it only if it
 * recovers to `expectedAddress` over `digest`. The card's own claim of its
 * address is never trusted.
 */
export const verifyCardSignature = (
  output: any,
  digest: string,
  expectedAddress: string
): BurnerSignature => {
  const raw = output?.signature?.raw;
  if (
    !raw ||
    typeof raw.r !== 'string' ||
    typeof raw.s !== 'string' ||
    (raw.v !== 27 && raw.v !== 28)
  ) {
    throw new BurnerCardError(
      'bad-signature',
      'The card returned no signature.'
    );
  }
  const r = strip0x(raw.r).padStart(64, '0');
  const s = strip0x(raw.s).padStart(64, '0');
  if (r.length !== 64 || s.length !== 64 || BigInt(`0x${s}`) > HALF_ORDER) {
    throw new BurnerCardError(
      'bad-signature',
      'The card returned a malformed signature.'
    );
  }
  let recovered: string;
  try {
    recovered = toChecksumAddress(
      bytesToHex(
        publicToAddress(
          ecrecover(
            hexToBytes(`0x${strip0x(digest)}`),
            BigInt(raw.v),
            hexToBytes(`0x${r}`),
            hexToBytes(`0x${s}`)
          )
        )
      )
    );
  } catch (e) {
    throw new BurnerCardError(
      'bad-signature',
      'The signature from the card could not be verified.'
    );
  }
  if (recovered.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new BurnerCardError(
      'wrong-card',
      `This card signed as ${recovered}, not as ${toChecksumAddress(
        expectedAddress
      )}. Use the card that belongs to this account.`
    );
  }
  return { r: `0x${r}`, s: `0x${s}`, v: raw.v };
};

export type BurnerErrorKind =
  | 'wrong-pin'
  | 'locked'
  | 'wrong-card'
  | 'bad-signature'
  | 'unknown-outcome'
  | 'tap-failed'
  | 'not-connected'
  | 'no-key'
  | 'busy'
  | 'other';

/** `message` is for logs and the background; the UI translates `kind`. */
export class BurnerCardError extends Error {
  constructor(public kind: BurnerErrorKind, message: string) {
    super(message);
    this.name = 'BurnerCardError';
  }
}

const LOCK_ERRORS = [
  'ERROR_CODE_AUTH_SOFT_LOCKED',
  'ERROR_CODE_AUTH_HW_LOCKED',
];

/**
 * Maps an error thrown by the transport while a PIN-bearing command was out
 * to what the user must be told. Anything that is not a definite answer from
 * the card means the PIN may have reached it.
 */
export const classifyPinCommandError = (e: any): BurnerCardError => {
  if (e instanceof BurnerCardError) return e;
  const name = e?.name;
  if (name === 'ERROR_CODE_WRONG_PWD') {
    return new BurnerCardError(
      'wrong-pin',
      `Wrong PIN. The card rejected it and counted one failed attempt. Burner cards are permanently disabled after ${BURNER_MAX_PIN_ATTEMPTS} wrong PINs. Nothing was retried.`
    );
  }
  if (LOCK_ERRORS.includes(name)) {
    return new BurnerCardError(
      'locked',
      'The card locked this key after too many wrong PINs. Rabby cannot unlock it. Stop and check the card with Burner.'
    );
  }
  // the phone answered, so the gateway is fine; the tap itself did not finish
  if (
    e?.errorName === 'NFCAbortedError' ||
    e?.errorName === 'NFCOperationError'
  ) {
    return new BurnerCardError(
      'tap-failed',
      'The phone did not complete the tap. The card may have received the PIN.'
    );
  }
  if (e?.errorName === 'HaloTagError' || e?.errorName === 'HaloLogicError') {
    return new BurnerCardError('other', e.message);
  }
  return new BurnerCardError(
    'unknown-outcome',
    'The connection to the phone failed while the PIN was out. The card may have counted the attempt. Nothing was retried; check the failed-attempt counter before you try again.'
  );
};

/**
 * One request id, one PIN-bearing command, ever; and never two at a time.
 * The check and the mark happen synchronously before the first await, so a
 * double click or a re-render cannot slip a second command through.
 */
export class BurnerPinGuard {
  private used = new Set<string>();
  private inFlight = false;

  async run<T>(requestId: string, send: () => Promise<T>): Promise<T> {
    if (this.inFlight) {
      throw new BurnerCardError(
        'busy',
        'A command with your PIN is already on its way to the card.'
      );
    }
    if (!requestId || this.used.has(requestId)) {
      throw new BurnerCardError(
        'busy',
        'This request already went to the card once. Start a new signature to try again.'
      );
    }
    this.used.add(requestId);
    this.inFlight = true;
    try {
      return await send();
    } finally {
      this.inFlight = false;
    }
  }
}

/**
 * Sends one PIN-bearing `sign` command under the guard and verifies the
 * result. `digest` is a 32-byte hash (transactions, messages, typed data);
 * `text` is a short EIP-191 message, sent as text so the phone page shows it.
 */
export const signWithPin = async ({
  guard,
  transport,
  requestId,
  keyNo,
  pin,
  expectedAddress,
  ...payload
}: {
  guard: BurnerPinGuard;
  transport: BurnerTransport;
  requestId: string;
  keyNo: number;
  pin: string;
  expectedAddress: string;
} & ({ digest: string } | { text: string })) => {
  if (!pin) throw new BurnerCardError('other', 'Enter the card PIN.');
  const digest =
    'digest' in payload
      ? strip0x(payload.digest)
      : strip0x(personalMessageDigest(payload.text));
  const command: BurnerCommand =
    'digest' in payload
      ? { name: 'sign', keyNo, digest, password: pin }
      : {
          name: 'sign',
          keyNo,
          message: payload.text,
          format: 'text',
          password: pin,
        };
  const output = await guard.run(requestId, () =>
    transport.exec(command).catch((e) => {
      throw classifyPinCommandError(e);
    })
  );
  return verifyCardSignature(output, digest, expectedAddress);
};
