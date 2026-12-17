/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { env, wallet } from './harness/env';
import {
  CLAIM,
  DEPOSIT,
  WITHDRAW,
  openDetail,
  pageButtons,
} from './harness/flows';
import {
  bodyText,
  click,
  elementsWithText,
  hasText,
  loadPages,
  settle,
  setupPageTest,
  textOf,
} from './harness/render';
import {
  ADDR,
  POOL_ID,
  setupSusds,
  setupUniv2,
  setupUniv3,
} from './harness/scenarios';

jest.mock('react-i18next', () =>
  require('./harness/env').mockModules.i18next()
);
jest.mock('@/i18n', () => require('./harness/env').mockModules.rabbyI18n());
jest.mock('@/ui/wallet', () => require('./harness/env').mockModules.wallet());
jest.mock('@/ui/hooks/useSigner', () =>
  require('./harness/env').mockModules.signer()
);

const { Detail } = loadPages();

const SUPPLIED = 'page.staking.portfolio.supplied';
const REWARDS = 'page.staking.portfolio.rewards';
const ABOUT_CONTENT = 'page.staking.about.pool';

const tabs = () =>
  Array.from(document.body.querySelectorAll('button'))
    .map(textOf)
    .filter((text) => text.startsWith('page.staking.tabs.'))
    .map((text) => text.replace('page.staking.tabs.', ''));

/** Asserts each string appears in the page text after the previous one. */
const expectInOrder = (parts: string[]) => {
  const text = bodyText();
  let from = 0;
  parts.forEach((part) => {
    const index = text.indexOf(part, from);
    if (index < 0) {
      throw new Error(
        `"${part}" not found after offset ${from} in: ${text.slice(
          from,
          from + 600
        )}`
      );
    }
    from = index + part.length;
  });
};

const apiCalls = (method: string) => wallet.openapi[method].mock.calls.length;

describe('Staking detail: portfolio', () => {
  setupPageTest();

  test('ERC4626 holder sees the supplied assets on the default portfolio tab', async () => {
    setupSusds();
    await openDetail(Detail, POOL_ID.SUSDS, { holding: true });

    expect(tabs()).toEqual(['portfolio', 'about', 'security']);
    expect(hasText(ABOUT_CONTENT)).toBe(false);
    expect(elementsWithText(SUPPLIED)).toHaveLength(1);
    // 1000 shares at 1.050123456789 USDS each, USDS at $0.999976.
    expectInOrder([SUPPLIED, '1,050.123457', 'USDS', '$1,050.10']);
    expect(hasText(REWARDS)).toBe(false);
    expect(pageButtons(DEPOSIT)).toHaveLength(1);
    expect(pageButtons(WITHDRAW)).toHaveLength(1);

    // Upper bounds on load cost: fewer is welcome, more is a regression.
    expect(env.chain.readCount()).toBeLessThanOrEqual(2);
    expect(env.chain.readCount({ to: ADDR.SUSDS_VAULT })).toBeLessThanOrEqual(
      2
    );
    expect(apiCalls('getStakingPool')).toBeLessThanOrEqual(1);
    expect(apiCalls('getToken')).toBeLessThanOrEqual(1);
  });

  test('Uniswap V2 holder sees both underlying amounts', async () => {
    setupUniv2();
    await openDetail(Detail, POOL_ID.UNIV2, { holding: true });

    expect(tabs()).toEqual(['portfolio', 'about', 'security']);
    expect(elementsWithText(SUPPLIED)).toHaveLength(1);
    // 0.1% of the pool: 7000 USDC and 4.97202 WETH.
    expectInOrder([
      SUPPLIED,
      '7,000',
      'USDC',
      '$7,007.71',
      '4.97202',
      'WETH',
      '$7,007.76',
    ]);
    expect(hasText(REWARDS)).toBe(false);
    expect(pageButtons(DEPOSIT)).toHaveLength(1);
    expect(pageButtons(WITHDRAW)).toHaveLength(1);

    expect(env.chain.readCount()).toBeLessThanOrEqual(7);
    expect(apiCalls('getStakingPool')).toBeLessThanOrEqual(1);
    expect(apiCalls('getToken')).toBeLessThanOrEqual(2);
  });

  test('Uniswap V3 holder sees one card pair per position', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await settle(200);

    expect(tabs()).toEqual(['portfolio', 'about', 'security']);
    expect(elementsWithText(SUPPLIED)).toHaveLength(2);
    expect(elementsWithText(REWARDS)).toHaveLength(2);
    expectInOrder([
      // In range, no fees.
      SUPPLIED,
      'page.staking.portfolio.priceRange: -4.1%~+4.2%',
      '1,552.055005',
      'USDC',
      '$1,553.76',
      '1.112844',
      'WETH',
      '$1,568.48',
      REWARDS,
      'page.staking.portfolio.noRewards',
      // Above range, with fees to claim.
      SUPPLIED,
      'page.staking.portfolio.priceRange: +8%~+14.7%',
      '959.917302',
      'USDC',
      '$960.97',
      '0',
      'WETH',
      '$0.00',
      REWARDS,
      '12.345678',
      'USDC',
      '$12.36',
      '0.0042',
      'WETH',
      '$5.92',
    ]);
    expect(pageButtons(DEPOSIT)).toHaveLength(2);
    expect(pageButtons(WITHDRAW)).toHaveLength(2);
    expect(pageButtons(CLAIM).map((button) => button.disabled)).toEqual([
      true,
      false,
    ]);

    expect(env.chain.readCount()).toBeLessThanOrEqual(13);
    // ownerOf, positions and a static collect per position.
    expect(env.chain.readCount({ to: ADDR.V3_NPM })).toBeLessThanOrEqual(6);
    expect(apiCalls('getStakingPool')).toBeLessThanOrEqual(1);
    // Two tokens, currently fetched 10 times.
    expect(apiCalls('getToken')).toBeLessThanOrEqual(10);

    // An idle page does not poll.
    await settle(120_000);
    expect(env.chain.readCount()).toBeLessThanOrEqual(13);
    expect(apiCalls('getToken')).toBeLessThanOrEqual(10);
    expect(apiCalls('getStakingPool')).toBeLessThanOrEqual(1);
    expect(apiCalls('getStakingPoolCurve')).toBeLessThanOrEqual(1);
  });

  test('a pool the user does not hold opens on About with a deposit bar', async () => {
    setupSusds({ shares: 0n });
    await openDetail(Detail, POOL_ID.SUSDS);
    await settle(200);

    expect(tabs()).toEqual(['about', 'security']);
    expect(hasText(ABOUT_CONTENT)).toBe(true);
    expect(hasText(SUPPLIED)).toBe(false);
    expect(pageButtons(DEPOSIT)).toHaveLength(1);
    expect(pageButtons(WITHDRAW)).toHaveLength(0);
  });
});

describe('Staking detail: summary', () => {
  setupPageTest();

  test('ERC4626 summary shows name, tags and TVL, and switching metric fetches its curve', async () => {
    setupSusds({ shares: 0n });
    await openDetail(Detail, POOL_ID.SUSDS);

    expectInOrder([
      'USDS',
      'page.staking.metrics.yield',
      'Saving',
      '$3.10B',
      'page.staking.metrics.tvl',
    ]);
    expect(wallet.openapi.getStakingPool).toHaveBeenCalledWith({
      pool_id: POOL_ID.SUSDS,
      user_addr: '0x000000000000000000000000000000000000dead',
    });
    expect(wallet.openapi.getStakingPoolCurve).toHaveBeenCalledWith({
      pool_id: POOL_ID.SUSDS,
      metric: 'tvl',
    });
    expect(wallet.openapi.getStakingPoolCurve).not.toHaveBeenCalledWith(
      expect.objectContaining({ metric: 'apr' })
    );

    click(pageButtons('APY')[0]);
    await settle(200);

    expect(wallet.openapi.getStakingPoolCurve).toHaveBeenCalledWith({
      pool_id: POOL_ID.SUSDS,
      metric: 'apr',
    });
    expectInOrder(['USDS', '3.80%', 'APY']);
  });

  test('Uniswap V3 summary shows the LP type, fee tier and TVL', async () => {
    setupUniv3({ positions: [] });
    await openDetail(Detail, POOL_ID.UNIV3);

    expectInOrder([
      'USDC-WETH',
      'page.staking.metrics.lp',
      'page.staking.metrics.v3',
      '0.3%',
      '$65.15M',
      'page.staking.metrics.tvl',
    ]);

    click(pageButtons('APR')[0]);
    await settle(200);

    expect(wallet.openapi.getStakingPoolCurve).toHaveBeenCalledWith({
      pool_id: POOL_ID.UNIV3,
      metric: 'apr',
    });
    expectInOrder(['USDC-WETH', '75.82%', 'APR']);
  });
});
