const mockStored = new Map<string, unknown>();

jest.mock('@/background/webapi', () => ({
  storage: {
    get: jest.fn(async (key: string) => mockStored.get(key)),
    set: jest.fn(async (key: string, value: unknown) => {
      mockStored.set(key, value);
    }),
  },
}));

jest.mock('../../src/migrations/migrations', () => ({
  __esModule: true,
  first: {
    version: 1,
    migrator: jest.fn(async (data: { preference?: object }) => ({
      preference: { ...data.preference, first: true },
    })),
  },
  second: {
    version: 2,
    migrator: jest.fn(async () => ({})),
  },
}));

import { storage } from '@/background/webapi';
import migrateData from '@/migrations';
import * as migrations from '@/migrations/migrations';

const { first, second } = (migrations as unknown) as Record<
  'first' | 'second',
  { migrator: jest.Mock }
>;

beforeEach(() => {
  mockStored.clear();
  mockStored.set('preference', { locale: 'en' });
  mockStored.set('txHistory', { transactions: {} });
  jest.clearAllMocks();
});

describe('migrateData', () => {
  // Used to read and rewrite every store on each service worker start, which
  // delayed the background becoming ready (bootstrap timeout).
  it('reads and writes nothing when the data is up to date', async () => {
    mockStored.set('dataVersion', 2);
    await migrateData();
    expect(storage.get).toHaveBeenCalledTimes(1);
    expect(storage.get).toHaveBeenCalledWith('dataVersion');
    expect(storage.set).not.toHaveBeenCalled();
    expect(first.migrator).not.toHaveBeenCalled();
    expect(second.migrator).not.toHaveBeenCalled();
  });

  it('runs only the newer migrations and records the version', async () => {
    mockStored.set('dataVersion', 1);
    await migrateData();
    expect(first.migrator).not.toHaveBeenCalled();
    expect(second.migrator).toHaveBeenCalledTimes(1);
    expect(mockStored.get('dataVersion')).toBe(2);
    expect(mockStored.get('preference')).toEqual({ locale: 'en' });
  });

  it('runs every migration on data without a version', async () => {
    await migrateData();
    expect(first.migrator).toHaveBeenCalledTimes(1);
    expect(second.migrator).toHaveBeenCalledTimes(1);
    expect(mockStored.get('preference')).toEqual({ locale: 'en', first: true });
    expect(mockStored.get('dataVersion')).toBe(2);
  });

  it('leaves data from a newer Rabby alone', async () => {
    mockStored.set('dataVersion', 3);
    await migrateData();
    expect(storage.set).not.toHaveBeenCalled();
  });
});
