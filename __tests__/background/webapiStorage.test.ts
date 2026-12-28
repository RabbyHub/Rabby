import storage from '@/background/webapi/storage';

describe('webapi storage.remove', () => {
  it('removes the key from extension storage and from the read cache', async () => {
    const local = (globalThis as any).browser.storage.local;
    await local.set({
      RabbyPoints: { signatures: { '0xabc': '0xsig' } },
      keep: 1,
    });

    // The first read loads every key into the in-memory cache.
    await expect(storage.get('RabbyPoints')).resolves.toEqual({
      signatures: { '0xabc': '0xsig' },
    });

    await storage.remove('RabbyPoints');

    await expect(local.get('RabbyPoints')).resolves.toEqual({});
    await expect(storage.get('RabbyPoints')).resolves.toBeUndefined();
    await expect(storage.get('keep')).resolves.toBe(1);
  });
});

describe('webapi storage first read', () => {
  // A fresh module on a stand-in `storage.local`, so its cache starts empty.
  const loadStorage = (local: Record<string, jest.Mock>) => {
    let fresh: typeof storage | undefined;
    jest.isolateModules(() => {
      jest.doMock('webextension-polyfill', () => ({
        __esModule: true,
        default: { storage: { local } },
      }));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      fresh = require('@/background/webapi/storage').default;
    });
    return fresh!;
  };
  afterEach(() => {
    jest.dontMock('webextension-polyfill');
  });

  it('shares one read of the whole store between concurrent callers', async () => {
    const local = {
      get: jest.fn(async () => ({ chains: [1], preference: { locale: 'en' } })),
      set: jest.fn(async () => undefined),
    };
    const fresh = loadStorage(local);

    await expect(
      Promise.all([
        fresh.get('chains'),
        fresh.get('preference'),
        fresh.get('missing'),
      ])
    ).resolves.toEqual([[1], { locale: 'en' }, undefined]);
    expect(local.get).toHaveBeenCalledTimes(1);
    expect(local.get).toHaveBeenCalledWith(null);

    await fresh.set('chains', [2]);
    await expect(fresh.get('chains')).resolves.toEqual([2]);
    expect(local.get).toHaveBeenCalledTimes(1);
  });

  it('reads again after a failed first read', async () => {
    const local = {
      get: jest
        .fn()
        .mockRejectedValueOnce(new Error('IO error'))
        .mockResolvedValueOnce({ chains: [1] }),
    };
    const fresh = loadStorage(local);

    await expect(fresh.get('chains')).rejects.toThrow('IO error');
    await expect(fresh.get('chains')).resolves.toEqual([1]);
    expect(local.get).toHaveBeenCalledTimes(2);
  });
});
