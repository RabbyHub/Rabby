import { CHAINS_ENUM } from '@/types/chain';
import {
  findChain,
  getChainList,
  updateChainStore,
  varyAndSortChainItems,
} from '@/utils/chain';
import { getAllChainIds } from '@/utils/walletconnect';
import type { TestnetChain } from '@/background/service/customTestnet';

const { ETH, BSC, OP, BASE, GNOSIS } = CHAINS_ENUM;

const enums = (list: { enum: string }[]) => list.map((item) => item.enum);
const chainsOf = (...list: string[]) =>
  list.map((chainEnum) => findChain({ enum: chainEnum })!);
const withSeverity = (severities: Record<string, number>) =>
  chainsOf(...Object.keys(severities)).map((item) => ({
    ...item,
    severity: severities[item.enum],
  }));
const balance = (usd_value: number) => ({ usd_value } as any);

describe('varyAndSortChainItems', () => {
  // Names in order: Base, BNB Chain, Ethereum, Gnosis, OP.
  const mainnetList = withSeverity({
    [OP]: 1,
    [GNOSIS]: 0,
    [ETH]: 0,
    [BSC]: 0,
    [BASE]: 1,
  });

  it('orders by severity, then by name', () => {
    const { matteredList, unmatteredList, allSearched } = varyAndSortChainItems(
      {
        mainnetList,
        pinned: [],
        matteredChainBalances: {},
      }
    );

    expect(matteredList).toEqual([]);
    expect(enums(unmatteredList)).toEqual([BSC, ETH, GNOSIS, BASE, OP]);
    expect(enums(allSearched)).toEqual([BSC, ETH, GNOSIS, BASE, OP]);
  });

  it('puts pinned chains first, then the others by balance', () => {
    const { matteredList, unmatteredList } = varyAndSortChainItems({
      mainnetList,
      pinned: [BASE, OP],
      matteredChainBalances: {
        op: balance(1),
        eth: balance(5),
        bsc: balance(9),
      },
    });

    expect(enums(matteredList)).toEqual([OP, BASE, BSC, ETH]);
    expect(enums(unmatteredList)).toEqual([GNOSIS]);
  });

  it('moves chains the caller does not support to the end', () => {
    const { matteredList, unmatteredList } = varyAndSortChainItems({
      mainnetList,
      supportChains: [ETH, GNOSIS],
      pinned: [BASE, ETH],
      matteredChainBalances: {},
    });

    expect(enums(matteredList)).toEqual([ETH, BASE]);
    expect(enums(unmatteredList).slice(0, 1)).toEqual([GNOSIS]);
    expect(enums(unmatteredList).slice(1).sort()).toEqual([BSC, OP]);
  });

  it('searches by name, enum and native token', () => {
    const search = (searchKeyword: string) =>
      enums(
        varyAndSortChainItems({
          mainnetList,
          searchKeyword,
          pinned: [GNOSIS],
          matteredChainBalances: {},
        }).allSearched
      );

    expect(search(' bnb ')).toEqual([BSC]);
    expect(search('gnosis')).toEqual([GNOSIS]);
    expect(search('ETH')).toEqual([ETH, BASE, OP]);
  });
});

describe('chain list order', () => {
  it('stays in server order after a selector sorted the list', () => {
    const before = getChainList('mainnet').map((item) => item.serverId);

    const { unmatteredList } = varyAndSortChainItems({
      pinned: [],
      matteredChainBalances: {},
    });

    expect(unmatteredList.map((item) => item.serverId)).not.toEqual(before);
    expect(getChainList('mainnet').map((item) => item.serverId)).toEqual(
      before
    );
  });
});

describe('getAllChainIds', () => {
  it('includes a chain that was synced after the module loaded', () => {
    const before = getChainList('mainnet');
    updateChainStore({ mainnetList: [...before, { ...before[0], id: 5042 }] });

    expect(getAllChainIds()).toContain(5042);

    updateChainStore({ mainnetList: before });
  });
});

describe('findChain', () => {
  const custom = {
    id: 777_777,
    enum: 'CUSTOM_777777',
    serverId: 'custom_777777',
    name: 'Custom',
    hex: '0xbde31',
    network: '777777',
    isTestnet: true,
  } as TestnetChain;

  afterEach(() => {
    updateChainStore({ testnetList: [] });
  });

  it('finds a chain by any of its ids', () => {
    const eth = getChainList('mainnet').find((item) => item.enum === ETH);

    expect(findChain({ enum: ETH })).toBe(eth);
    expect(findChain({ id: 1 })).toBe(eth);
    expect(findChain({ serverId: 'eth' })).toBe(eth);
    expect(findChain({ hex: '0x1' })).toBe(eth);
    expect(findChain({ networkId: '1' })).toBe(eth);
    expect(findChain({ id: 777_777 })).toBeUndefined();
  });

  it('finds custom networks, and the integrated chain once there is one', () => {
    updateChainStore({ testnetList: [custom] });

    expect(findChain({ enum: 'CUSTOM_777777' })).toBe(custom);
    expect(findChain({ enum: 'CUSTOM_1' })?.enum).toBe(ETH);
    expect(getChainList('testnet')).toEqual([custom]);
    expect(getChainList()).toEqual([...getChainList('mainnet'), custom]);
  });
});
