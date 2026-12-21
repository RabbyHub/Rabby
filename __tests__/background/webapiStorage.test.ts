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
