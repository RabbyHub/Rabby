/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import React, { act } from 'react';
import { ERC4626_ABI } from '@rabby-wallet/staking-sdk';
import { Route, Routes, useNavigate } from 'react-router';
import type { Abi } from 'viem';

import { env, setAllowance, wallet } from './harness/env';
import {
  DEPOSIT,
  PENDING,
  WITHDRAW,
  lastIssuedHash,
  openSheetFrom,
  submitSheet,
} from './harness/flows';
import {
  click,
  hasText,
  loadPages,
  mountPage,
  settle,
  setupPageTest,
  sheetInputs,
  textOf,
  typeInto,
  waitFor,
} from './harness/render';
import { ADDR, POOL_ID, setupSusds } from './harness/scenarios';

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

const SUCCEED = 'page.staking.portfolio.succeed';
const HOLDING = 'page.staking.holding';
const E18 = 10n ** 18n;

let goTo: (url: string) => void;
let returnToList: () => void;
const App = () => {
  const navigate = useNavigate();
  goTo = (url) => navigate(url);
  return React.createElement(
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
};

const susdsCard = () =>
  Array.from(document.body.querySelectorAll('button')).find((button) =>
    textOf(button).startsWith('USDS')
  );
const cardShowsHolding = () => textOf(susdsCard()).includes(HOLDING);

/** The chain shows the tx; the backend may still answer without it. */
const landTx = ({ shares }: { shares: bigint }) => {
  const hash = lastIssuedHash();
  env.chain.setReceipt(hash, {
    transactionHash: hash,
    status: '0x1',
    to: ADDR.SUSDS_VAULT,
    logs: [],
  });
  env.chain.contract(ADDR.SUSDS_VAULT, ERC4626_ABI as Abi, {
    balanceOf: () => shares,
    maxRedeem: () => shares,
  });
};

/** From here on the backend reports the account as a holder. */
const backendReportsHolding = (isHolding = true) => {
  env.pools[POOL_ID.SUSDS].pool.is_holding = isHolding;
  env.poolList.pools.find(
    (pool: any) => pool.id === POOL_ID.SUSDS
  ).is_holding = isHolding;
};

const openSusds = async ({ shares }: { shares: bigint }, listUrl: string) => {
  setupSusds({ shares });
  backendReportsHolding(shares > 0n);
  setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
  mountPage(App, '/staking');
  click(await waitFor(susdsCard, { what: 'sUSDS card' }));
  await waitFor(() => hasText('page.staking.tabs.about'), { what: 'detail' });
  await settle(100);
  returnToList = () => goTo(listUrl);
};

const depositFromList = async ({ listUrl = '/staking' } = {}) => {
  await openSusds({ shares: 0n }, listUrl);
  await openSheetFrom(DEPOSIT);
  typeInto(sheetInputs()[0], '100');
  await submitSheet(DEPOSIT);
  await waitFor(() => hasText(PENDING), { what: 'pending card' });
};

const backToList = async () => {
  act(() => returnToList());
  await waitFor(() => hasText('page.staking.myHolding'), { what: 'list' });
  await settle(500);
};

const succeedOnDetail = () =>
  waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });

const listRequests = () =>
  wallet.openapi.getStakingPoolList.mock.calls.length as number;

describe('Staking list after a transaction', () => {
  setupPageTest();

  test('the tag shows when the backend already counts the deposit', async () => {
    await depositFromList();
    landTx({ shares: 95n * E18 });
    backendReportsHolding();
    await succeedOnDetail();
    await backToList();
    expect(cardShowsHolding()).toBe(true);
  });

  test('the tag shows once the backend catches up with a landed deposit', async () => {
    await depositFromList();
    landTx({ shares: 95n * E18 });
    await succeedOnDetail();
    await backToList();
    await settle(15_000);
    expect(cardShowsHolding()).toBe(false);

    backendReportsHolding();
    await waitFor(cardShowsHolding, { what: 'holding tag', timeout: 6000 });
  });

  test('the tag shows for a deposit still pending when the user returns', async () => {
    await depositFromList();
    await backToList();
    await settle(15_000);
    expect(cardShowsHolding()).toBe(false);

    landTx({ shares: 95n * E18 });
    backendReportsHolding();
    await waitFor(cardShowsHolding, { what: 'holding tag', timeout: 6000 });
  });

  test('the tag goes once the backend sees a full withdraw', async () => {
    await openSusds({ shares: 95n * E18 }, '/staking');
    await openSheetFrom(WITHDRAW);
    await submitSheet(WITHDRAW);
    await backToList();
    expect(cardShowsHolding()).toBe(true);

    landTx({ shares: 0n });
    backendReportsHolding(false);
    await waitFor(() => susdsCard() && !cardShowsHolding(), {
      what: 'tag removed',
      timeout: 6000,
    });
  });

  test('My Holding gains the pool, with one request per poll', async () => {
    // Here the poll and the view are the same query, so a poll that takes time
    // must not start the next one by itself.
    const respond = wallet.openapi.getStakingPoolList.getMockImplementation();
    wallet.openapi.getStakingPoolList.mockImplementation(
      async (params: unknown) => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return respond(params);
      }
    );
    await depositFromList({ listUrl: '/staking?holding_only=1' });
    await backToList();
    expect(susdsCard()).toBeUndefined();
    const before = listRequests();
    await settle(20_000);
    expect(listRequests() - before).toBeLessThanOrEqual(4);

    const filterRequests = () =>
      wallet.openapi.getStakingFilterList.mock.calls.length as number;
    const filtersBefore = filterRequests();
    landTx({ shares: 95n * E18 });
    backendReportsHolding();
    await waitFor(susdsCard, { what: 'sUSDS in My Holding', timeout: 6000 });
    // The protocol filter marks held protocols, so it reloads too.
    await settle(6000);
    expect(filterRequests()).toBeGreaterThan(filtersBefore);
  });

  test('holdings cached before the tx do not end the wait', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    backendReportsHolding();
    mountPage(App, '/staking?holding_only=1');
    await waitFor(susdsCard, { what: 'sUSDS in My Holding' });
    // The position is closed elsewhere, then the account deposits again.
    backendReportsHolding(false);
    act(() => goTo('/staking'));
    await waitFor(() => susdsCard() && !cardShowsHolding(), { what: 'list' });
    click(susdsCard()!);
    await waitFor(() => hasText('page.staking.tabs.about'), { what: 'detail' });
    await settle(100);
    await openSheetFrom(DEPOSIT);
    typeInto(sheetInputs()[0], '100');
    await submitSheet(DEPOSIT);
    returnToList = () => goTo('/staking');
    await backToList();
    await settle(15_000);
    expect(cardShowsHolding()).toBe(false);

    landTx({ shares: 95n * E18 });
    backendReportsHolding();
    await waitFor(cardShowsHolding, { what: 'holding tag', timeout: 6000 });
  });

  test('a holdings page that fails to load does not end the wait', async () => {
    await openSusds({ shares: 95n * E18 }, '/staking');
    // 60 other held pools put sUSDS on the second page of holdings.
    const [other] = env.poolList.pools.filter(
      (pool: any) => pool.id !== POOL_ID.SUSDS
    );
    env.poolList.pools.unshift(
      ...Array.from({ length: 60 }, (_, index) => ({
        ...other,
        id: `${other.id}-${index}`,
        is_holding: true,
      }))
    );
    const respond = wallet.openapi.getStakingPoolList.getMockImplementation();
    let failing = true;
    wallet.openapi.getStakingPoolList.mockImplementation(
      async (params: any) => {
        if (failing && params.holding_only && params.start > 0) {
          throw new Error('page failed');
        }
        return respond(params);
      }
    );
    await openSheetFrom(WITHDRAW);
    await submitSheet(WITHDRAW);
    await backToList();
    await settle(15_000);
    expect(cardShowsHolding()).toBe(true);

    failing = false;
    landTx({ shares: 0n });
    backendReportsHolding(false);
    await waitFor(() => susdsCard() && !cardShowsHolding(), {
      what: 'tag removed',
      timeout: 6000,
    });
  });

  test('a deposit then a full withdraw, both before the backend sees either', async () => {
    await depositFromList();
    landTx({ shares: 95n * E18 });
    await succeedOnDetail();
    await openSheetFrom(WITHDRAW);
    await submitSheet(WITHDRAW);
    landTx({ shares: 0n });
    await backToList();
    await settle(15_000);
    expect(cardShowsHolding()).toBe(false);

    // The backend reaches the deposit first, and the withdraw later.
    backendReportsHolding();
    await settle(15_000);
    backendReportsHolding(false);
    await settle(6000);
    expect(cardShowsHolding()).toBe(false);
  });

  test('the whole list reloads once per change, not on every poll', async () => {
    const fullListRequests = () =>
      wallet.openapi.getStakingPoolList.mock.calls.filter(
        ([params]: any[]) => !params.holding_only && params.start === 0
      ).length;
    await depositFromList();
    await backToList();
    const before = fullListRequests();
    await settle(20_000);
    expect(fullListRequests()).toBe(before);

    landTx({ shares: 95n * E18 });
    backendReportsHolding();
    await waitFor(cardShowsHolding, { what: 'holding tag', timeout: 6000 });
    await settle(60_000);
    expect(fullListRequests()).toBe(before + 1);
  });

  test('polling stops five minutes after the tx', async () => {
    await depositFromList();
    await backToList();
    // A poll already scheduled when the time runs out still goes out.
    await settle(5 * 60_000 + 10_000);
    const before = listRequests();
    await settle(60_000);
    expect(listRequests()).toBe(before);
  });

  test('a list opened without a recent tx does not poll', async () => {
    mountPage(App, '/staking');
    await waitFor(susdsCard, { what: 'sUSDS card' });
    await settle(500);
    const before = listRequests();
    await settle(60_000);
    expect(listRequests()).toBe(before);
  });
});
