jest.mock(
  '@ledgerhq/device-management-kit',
  () => ({
    DeviceStatus: {
      CONNECTED: 'CONNECTED',
      LOCKED: 'LOCKED',
      BUSY: 'BUSY',
      NOT_CONNECTED: 'NOT CONNECTED',
    },
    DeviceSessionStateType: {
      Connected: 0,
      ReadyWithoutSecureChannel: 1,
      ReadyWithSecureChannel: 2,
    },
    DeviceActionStatus: {
      Pending: 'pending',
      Completed: 'completed',
      Error: 'error',
      Stopped: 'stopped',
    },
    UserInteractionRequired: {
      UnlockDevice: 'unlock-device',
    },
    DeviceManagementKitBuilder: jest.fn().mockImplementation(() => ({
      addTransport: jest.fn().mockReturnThis(),
      build: jest.fn(() => ({})),
    })),
    CloseAppCommand: jest.fn(),
    GetAppAndVersionCommand: jest.fn(),
    OpenAppDeviceAction: jest.fn(),
    isSuccessCommandResult: jest.fn(),
  }),
  { virtual: true }
);

jest.mock(
  '@ledgerhq/device-transport-kit-web-hid',
  () => ({
    webHidIdentifier: 'webhid',
    webHidTransportFactory: jest.fn(),
  }),
  { virtual: true }
);

jest.mock('webextension-polyfill', () => ({
  runtime: {
    id: 'test-extension',
    onMessage: { addListener: jest.fn() },
  },
}));

jest.mock(
  '@ledgerhq/context-module',
  () => ({
    ClearSignContextType: { ERROR: 'error' },
    ContextModuleChainID: { Ethereum: 'ethereum' },
    ContextModuleBuilder: jest.fn(),
  }),
  { virtual: true }
);

jest.mock(
  '@ledgerhq/device-signer-kit-ethereum',
  () => ({
    SignerEthBuilder: jest.fn(),
  }),
  { virtual: true }
);

jest.mock('@/background/service/preference', () => ({
  __esModule: true,
  default: {
    getIsLedgerClearSigningEnabled: () => false,
  },
}));

jest.mock('@/utils/transaction', () => ({
  is1559Tx: jest.fn(),
}));

jest.mock('@/background/utils', () => ({
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));

jest.mock('@/utils/env', () => ({
  isManifestV3: true,
}));

import { toChecksumAddress } from '@ethereumjs/util';
import LedgerBridgeKeyring from 'background/service/keyring/eth-ledger-keyring';

const LEDGER_LIVE_BASE = "m/44'/60'/0'/0/0";
const BIP44_BASE = "m/44'/60'/0'/0";
const BIP44_SECOND_PATH = "m/44'/60'/0'/0/1";
const BIP44_THIRD_PATH = "m/44'/60'/0'/0/2";
const BIP44_FOURTH_PATH = "m/44'/60'/0'/0/3";
const BIP44_FIFTH_PATH = "m/44'/60'/0'/0/4";
const LEDGER_LIVE_SECOND_PATH = "m/44'/60'/1'/0/0";

const ADDRESS_BY_PATH: Record<string, string> = {
  [BIP44_BASE]: '0x0000000000000000000000000000000000000001',
  [LEDGER_LIVE_BASE]: '0x1111111111111111111111111111111111111111',
  [BIP44_SECOND_PATH]: '0x2222222222222222222222222222222222222222',
  [BIP44_THIRD_PATH]: '0x3333333333333333333333333333333333333333',
  [BIP44_FOURTH_PATH]: '0x5555555555555555555555555555555555555555',
  [BIP44_FIFTH_PATH]: '0x6666666666666666666666666666666666666666',
  [LEDGER_LIVE_SECOND_PATH]: '0x4444444444444444444444444444444444444444',
};

const flushTasks = () => new Promise((resolve) => setTimeout(resolve, 0));

const toFullPath = (path: string) =>
  path.startsWith('m/') ? path : `m/${path}`;

type DeviceAddress = { address: string; publicKey: string };

const deferred = () => {
  let resolve!: (value: DeviceAddress) => void;
  const promise = new Promise<DeviceAddress>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const deviceAddress = (path: string): DeviceAddress => ({
  address: ADDRESS_BY_PATH[toFullPath(path)],
  publicKey: `pk:${toFullPath(path)}`,
});

// Answers every derivation at once, except paths held back to model a slow
// device round trip that is still in flight.
const mockDevice = (
  keyring: LedgerBridgeKeyring,
  held: Record<string, ReturnType<typeof deferred>> = {}
) =>
  jest
    .spyOn(keyring as any, 'getLedgerAddress')
    .mockImplementation(async (path) => {
      const pending = held[toFullPath(String(path))];
      return pending ? pending.promise : deviceAddress(String(path));
    });

const bip44SecondDetail = {
  hdPath: BIP44_SECOND_PATH,
  hdPathType: 'BIP44',
  hdPathBasePublicKey: `pk:${BIP44_BASE}`,
};

describe('LedgerBridgeKeyring.unlock concurrency', () => {
  it('signs with an account while the import page derives another path', async () => {
    const signingAddress = ADDRESS_BY_PATH[BIP44_SECOND_PATH];
    const keyring = new LedgerBridgeKeyring({
      hdPath: LEDGER_LIVE_BASE,
      accounts: [signingAddress],
      accountDetails: {
        [toChecksumAddress(signingAddress)]: bip44SecondDetail,
      },
    });
    const importPageDerivation = deferred();
    mockDevice(keyring, { [LEDGER_LIVE_SECOND_PATH]: importPageDerivation });

    const listing = keyring.unlock(LEDGER_LIVE_SECOND_PATH);
    const signing = keyring.unlockAccountByAddress(signingAddress);
    importPageDerivation.resolve(deviceAddress(LEDGER_LIVE_SECOND_PATH));

    await expect(signing).resolves.toBe(BIP44_SECOND_PATH);
    await expect(listing).resolves.toBe(
      ADDRESS_BY_PATH[LEDGER_LIVE_SECOND_PATH]
    );
  });

  it('shares one device round trip between calls for the same path', async () => {
    const keyring = new LedgerBridgeKeyring({ hdPath: BIP44_BASE });
    const held = deferred();
    const getLedgerAddress = mockDevice(keyring, {
      [BIP44_SECOND_PATH]: held,
    });

    const first = keyring.unlock(BIP44_SECOND_PATH);
    const second = keyring.unlock(BIP44_SECOND_PATH);
    held.resolve(deviceAddress(BIP44_SECOND_PATH));

    await expect(first).resolves.toBe(ADDRESS_BY_PATH[BIP44_SECOND_PATH]);
    await expect(second).resolves.toBe(ADDRESS_BY_PATH[BIP44_SECOND_PATH]);
    expect(getLedgerAddress).toHaveBeenCalledTimes(1);
  });

  it('does not hand a connect-only result to a call that needs an address', async () => {
    const keyring = new LedgerBridgeKeyring({ hdPath: LEDGER_LIVE_BASE });
    const connecting = deferred();
    mockDevice(keyring, { [LEDGER_LIVE_BASE]: connecting });

    // Not unlocked yet, so this derives the base path and resolves to that
    // address; once unlocked it would resolve to 'already unlocked' instead.
    const connect = keyring.unlock();
    const derive = keyring.unlock(BIP44_SECOND_PATH);
    connecting.resolve(deviceAddress(LEDGER_LIVE_BASE));

    await expect(derive).resolves.toBe(ADDRESS_BY_PATH[BIP44_SECOND_PATH]);
    await connect;
  });

  it('stores the path it derived when adding an account during a listing', async () => {
    const keyring = new LedgerBridgeKeyring({ hdPath: BIP44_BASE });
    const fourth = deferred();
    const fifth = deferred();
    mockDevice(keyring, {
      [BIP44_FOURTH_PATH]: fourth,
      [BIP44_FIFTH_PATH]: fifth,
    });

    const listing = keyring.getAddresses(3, 5);
    await flushTasks();
    keyring.setAccountToUnlock(2);
    const adding = keyring.addAccounts(1);
    fourth.resolve(deviceAddress(BIP44_FOURTH_PATH));
    await flushTasks();
    fifth.resolve(deviceAddress(BIP44_FIFTH_PATH));
    const [listed] = await Promise.all([listing, adding]);

    const addedAddress = ADDRESS_BY_PATH[BIP44_THIRD_PATH];
    expect(keyring.accountDetails).toEqual({
      [toChecksumAddress(addedAddress)]: expect.objectContaining({
        hdPath: BIP44_THIRD_PATH,
      }),
    });
    expect(await keyring.getAccounts()).toEqual([addedAddress]);
    expect(listed.map((account) => account.address)).toEqual([
      ADDRESS_BY_PATH[BIP44_FOURTH_PATH],
      ADDRESS_BY_PATH[BIP44_FIFTH_PATH],
    ]);
  });
});
