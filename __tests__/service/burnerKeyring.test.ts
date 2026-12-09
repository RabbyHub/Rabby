/** @jest-environment node */
import { Common, Chain, Hardfork } from '@ethereumjs/common';
import { FeeMarketEIP1559Transaction, LegacyTransaction } from '@ethereumjs/tx';
import {
  bytesToHex,
  hashPersonalMessage,
  hexToBytes,
  privateToAddress,
  toChecksumAddress,
} from '@ethereumjs/util';
import {
  personalSign,
  signTypedData,
  SignTypedDataVersion,
} from '@metamask/eth-sig-util';
import { secp256k1 } from '@noble/curves/secp256k1';
import {
  BurnerCardError,
  BurnerCommand,
  BurnerPinGuard,
  BurnerTransport,
  buildOwnershipMessage,
  parseCardInfo,
  publicKeyToAddress,
  readCard,
  signWithPin,
} from '@/utils/burner/burnerCard';
import BurnerKeyring from '@/background/service/keyring/eth-burner-keyring/eth-burner-keyring';
import { blockCommandResend } from '@/ui/utils/burner/blockCommandResend';

jest.mock('@/eventBus', () => ({ emit: jest.fn() }));
// the real module pulls in extension APIs that the node environment lacks
jest.mock('@/background/utils', () => ({
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));

const PIN = '123456';
const KEY_A = hexToBytes(`0x${'11'.repeat(32)}`);
const KEY_B = hexToBytes(`0x${'22'.repeat(32)}`);
const addressOf = (key: Uint8Array) =>
  toChecksumAddress(bytesToHex(privateToAddress(key)));

/**
 * A card made of a software key behind the same transport interface the
 * gateway implements. It answers like libhalo: the data-struct shape seen on
 * a real card, `signature.raw` with v = 27/28, ERROR_CODE_WRONG_PWD on a wrong
 * PIN, and it counts every command it receives.
 */
class SoftwareCard implements BurnerTransport {
  commands: BurnerCommand[] = [];
  failed = 0;

  constructor(private key: Uint8Array, private slot = 9, private pin = PIN) {}

  get publicKey() {
    return bytesToHex(secp256k1.getPublicKey(this.key, true)).slice(2);
  }

  async exec(command: BurnerCommand) {
    this.commands.push(command);
    if (command.name === 'get_data_struct_v2') {
      const out: any = {
        compressedPublicKey: {},
        keySlotFailedAuthCtr: {},
        publicKey: {},
      };
      for (const { type, index } of command.spec) {
        if (index !== this.slot) {
          out[type][index] = { error: 'keySlotNotGenerated' };
        } else if (type === 'compressedPublicKey') {
          out[type][index] = { value: this.publicKey };
        } else if (type === 'keySlotFailedAuthCtr') {
          out[type][index] = { value: this.failed };
        }
      }
      return out;
    }
    if (command.keyNo !== this.slot) {
      throw Object.assign(new Error('Key slot not generated'), {
        name: 'ERROR_CODE_INVALID_KEY_NO',
        errorName: 'HaloTagError',
      });
    }
    if (command.password !== this.pin) {
      this.failed++;
      throw Object.assign(
        new Error(
          'The NFC tag encountered an error when executing command: Wrong password provided.'
        ),
        { name: 'ERROR_CODE_WRONG_PWD', errorName: 'HaloTagError' }
      );
    }
    this.failed = 0;
    const digest =
      command.digest ??
      bytesToHex(
        hashPersonalMessage(new TextEncoder().encode(command.message!))
      ).slice(2);
    const sig = secp256k1.sign(digest, this.key);
    return {
      signature: {
        raw: {
          r: sig.r.toString(16).padStart(64, '0'),
          s: sig.s.toString(16).padStart(64, '0'),
          v: 27 + sig.recovery,
        },
      },
      publicKey: this.publicKey,
    };
  }

  signCommands() {
    return this.commands.filter(
      (c): c is Extract<BurnerCommand, { name: 'sign' }> => c.name === 'sign'
    );
  }
}

const accountFor = (key: Uint8Array, keyNo = 9) => ({
  address: addressOf(key),
  keyNo,
  publicKey: bytesToHex(secp256k1.getPublicKey(key, true)).slice(2),
});

/** Plays the approval page: waits for the keyring's request, answers it with the card. */
const answerWith = async (
  keyring: BurnerKeyring,
  card: BurnerTransport,
  guard = new BurnerPinGuard(),
  pin = PIN
) => {
  await Promise.resolve();
  const request = keyring.getSignRequest()!;
  expect(JSON.stringify(request)).not.toContain(pin);
  const sig = await signWithPin({
    guard,
    transport: card,
    requestId: request.id,
    keyNo: request.keyNo,
    digest: request.digest,
    pin,
    expectedAddress: request.address,
  });
  keyring.submitSignature(request.id, sig);
};

describe('Burner card data', () => {
  // the public keys of private keys 1 and 2, in the shape get_data_struct_v2 returns
  const REAL = {
    8: {
      key: '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
      address: '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf',
    },
    9: {
      key: '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
      address: '0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF',
    },
  };

  it('derives the address of a slot key', () => {
    expect(publicKeyToAddress(REAL[8].key)).toBe(REAL[8].address);
    expect(publicKeyToAddress(REAL[9].key)).toBe(REAL[9].address);
  });

  it('picks slot 9 when it has a key', () => {
    const card = parseCardInfo({
      compressedPublicKey: {
        8: { value: REAL[8].key },
        9: { value: REAL[9].key },
      },
      keySlotFailedAuthCtr: { 8: { value: 0 }, 9: { value: 0 } },
      publicKey: {},
    });
    expect(card).toMatchObject({
      keyNo: 9,
      address: REAL[9].address,
      failedAttempts: 0,
    });
  });

  it('falls back to slot 8 and rejects a card with neither', () => {
    expect(
      parseCardInfo({
        compressedPublicKey: {
          8: { value: REAL[8].key },
          9: { error: 'keySlotNotGenerated' },
        },
      })
    ).toMatchObject({ keyNo: 8, address: REAL[8].address });
    expect(() => parseCardInfo({ compressedPublicKey: {} })).toThrow(
      /slot 9 or 8/
    );
  });

  it('never asks for keySlotAuthFailState, which breaks reading some cards', async () => {
    const card = new SoftwareCard(KEY_A);
    await readCard(card);
    expect(JSON.stringify(card.commands)).not.toContain('AuthFailState');
  });
});

describe('adding a Burner card', () => {
  const add = async (card: SoftwareCard, signer = card) => {
    const info = await readCard(card);
    const message = buildOwnershipMessage({
      address: info.address,
      keyNo: info.keyNo,
      nonce: 'n',
      issuedAt: '2026-12-07T00:00:00.000Z',
    });
    const signature = await signWithPin({
      guard: new BurnerPinGuard(),
      transport: signer,
      requestId: 'add',
      keyNo: info.keyNo,
      text: message,
      pin: PIN,
      expectedAddress: addressOf(KEY_A),
    }).catch((e) => e);
    return { info, message, signature };
  };

  it('reads without PIN, signs the message once and adds the account', async () => {
    const card = new SoftwareCard(KEY_A);
    const { info, message, signature } = await add(card);
    expect(card.commands[0].name).toBe('get_data_struct_v2');
    expect(card.signCommands()).toHaveLength(1);
    expect(card.signCommands()[0]).toMatchObject({ format: 'text', message });

    const keyring = new BurnerKeyring();
    keyring.setCardToAdd({
      publicKey: info.publicKey,
      keyNo: info.keyNo,
      message,
      signature,
    });
    expect(await keyring.addAccounts()).toEqual([addressOf(KEY_A)]);
    expect(await keyring.getAccounts()).toEqual([addressOf(KEY_A)]);
    const serialized = JSON.stringify(await keyring.serialize());
    expect(serialized).not.toContain(PIN);

    const restored = new BurnerKeyring(await keyring.serialize());
    expect(await restored.getAccounts()).toEqual([addressOf(KEY_A)]);
  });

  it('rejects a signature from another key or another message', async () => {
    const { info, message, signature } = await add(new SoftwareCard(KEY_A));
    const keyring = new BurnerKeyring();
    const other = accountFor(KEY_B);
    expect(() =>
      keyring.setCardToAdd({
        publicKey: other.publicKey,
        keyNo: 9,
        message,
        signature,
      })
    ).toThrow();
    expect(() =>
      keyring.setCardToAdd({
        publicKey: info.publicKey,
        keyNo: 9,
        message: `${message}x`,
        signature,
      })
    ).toThrow();
    await expect(keyring.addAccounts()).rejects.toThrow();
  });
});

describe('signing with a Burner card', () => {
  const common = new Common({
    chain: Chain.Mainnet,
    hardfork: Hardfork.London,
  });
  const setup = () => {
    const keyring = new BurnerKeyring({ accounts: [accountFor(KEY_A)] });
    return {
      keyring,
      card: new SoftwareCard(KEY_A),
      address: addressOf(KEY_A),
    };
  };

  it('signs a legacy EIP-155 transaction exactly like a software key', async () => {
    const { keyring, card, address } = setup();
    const tx = LegacyTransaction.fromTxData(
      {
        nonce: 1,
        gasPrice: 1e9,
        gasLimit: 21000,
        to: addressOf(KEY_B),
        value: 1,
      },
      { common }
    );
    const [signed] = await Promise.all([
      keyring.signTransaction(address, tx),
      answerWith(keyring, card),
    ]);
    expect(bytesToHex(signed.serialize())).toBe(
      bytesToHex(tx.sign(KEY_A).serialize())
    );
    expect(signed.v).toBeGreaterThanOrEqual(BigInt(37));
    expect(card.signCommands()).toHaveLength(1);
    expect(card.signCommands()[0].digest).toBe(
      bytesToHex(tx.getHashedMessageToSign()).slice(2)
    );
  });

  it('signs an EIP-1559 transaction exactly like a software key', async () => {
    const { keyring, card, address } = setup();
    const tx = FeeMarketEIP1559Transaction.fromTxData(
      {
        chainId: 8453,
        nonce: 3,
        maxFeePerGas: 2e9,
        maxPriorityFeePerGas: 1e9,
        gasLimit: 50000,
        to: addressOf(KEY_B),
        value: 5,
        data: '0x1234',
      },
      {
        common: Common.custom({ chainId: 8453 }, { hardfork: Hardfork.London }),
      }
    );
    const [signed] = await Promise.all([
      keyring.signTransaction(address, tx),
      answerWith(keyring, card),
    ]);
    expect(bytesToHex(signed.serialize())).toBe(
      bytesToHex(tx.sign(KEY_A).serialize())
    );
  });

  it('signs personal_sign like a software key', async () => {
    const { keyring, card, address } = setup();
    const data = bytesToHex(new TextEncoder().encode('hello burner'));
    const [sig] = await Promise.all([
      keyring.signPersonalMessage(address, data),
      answerWith(keyring, card),
    ]);
    expect(sig).toBe(personalSign({ privateKey: KEY_A as any, data }));
  });

  const typedData = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'chainId', type: 'uint256' },
      ],
      Mail: [
        { name: 'to', type: 'address' },
        { name: 'contents', type: 'string' },
        { name: 'tags', type: 'string[]' },
      ],
    },
    primaryType: 'Mail',
    domain: { name: 'Burner', chainId: 1 },
    message: {
      to: '0x0000000000000000000000000000000000000001',
      contents: 'hi',
      tags: ['a', 'b'],
    },
  };

  it.each(['V3', 'V4'] as const)(
    'signs typed data %s like a software key',
    async (version) => {
      const { keyring, card, address } = setup();
      const data =
        version === 'V3'
          ? {
              ...typedData,
              types: {
                ...typedData.types,
                Mail: typedData.types.Mail.slice(0, 2),
              },
            }
          : typedData;
      const [sig] = await Promise.all([
        keyring.signTypedData(address, data, { version }),
        answerWith(keyring, card),
      ]);
      expect(sig).toBe(
        signTypedData({
          privateKey: KEY_A as any,
          data: data as any,
          version: SignTypedDataVersion[version],
        })
      );
    }
  );

  it('refuses typed data V1', async () => {
    const { keyring, address } = setup();
    await expect(
      keyring.signTypedData(address, [], { version: 'V1' })
    ).rejects.toThrow(/V3 and V4/);
    expect(keyring.getSignRequest()).toBeUndefined();
  });

  it('stops a wrong card before it signs, and the keyring refuses its signature', async () => {
    const { keyring, address } = setup();
    const wrongCard = new SoftwareCard(KEY_B);
    const pending = keyring.signPersonalMessage(address, '0x01');
    const request = keyring.getSignRequest()!;

    const info = await readCard(wrongCard);
    expect(info.address).not.toBe(address);

    await expect(
      signWithPin({
        guard: new BurnerPinGuard(),
        transport: wrongCard,
        requestId: request.id,
        keyNo: request.keyNo,
        digest: request.digest,
        pin: PIN,
        expectedAddress: address,
      })
    ).rejects.toMatchObject({ kind: 'wrong-card' });

    // a page that skipped the check still cannot get the signature accepted
    const raw = await wrongCard.exec({
      name: 'sign',
      keyNo: 9,
      digest: request.digest.slice(2),
      password: PIN,
    });
    expect(() =>
      keyring.submitSignature(request.id, {
        r: `0x${raw.signature.raw.r}`,
        s: `0x${raw.signature.raw.s}`,
        v: raw.signature.raw.v,
      })
    ).toThrow(/not as/);
    await expect(pending).rejects.toMatchObject({ kind: 'wrong-card' });
  });

  it('stops on a wrong PIN: one command, a clear error, no second try', async () => {
    const { keyring, card, address } = setup();
    const guard = new BurnerPinGuard();
    const pending = keyring.signPersonalMessage(address, '0x01');
    const request = keyring.getSignRequest()!;
    const send = () =>
      signWithPin({
        guard,
        transport: card,
        requestId: request.id,
        keyNo: request.keyNo,
        digest: request.digest,
        pin: '000000',
        expectedAddress: address,
      });

    const error = await send().catch((e) => e);
    expect(error).toMatchObject({ kind: 'wrong-pin' });
    expect(error.message).toMatch(
      /Wrong PIN.*20 wrong PINs.*Nothing was retried/
    );
    expect(error.message).not.toContain('000000');
    await expect(send()).rejects.toMatchObject({ kind: 'busy' });
    expect(card.signCommands()).toHaveLength(1);
    expect((await readCard(card)).failedAttempts).toBe(1);

    keyring.rejectSignRequest(request.id, error.message);
    await expect(pending).rejects.toThrow(/Wrong PIN/);
    expect(keyring.getSignRequest()).toBeUndefined();
  });

  it('lets a double click send only one PIN command', async () => {
    const { card } = setup();
    const guard = new BurnerPinGuard();
    const digest = `0x${'ab'.repeat(32)}`;
    const send = (requestId: string) =>
      signWithPin({
        guard,
        transport: card,
        requestId,
        keyNo: 9,
        digest,
        pin: PIN,
        expectedAddress: addressOf(KEY_A),
      });
    const results = await Promise.allSettled([
      send('r1'),
      send('r1'),
      send('r2'),
    ]);
    expect(results.map((r) => r.status)).toEqual([
      'fulfilled',
      'rejected',
      'rejected',
    ]);
    expect(card.signCommands()).toHaveLength(1);
  });

  it('reports a dropped connection as an unknown outcome, without retrying', async () => {
    const flaky: BurnerTransport = {
      exec: jest.fn().mockRejectedValue(
        Object.assign(new Error('Failed to send request: closed'), {
          name: 'NFCBadTransportError',
        })
      ),
    };
    await expect(
      signWithPin({
        guard: new BurnerPinGuard(),
        transport: flaky,
        requestId: 'r',
        keyNo: 9,
        digest: `0x${'ab'.repeat(32)}`,
        pin: PIN,
        expectedAddress: addressOf(KEY_A),
      })
    ).rejects.toMatchObject({ kind: 'unknown-outcome' });
    expect(flaky.exec).toHaveBeenCalledTimes(1);
  });

  it('replaces an older pending request and ignores answers to it', async () => {
    const { keyring, card, address } = setup();
    const first = keyring.signPersonalMessage(address, '0x01');
    const oldId = keyring.getSignRequest()!.id;
    const second = keyring.signPersonalMessage(address, '0x02');
    await expect(first).rejects.toThrow(/Replaced/);
    expect(() =>
      keyring.submitSignature(oldId, { r: '0x00', s: '0x00', v: 27 })
    ).toThrow(/no longer active/);
    await answerWith(keyring, card);
    await expect(second).resolves.toMatch(/^0x[0-9a-f]{130}$/);
  });
});

describe('abandoned requests', () => {
  const withAccount = () =>
    new BurnerKeyring({
      accounts: [{ address: addressOf(KEY_A), keyNo: 9, publicKey: '' }],
    });
  const message = bytesToHex(new TextEncoder().encode('hello'));

  it.each(['cancel', 'cleanUp'] as const)(
    '%s rejects the pending request',
    async (method) => {
      const keyring = withAccount();
      const signing = keyring.signPersonalMessage(addressOf(KEY_A), message);
      keyring[method]();
      await expect(signing).rejects.toThrow('User cancelled');
      expect(keyring.getSignRequest()).toBeUndefined();
    }
  );

  it('does nothing when there is no request', () => {
    expect(() => withAccount().cancel()).not.toThrow();
  });
});

describe('phone errors while the PIN is out', () => {
  const failWith = (errorName: string) =>
    signWithPin({
      guard: new BurnerPinGuard(),
      transport: {
        exec: () => Promise.reject(Object.assign(new Error(), { errorName })),
      },
      requestId: 'id',
      keyNo: 9,
      digest: '11'.repeat(32),
      pin: PIN,
      expectedAddress: addressOf(KEY_A),
    });

  it.each(['NFCAbortedError', 'NFCOperationError'])(
    'tells a failed tap (%s) apart from a lost connection',
    async (errorName) => {
      await expect(failWith(errorName)).rejects.toMatchObject({
        kind: 'tap-failed',
      });
    }
  );
});

describe('gateway resend guard', () => {
  it('lets each command out once and blocks the reconnect resend', () => {
    const sent: any[] = [];
    const socket = { sendPacked: (data: any) => sent.push(data) };
    const onBlocked = jest.fn();
    blockCommandResend(socket, onBlocked);

    const command = { uid: 'u1', type: 'request_cmd', payload: 'jwe' };
    socket.sendPacked(command);
    socket.sendPacked({ type: 'set_theme', uid: 'u0' });
    // libhalo's "repeat last command" sends a parsed copy with the same uid
    socket.sendPacked(JSON.parse(JSON.stringify(command)));
    socket.sendPacked({ type: 'request_cmd', payload: 'no uid' });

    expect(sent).toEqual([command, { type: 'set_theme', uid: 'u0' }]);
    expect(onBlocked).toHaveBeenCalledTimes(2);
  });

  it('fails closed when the gateway client has no socket to guard', () => {
    expect(() => blockCommandResend(undefined, jest.fn())).toThrow();
  });
});
