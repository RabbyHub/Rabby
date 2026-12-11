import { scanExposure } from '@/background/utils/exposure';

const chains = ['eth', 'base', 'op'].map((id) => ({ name: id, serverId: id }));

describe('scanExposure', () => {
  it('finds a transaction on any network', async () => {
    const scan = await scanExposure(chains, async (id) =>
      id === 'op' ? '0x1' : '0x0'
    );
    expect(scan.exposed).toBe(true);
  });

  it.each([
    ['an error', () => Promise.reject(new Error('down'))],
    ['null', async () => null],
    ['an empty hex', async () => '0x'],
    ['a number', async () => 0],
  ])('treats %s as unknown, never zero', async (_, reply) => {
    const scan = await scanExposure(chains, (id) =>
      id === 'base' ? (reply() as Promise<unknown>) : Promise.resolve('0x0')
    );
    expect(scan).toEqual({ exposed: false, checked: 2, failed: ['base'] });
  });

  it('handles a reader that throws immediately', async () => {
    const scan = await scanExposure(chains, () => {
      throw new Error('unknown chain');
    });
    expect(scan.failed).toHaveLength(3);
  });

  it('still reports a hit when other networks fail', async () => {
    const scan = await scanExposure(chains, async (id) => {
      if (id === 'eth') throw new Error('down');
      return id === 'op' ? '0x5' : '0x0';
    });
    expect(scan.exposed).toBe(true);
  });

  it('refuses to report on an empty network list', async () => {
    await expect(scanExposure([], async () => '0x0')).rejects.toThrow();
  });
});
