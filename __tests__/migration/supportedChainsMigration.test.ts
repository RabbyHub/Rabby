import type { SupportedChain } from '@/background/service/openapi';
import bundledChains from '@/constant/default-support-chains.json';
import supportedChainsMigration from '@/migrations/supportedChainsMigration';
import { toMainnetList } from '@/utils/chain';

const { migrator } = supportedChainsMigration;
const bundled = bundledChains as SupportedChain[];
// Its explorer uses /transaction/ where the others use /tx/.
const heco = { ...bundled[0], id: 'heco', community_id: 128 };

describe('supportedChainsMigration', () => {
  it('keeps every chain of the old cache as it was, and the sync time', async () => {
    const cached = toMainnetList([...bundled, heco]);

    const result = await migrator({
      rabbyMainnetChainList: cached,
      supported_chains: { updatedAt: 1 },
    });

    expect(cached).toHaveLength(bundled.length + 1);
    expect(toMainnetList(result!.supported_chains.list)).toEqual(cached);
    expect(result!.supported_chains.updatedAt).toBe(1);
  });

  it('leaves the store alone when nothing was cached', async () => {
    await expect(migrator({})).resolves.toBeUndefined();
    await expect(
      migrator({ rabbyMainnetChainList: [] })
    ).resolves.toBeUndefined();
  });
});
