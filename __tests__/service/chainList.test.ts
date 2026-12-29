import type { SupportedChain } from '@/background/service/openapi';
import type { ConnectedSite } from '@/background/service/permission';
import bundledChains from '@/constant/default-support-chains.json';
import supportedChainsMigration from '@/migrations/supportedChainsMigration';
import type { Chain } from '@/types/chain';
import browser from 'webextension-polyfill';
import { resetMockExtensionStorage } from '../setupTests';

const mockHttpGet = jest.fn();
const mockBroadcastEvent = jest.fn();

jest.mock('@/background/utils/http', () => ({
  http: {
    get: (url: string) =>
      url.endsWith('/supported_chains.json')
        ? mockHttpGet(url)
        : Promise.resolve({ data: {} }),
  },
}));
jest.mock('@/background/utils/ipfs', () => ({
  getFormattedIpfsUrl: jest.fn(),
}));
jest.mock('@/background/service', () => ({
  openapiService: {},
  get permissionService() {
    return jest.requireActual('@/background/service/permission').default;
  },
  sessionService: {
    broadcastEvent: (...args: unknown[]) => mockBroadcastEvent(...args),
  },
}));

const bundled = bundledChains as SupportedChain[];
const eth = bundled.find((item) => item.id === 'eth')!;
const bsc = bundled.find((item) => item.id === 'bsc')!;
const arc: SupportedChain = {
  ...eth,
  id: 'arc',
  community_id: 5042,
  name: 'Arc',
  native_token: { ...eth.native_token, id: 'arc', symbol: 'USDC' },
  explorer_host: 'https://arc.etherscan.io',
};
const arcChain = {
  id: 5042,
  enum: 'ARC' as Chain['enum'],
  name: 'Arc',
  serverId: 'arc',
  hex: '0x13b2',
  network: '5042',
  nativeTokenSymbol: 'USDC',
  nativeTokenLogo: eth.native_token.logo,
  nativeTokenDecimals: 18,
  nativeTokenAddress: 'arc',
  needEstimateGas: eth.need_estimate_gas,
  scanLink: 'https://arc.etherscan.io/tx/_s_',
  logo: eth.logo_url,
  whiteLogo: eth.white_logo_url,
  eip: { '1559': true },
  blockInterval: eth.block_interval,
  severity: eth.severity,
};

const connectedSite = (origin: string, chain: string): ConnectedSite => ({
  origin,
  name: origin,
  icon: '',
  chain: chain as ConnectedSite['chain'],
  isSigned: false,
  isTop: false,
  isConnected: true,
});

const seedStorage = (values: Record<string, unknown>) =>
  browser.storage.local.set(values);

const seedSites = (...sites: ConnectedSite[]) =>
  seedStorage({
    permission: { dumpCache: sites.map((v) => ({ k: v.origin, v, e: 0 })) },
  });

const startBackground = async () => {
  jest.resetModules();
  const migrateData = (await import('@/migrations')).default;
  const { restoreChainsThenConnectedSites } = await import(
    '@/background/utils/restoreChains'
  );
  const { syncChainService } = await import('@/background/service/syncChain');
  const permissionService = (await import('@/background/service/permission'))
    .default;
  const chain = await import('@/utils/chain');

  await migrateData();
  await restoreChainsThenConnectedSites();

  return { ...chain, permissionService, syncChainService };
};

const respondWith = (list: unknown) =>
  mockHttpGet.mockResolvedValue({ data: list });

describe('mainnet chain list', () => {
  beforeEach(async () => {
    resetMockExtensionStorage();
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await seedStorage({
      dataVersion: supportedChainsMigration.version - 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('starts with the bundled list', async () => {
    const { getChainList } = await startBackground();

    expect(getChainList('mainnet').map((item) => item.serverId)).toEqual(
      bundled.filter((item) => !item.is_disabled).map((item) => item.id)
    );
  });

  it('shows the enabled chains of the server, in server order', async () => {
    const background = await startBackground();
    respondWith([eth, arc, { ...bsc, is_disabled: true }]);

    await background.syncChainService.syncMainnetChainList();

    expect(
      background.getChainList('mainnet').map((item) => item.serverId)
    ).toEqual(['eth', 'arc']);
    expect(background.findChain({ serverId: 'arc' })).toEqual(arcChain);
    expect(background.findChain({ enum: 'BSC' })).toBeUndefined();
  });

  it('keeps the synced list and its dapps after a restart', async () => {
    const first = await startBackground();
    respondWith([eth, arc]);
    await first.syncChainService.syncMainnetChainList();
    first.permissionService.setSite(connectedSite('https://a.com', 'ARC'));

    const second = await startBackground();

    expect(second.findChain({ enum: 'ARC' })).toEqual(arcChain);
    expect(
      second.permissionService.getConnectedSite('https://a.com')
    ).toMatchObject({ chain: 'ARC', isConnected: true });
  });

  it('keeps the list and its dapps cached by 0.94.22 and earlier', async () => {
    await seedStorage({
      rabbyMainnetChainList: [arcChain],
      supported_chains: { updatedAt: Date.now() },
    });
    await seedSites(connectedSite('https://a.com', 'ARC'));

    const background = await startBackground();

    expect(background.getChainList('mainnet')).toEqual([arcChain]);
    expect(
      background.permissionService.getConnectedSite('https://a.com')
    ).toMatchObject({ chain: 'ARC', isConnected: true });
  });

  it('disconnects and notifies only the dapps on a removed chain', async () => {
    await seedSites(
      connectedSite('https://bsc.com', 'BSC'),
      connectedSite('https://eth.com', 'ETH'),
      { ...connectedSite('https://left.com', 'BSC'), isConnected: false }
    );
    const { permissionService, syncChainService } = await startBackground();
    respondWith([eth]);

    await syncChainService.syncMainnetChainList();

    expect(permissionService.hasPermission('https://bsc.com')).toBe(false);
    expect(permissionService.hasPermission('https://eth.com')).toBe(true);
    expect(mockBroadcastEvent.mock.calls).toEqual([
      ['accountsChanged', [], 'https://bsc.com', true],
      [
        'chainChanged',
        { chain: '0x1', networkVersion: '1' },
        'https://bsc.com',
        true,
      ],
    ]);
  });

  it.each([
    ['has no Ethereum', () => respondWith([bsc])],
    [
      'has Ethereum disabled',
      () => respondWith([bsc, { ...eth, is_disabled: true }]),
    ],
    [
      'has a broken chain without an id',
      () => respondWith([eth, { ...bsc, id: undefined }]),
    ],
    ['is not a list', () => respondWith({ error: 'maintenance' })],
    ['fails', () => mockHttpGet.mockRejectedValue(new Error('offline'))],
  ])('changes nothing when the response %s', async (_, respond) => {
    await seedSites(connectedSite('https://bsc.com', 'BSC'));
    const background = await startBackground();
    const before = background.getChainList('mainnet');
    respond();

    await background.syncChainService.syncMainnetChainList();

    expect(background.getChainList('mainnet')).toEqual(before);
    expect(background.permissionService.hasPermission('https://bsc.com')).toBe(
      true
    );
    expect(mockBroadcastEvent).not.toHaveBeenCalled();
    await background.syncChainService.syncMainnetChainList();
    expect(mockHttpGet).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good version of a chain the server sends broken', async () => {
    await seedSites(connectedSite('https://a.com', 'ARC'));
    await seedStorage({ supported_chains: { list: [eth, arc], updatedAt: 0 } });
    const background = await startBackground();
    const brokenArc = { ...arc, name: 'Arc 2', community_id: null };
    const brokenNew = { ...arc, id: 'new', native_token: null };
    respondWith([eth, brokenArc, bsc, brokenNew]);

    await background.syncChainService.syncMainnetChainList();

    expect(
      background.getChainList('mainnet').map((item) => item.serverId)
    ).toEqual(['eth', 'arc', 'bsc']);
    expect(background.findChain({ serverId: 'arc' })).toEqual(arcChain);
    expect(background.permissionService.hasPermission('https://a.com')).toBe(
      true
    );
  });

  it('removes a chain the server disables, even if its entry is broken', async () => {
    await seedSites(connectedSite('https://a.com', 'ARC'));
    await seedStorage({ supported_chains: { list: [eth, arc], updatedAt: 0 } });
    const background = await startBackground();
    respondWith([eth, { ...arc, is_disabled: true, native_token: null }]);

    await background.syncChainService.syncMainnetChainList();

    expect(
      background.getChainList('mainnet').map((item) => item.serverId)
    ).toEqual(['eth']);
    expect(background.permissionService.hasPermission('https://a.com')).toBe(
      false
    );
  });

  it('keeps the bundled version when the first sync has a broken chain', async () => {
    const background = await startBackground();
    const before = background.findChain({ enum: 'BSC' });
    respondWith([eth, { ...bsc, explorer_host: undefined }]);

    await background.syncChainService.syncMainnetChainList();

    expect(background.getChainList('mainnet')).toHaveLength(2);
    expect(background.findChain({ enum: 'BSC' })).toEqual(before);
  });

  it('accepts a chain whose optional fields are missing or broken', async () => {
    const background = await startBackground();
    const { need_estimate_gas, ...rest } = arc;
    respondWith([eth, { ...rest, white_logo_url: null }]);

    await background.syncChainService.syncMainnetChainList();

    expect(background.findChain({ serverId: 'arc' })).toEqual({
      ...arcChain,
      needEstimateGas: undefined,
      whiteLogo: undefined,
    });
  });

  it('asks the server at most every 55 minutes, unless forced', async () => {
    const start = new Date('2026-12-28T00:00:00Z').getTime();
    const at = (minutes: number) =>
      jest.setSystemTime(start + minutes * 60_000);
    jest.useFakeTimers('modern');
    at(0);
    const { syncChainService } = await startBackground();
    respondWith([eth]);

    await syncChainService.syncMainnetChainList();
    at(54);
    await syncChainService.syncMainnetChainList();
    expect(mockHttpGet).toHaveBeenCalledTimes(1);

    await syncChainService.syncMainnetChainList({ force: true });
    expect(mockHttpGet).toHaveBeenCalledTimes(2);

    at(54 + 56);
    await syncChainService.syncMainnetChainList();
    expect(mockHttpGet).toHaveBeenCalledTimes(3);
  });

  it('shares one request between syncs that overlap', async () => {
    const { findChain, syncChainService } = await startBackground();
    respondWith([eth, arc]);

    await Promise.all([
      syncChainService.syncMainnetChainList(),
      syncChainService.syncMainnetChainList({ force: true }),
    ]);

    expect(mockHttpGet).toHaveBeenCalledTimes(1);
    expect(findChain({ serverId: 'arc' })).toEqual(arcChain);
  });

  it('gives up on a request that never answers', async () => {
    const { findChain, syncChainService } = await startBackground();
    jest.useFakeTimers('modern');
    mockHttpGet.mockReturnValueOnce(new Promise(() => undefined));
    const stuck = syncChainService.syncMainnetChainList();
    jest.advanceTimersByTime(60_000);
    await stuck;
    respondWith([eth, arc]);

    await syncChainService.syncMainnetChainList();

    expect(findChain({ serverId: 'arc' })).toEqual(arcChain);
  });
});
