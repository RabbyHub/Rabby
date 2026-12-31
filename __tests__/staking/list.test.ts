/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { useAccountStore } from '@/ui/state/account';

import { USER, env, wallet } from './harness/env';
import {
  click,
  clickSheetButton,
  loadPages,
  mountPage,
  settle,
  setupPageTest,
  textOf,
  typeInto,
  waitFor,
} from './harness/render';

jest.mock('react-i18next', () =>
  require('./harness/env').mockModules.i18next()
);
jest.mock('@/i18n', () => require('./harness/env').mockModules.rabbyI18n());
jest.mock('@/ui/wallet', () => require('./harness/env').mockModules.wallet());
jest.mock('@/ui/hooks/useSigner', () =>
  require('./harness/env').mockModules.signer()
);
jest.mock('react-virtuoso', () =>
  require('./harness/env').mockModules.virtuoso()
);

const { List } = loadPages();

const HOLDING = 'page.staking.holding';
const BASE_PARAMS = {
  user_addr: USER,
  start: 0,
  limit: 50,
  order_by: 'tvl',
  order: 'desc',
};

const listRequests = () =>
  wallet.openapi.getStakingPoolList.mock.calls.map(([params]: any[]) => params);
const lastListRequest = () => listRequests()[listRequests().length - 1];

/** Pool cards, in DOM order. Every card shows a TVL figure. */
const cards = () =>
  Array.from(document.body.querySelectorAll('button')).filter(
    (button) =>
      !button.closest('[role="dialog"]') &&
      textOf(button).includes('page.staking.metrics.tvl')
  );

const showsProtocol = (card: Element, name: string) =>
  textOf(card).includes(name) || !!card.querySelector(`img[alt="${name}"]`);

const query = (history: { location: { search: string } }) =>
  Object.fromEntries(new URLSearchParams(history.location.search));

const searchInput = () =>
  document.body.querySelector<HTMLInputElement>(
    'input[placeholder="page.staking.searchToken"]'
  )!;

const pageButton = (text: string) =>
  Array.from(document.body.querySelectorAll('button')).find(
    (button) => !button.closest('[role="dialog"]') && textOf(button) === text
  );

const openList = async (url = '/staking') => {
  const page = mountPage(List, url);
  await waitFor(() => cards().length > 0, { what: 'pool cards' });
  await settle(100);
  return page;
};

describe('Staking list page', () => {
  setupPageTest();

  test('renders pool cards in API order with name, TVL, APR, protocol and holding ribbon', async () => {
    const pools = env.poolList.pools as any[];
    pools[1].is_holding = true;
    pools[5].is_holding = true;

    const { history } = await openList();

    expect(listRequests()).toEqual([BASE_PARAMS]);
    expect(wallet.openapi.getStakingFilterList).toHaveBeenCalledWith({
      user_addr: USER,
    });

    const rendered = cards();
    expect(rendered).toHaveLength(pools.length);
    rendered.forEach((card, index) => {
      const pool = pools[index];
      expect(
        textOf(card).startsWith(
          `${pool.display_name || pool.name}page.staking.metrics.`
        )
      ).toBe(true);
      expect(showsProtocol(card, pool.protocol.name)).toBe(true);
      expect(textOf(card).includes(HOLDING)).toBe(index === 1 || index === 5);
    });

    // sUSDS: Sky savings vault.
    expect(textOf(rendered[0])).toContain('$3.10B page.staking.metrics.tvl');
    expect(textOf(rendered[0])).toContain('3.80% APY');
    // spUSDT: Spark savings vault.
    expect(textOf(rendered[1])).toContain('$610.32M page.staking.metrics.tvl');
    expect(textOf(rendered[1])).toContain('4.26% APY');
    // Uniswap V3 USDC-WETH 0.3%.
    expect(textOf(rendered[5])).toContain('page.staking.metrics.v30.3%');
    expect(textOf(rendered[5])).toContain('$65.15M page.staking.metrics.tvl');
    expect(textOf(rendered[5])).toContain('75.82% APR');
    // Uniswap V2 USDC-WETH.
    expect(textOf(rendered[18])).toContain('page.staking.metrics.v2');
    expect(textOf(rendered[18])).toContain('$15.39M page.staking.metrics.tvl');
    expect(textOf(rendered[18])).toContain('15.82% APR');

    click(rendered[0]);
    expect(history.location.pathname).toBe('/staking/detail');
    expect(query(history)).toEqual({ pool_id: pools[0].id });
  });

  test('search sends the trimmed query once typing pauses', async () => {
    const { history } = await openList();

    for (const value of ['w', 'we', 'wet', 'weth ']) {
      typeInto(searchInput(), value);
      await settle(100);
    }
    expect(listRequests().filter((params) => params.q)).toEqual([]);

    await settle(300);

    expect(listRequests().filter((params) => params.q)).toEqual([
      { ...BASE_PARAMS, q: 'weth' },
    ]);
    expect(query(history)).toEqual({ q: 'weth' });
    await settle(50);
    expect(cards().length).toBeGreaterThan(0);
    cards().forEach((card) => expect(textOf(card)).toContain('WETH'));
  });

  test('a blank search sends no query', async () => {
    const { history } = await openList();

    typeInto(searchInput(), '   ');
    await settle(400);

    expect(listRequests().every((params) => params.q === undefined)).toBe(true);
    expect(query(history)).toEqual({});
  });

  test('choosing a chain filters by chain_id and writes it to the URL', async () => {
    const { history } = await openList();

    click(pageButton('page.staking.filter.allChains')!);
    await clickSheetButton('Ethereum');
    await settle(200);

    expect(lastListRequest()).toEqual({ ...BASE_PARAMS, chain_id: 'eth' });
    expect(query(history)).toEqual({ chain_id: 'eth' });
    expect(pageButton('page.staking.filter.allChains')).toBeUndefined();
  });

  test('choosing a protocol filters by protocol_id and writes it to the URL', async () => {
    const { history } = await openList();

    click(pageButton('page.staking.filter.allProtocol')!);
    await clickSheetButton('Uniswap V2');
    await settle(200);

    expect(lastListRequest()).toEqual({
      ...BASE_PARAMS,
      protocol_id: 'uniswap2',
    });
    expect(query(history)).toEqual({ protocol_id: 'uniswap2' });
    cards().forEach((card) =>
      expect(showsProtocol(card, 'Uniswap V2')).toBe(true)
    );
  });

  test('the holding switch requests holding_only and writes it to the URL', async () => {
    (env.poolList.pools as any[])[5].is_holding = true;
    const { history } = await openList();

    const holdingSwitch = document.body.querySelector<HTMLButtonElement>(
      '[role="switch"]'
    )!;
    expect(holdingSwitch.getAttribute('aria-checked')).toBe('false');
    click(holdingSwitch);
    await settle(200);

    expect(lastListRequest()).toEqual({ ...BASE_PARAMS, holding_only: true });
    expect(query(history)).toEqual({ holding_only: '1' });
    expect(holdingSwitch.getAttribute('aria-checked')).toBe('true');
    expect(cards()).toHaveLength(1);
  });

  test('each flip of the holding switch asks the backend again', async () => {
    const pool = (env.poolList.pools as any[])[5];
    pool.is_holding = false;
    await openList();
    const flip = async () => {
      const before = wallet.openapi.getStakingPoolList.mock.calls.length;
      click(document.body.querySelector('[role="switch"]')!);
      await settle(200);
      return wallet.openapi.getStakingPoolList.mock.calls.length - before;
    };
    expect(await flip()).toBe(1);
    expect(cards()).toHaveLength(0);
    expect(await flip()).toBe(1);

    // Both views are cached now. The account becomes a holder.
    pool.is_holding = true;
    expect(await flip()).toBe(1);
    expect(cards()).toHaveLength(1);
    expect(await flip()).toBe(1);
    expect(
      cards().filter((card) => textOf(card).includes('page.staking.holding'))
    ).toHaveLength(1);
  });

  test('filters in the URL are applied on the first request', async () => {
    mountPage(
      List,
      '/staking?q=usdc&chain_id=eth&protocol_id=uniswap2&holding_only=1'
    );
    await settle(200);

    expect(listRequests()[0]).toEqual({
      ...BASE_PARAMS,
      q: 'usdc',
      chain_id: 'eth',
      protocol_id: 'uniswap2',
      holding_only: true,
    });
    expect(searchInput().value).toBe('usdc');
    expect(pageButton('page.staking.filter.allChains')).toBeUndefined();
    expect(pageButton('page.staking.filter.allProtocol')).toBeUndefined();
  });

  test('without an account the holding switch is disabled and no user is sent', async () => {
    useAccountStore.setState({ currentAccount: null as any });
    mountPage(List, '/staking');
    await waitFor(() => cards().length > 0, { what: 'pool cards' });

    const holdingSwitch = document.body.querySelector<HTMLButtonElement>(
      '[role="switch"]'
    )!;
    expect(holdingSwitch.disabled).toBe(true);
    expect(listRequests()[0]).toEqual({
      start: 0,
      limit: 50,
      order_by: 'tvl',
      order: 'desc',
    });
  });
});
