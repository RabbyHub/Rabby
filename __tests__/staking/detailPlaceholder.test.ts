/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import React from 'react';
import { Route, Routes } from 'react-router';

import { env, wallet } from './harness/env';
import { DEPOSIT, WITHDRAW, pageButtons } from './harness/flows';
import {
  click,
  hasText,
  loadPages,
  mountPage,
  settle,
  setupPageTest,
  textOf,
  waitFor,
} from './harness/render';
import { POOL_ID, setupSusds } from './harness/scenarios';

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

const { Detail, List } = loadPages();

const App = () =>
  React.createElement(
    Routes,
    null,
    React.createElement(Route, {
      path: '/staking/detail',
      element: React.createElement(Detail),
    }),
    React.createElement(Route, {
      path: '/staking',
      element: React.createElement(List),
    })
  );

/** Holds every pool detail request until the returned function runs. */
const holdPoolDetail = () => {
  const respond = wallet.openapi.getStakingPool.getMockImplementation();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  wallet.openapi.getStakingPool.mockImplementation(async (params: unknown) => {
    await gate;
    return respond(params);
  });
  return release;
};

const listedSusds = () =>
  env.poolList.pools.find((pool: any) => pool.id === POOL_ID.SUSDS);

/** Opens sUSDS from the list while its detail request is held. */
const openSusdsFromList = async () => {
  const release = holdPoolDetail();
  mountPage(App, '/staking');
  const card = await waitFor(
    () =>
      Array.from(document.body.querySelectorAll('button')).find((button) =>
        textOf(button).startsWith('USDS')
      ),
    { what: 'sUSDS card' }
  );
  click(card);
  await settle(100);
  return release;
};

const positionReads = () => env.chain.readCount();

describe('Staking detail opened from the list', () => {
  setupPageTest();

  test('shows the listed pool at once but cannot deposit until its detail loads', async () => {
    setupSusds({ shares: 0n });
    // Even if the list carried actions, its copy must not start a tx.
    listedSusds().actions = { deposit: { is_supported: true } };
    const release = await openSusdsFromList();

    expect(hasText('page.staking.tabs.about')).toBe(true);
    expect(hasText('page.staking.metrics.yield')).toBe(true);
    expect(pageButtons(DEPOSIT)[0].disabled).toBe(true);
    // The list has no protocol description; none is claimed missing.
    expect(hasText('page.staking.about.noDescription')).toBe(false);
    expect(positionReads()).toBe(0);

    release();
    await waitFor(() => pageButtons(DEPOSIT)[0]?.disabled === false, {
      what: 'deposit enabled',
    });
    expect(hasText('Sky is the rebrand of MakerDAO')).toBe(true);
    // The list's filters are reused, not fetched again.
    expect(wallet.openapi.getStakingFilterList).toHaveBeenCalledTimes(1);
  });

  test('a holder sees a loading portfolio and no position reads until the detail loads', async () => {
    setupSusds();
    listedSusds().is_holding = true;
    const release = await openSusdsFromList();

    expect(hasText('page.staking.tabs.portfolio')).toBe(true);
    expect(pageButtons(WITHDRAW)).toHaveLength(0);
    expect(hasText('page.staking.portfolio.noSuppliedAssets')).toBe(false);
    await settle(5000);
    expect(positionReads()).toBe(0);

    // Nothing renders an empty portfolio between the detail and the summary.
    const shown: string[] = [];
    const observer = new MutationObserver((records) =>
      records.forEach((record) =>
        record.addedNodes.forEach((node) => shown.push(node.textContent || ''))
      )
    );
    observer.observe(document.body, { childList: true, subtree: true });
    release();
    await waitFor(() => pageButtons(WITHDRAW).length > 0, {
      what: 'portfolio actions',
    });
    observer.disconnect();
    expect(positionReads()).toBeGreaterThan(0);
    expect(
      shown.filter((text) =>
        text.includes('page.staking.portfolio.noSuppliedAssets')
      )
    ).toEqual([]);
  });
});
