/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { act } from 'react';
import { ERC4626_ABI } from '@rabby-wallet/staking-sdk';
import { toFunctionSelector } from 'viem';
import type { Abi } from 'viem';

import { useAccountStore } from '@/ui/state/account';

import {
  USER,
  env,
  setAllowance,
  storedPendingActions,
  wallet,
} from './harness/env';
import {
  DEPOSIT,
  PENDING,
  WITHDRAW,
  lastIssuedHash,
  openDetail,
  openSheetFrom,
  submitSheet,
} from './harness/flows';
import {
  clickSheetButton,
  elementsWithText,
  hasText,
  loadPages,
  settle,
  setupPageTest,
  sheetInputs,
  typeInto,
  waitFor,
} from './harness/render';
import {
  ADDR,
  POOL_ID,
  V3_IN_RANGE,
  V3_WITH_FEES,
  setupSusds,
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

const SUCCEED = 'page.staking.portfolio.succeed';
const FAILED = 'page.staking.portfolio.failed';
const SUPPLIED = 'page.staking.portfolio.supplied';

const E18 = 10n ** 18n;
const TRANSFER =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const topic = (value: string | bigint) =>
  `0x${BigInt(value).toString(16).padStart(64, '0')}`;

/** An ERC721 Transfer log of the Uniswap V3 position manager. */
const POSITIONS = toFunctionSelector('positions(uint256)');
const BALANCE_OF = toFunctionSelector('balanceOf(address)');

const apiCalls = (name: string) =>
  (wallet.openapi as any)[name].mock.calls.length as number;

const nftTransfer = (from: string, to: string, tokenId: string) => ({
  address: ADDR.V3_NPM,
  topics: [TRANSFER, topic(from), topic(to), topic(tokenId)],
});

const landTx = (receipt: Record<string, unknown>, hash = lastIssuedHash()) =>
  env.chain.setReceipt(hash, { transactionHash: hash, ...receipt });

const receiptRequests = () =>
  env.chain.readCount({ method: 'eth_getTransactionReceipt' });

const depositSusds = async (amount: string) => {
  await openSheetFrom(DEPOSIT);
  typeInto(sheetInputs()[0], amount);
  await submitSheet(DEPOSIT);
};

const setSusdsShares = (shares: bigint) =>
  env.chain.contract(ADDR.SUSDS_VAULT, ERC4626_ABI as Abi, {
    balanceOf: () => shares,
    maxRedeem: () => shares,
  });

describe('Staking detail: pending actions', () => {
  setupPageTest();

  test('a deposit turns succeed once its receipt lands and the balance grows', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    await openDetail(Detail, POOL_ID.SUSDS);
    await depositSusds('100');
    expect(hasText(PENDING)).toBe(true);

    // No receipt yet: the action stays pending.
    await settle(10_000);
    expect(hasText(PENDING)).toBe(true);
    expect(storedPendingActions(POOL_ID.SUSDS)).toHaveLength(1);

    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] });
    setSusdsShares(95n * E18);
    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });

    expect(hasText(PENDING)).toBe(false);
    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
    // 95 shares at 1.050123456789 USDS each.
    expect(hasText('99.761728')).toBe(true);
  });

  test('a reverted tx turns failed and is dropped from storage', async () => {
    setupSusds();
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    await openDetail(Detail, POOL_ID.SUSDS, { holding: true });
    await depositSusds('100');

    landTx({ status: '0x0', to: ADDR.SUSDS_VAULT, logs: [] });
    await waitFor(() => hasText(FAILED), { what: 'failed', timeout: 10_000 });

    expect(hasText(PENDING)).toBe(false);
    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
  });

  test('a non-holder whose deposit reverts is back on About with nothing pending', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    await openDetail(Detail, POOL_ID.SUSDS);
    await depositSusds('100');
    expect(hasText('page.staking.tabs.portfolio')).toBe(true);

    landTx({ status: '0x0', to: ADDR.SUSDS_VAULT, logs: [] });
    await waitFor(() => !hasText(PENDING), { what: 'not pending' });

    // The failed card lives on the portfolio tab, which a non-holder loses.
    expect(hasText('page.staking.tabs.portfolio')).toBe(false);
    expect(hasText('page.staking.about.pool')).toBe(true);
    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
  });

  test('a deposit already confirmed when the balance has not moved stays pending', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    await openDetail(Detail, POOL_ID.SUSDS);
    await depositSusds('100');

    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] });
    await settle(15_000);

    expect(hasText(PENDING)).toBe(true);
    expect(storedPendingActions(POOL_ID.SUSDS)).toHaveLength(1);
  });

  test('two deposits in flight each resolve', async () => {
    setupSusds();
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    await openDetail(Detail, POOL_ID.SUSDS, { holding: true });
    await depositSusds('100');
    const first = lastIssuedHash();
    await depositSusds('50');
    const second = lastIssuedHash();
    expect(storedPendingActions(POOL_ID.SUSDS)).toHaveLength(2);

    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] }, first);
    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] }, second);
    setSusdsShares(1140n * E18);
    await waitFor(() => elementsWithText(SUCCEED).length === 2, {
      what: 'both succeed',
      timeout: 10_000,
    });

    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
  });

  test('two pending actions share one position read and one detail refresh per tick', async () => {
    setupSusds();
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    await openDetail(Detail, POOL_ID.SUSDS, { holding: true });
    await depositSusds('100');
    const first = lastIssuedHash();
    await depositSusds('50');
    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] }, first);
    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] });
    await settle(100);

    const shareReads = () =>
      env.chain.readCount({ to: ADDR.SUSDS_VAULT, selector: BALANCE_OF });
    const before = {
      shares: shareReads(),
      pool: apiCalls('getStakingPool'),
      curve: apiCalls('getStakingPoolCurve'),
    };
    // The balance has not moved yet: three ticks of polling.
    await settle(9_000);
    expect(shareReads() - before.shares).toBeLessThanOrEqual(3);
    expect(apiCalls('getStakingPool') - before.pool).toBeLessThanOrEqual(3);
    // The chart refreshes only once an action succeeds.
    expect(apiCalls('getStakingPoolCurve')).toBe(before.curve);
  });

  test('leaving the page stops polling', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    const page = await openDetail(Detail, POOL_ID.SUSDS);
    await depositSusds('100');
    await settle(3_000);
    page.unmount();
    const requests = receiptRequests();

    await settle(60_000);
    expect(receiptRequests()).toBe(requests);
  });

  test('a new V3 position is tracked from the mint log before the backend lists it', async () => {
    setupUniv3({ positions: [] });
    await openDetail(Detail, POOL_ID.UNIV3);
    await openSheetFrom(DEPOSIT);
    typeInto(sheetInputs()[0], '1000');
    await settle(100);
    await submitSheet(DEPOSIT);
    expect(hasText(PENDING)).toBe(true);

    // The chain has the new position; the backend does not index it yet.
    const minted = { ...V3_WITH_FEES, tokenId: '2001' };
    setupUniv3({ positions: [minted] });
    env.pools[POOL_ID.UNIV3].pool.user_position_indexes = [];
    landTx({
      status: '0x1',
      to: ADDR.V3_NPM,
      logs: [nftTransfer('0x0', USER, minted.tokenId)],
    });

    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });
    expect(storedPendingActions(POOL_ID.UNIV3)).toEqual([]);
    // The card shows the range the deposit chose, not one read back.
    expect(hasText('page.staking.portfolio.priceRange: 0%~+20%')).toBe(true);
    expect(elementsWithText(SUPPLIED)).toHaveLength(1);
  });

  test('a V3 mint pending across an account switch still resolves from its mint log', async () => {
    setupUniv3({ positions: [] });
    await openDetail(Detail, POOL_ID.UNIV3);
    await openSheetFrom(DEPOSIT);
    typeInto(sheetInputs()[0], '1000');
    await settle(100);
    await submitSheet(DEPOSIT);

    // The receipt lands before the chain serves the new position, so the
    // first poll caches the receipt and the action stays pending.
    landTx({
      status: '0x1',
      to: ADDR.V3_NPM,
      logs: [nftTransfer('0x0', USER, '2001')],
    });
    await settle(3_500);
    expect(hasText(PENDING)).toBe(true);

    const first = useAccountStore.getState().currentAccount;
    await act(async () => {
      useAccountStore.setState({
        currentAccount: {
          ...first,
          address: '0x2222222222222222222222222222222222222222',
        } as any,
      });
    });
    await settle(3_500);

    // The position exists on chain; the backend still does not list it.
    setupUniv3({ positions: [{ ...V3_WITH_FEES, tokenId: '2001' }] });
    env.pools[POOL_ID.UNIV3].pool.user_position_indexes = [];
    await act(async () => {
      useAccountStore.setState({ currentAccount: first });
    });

    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });
    expect(storedPendingActions(POOL_ID.UNIV3)).toEqual([]);
    expect(elementsWithText(SUPPLIED)).toHaveLength(1);
  });

  test('a V3 deposit polls the position until its liquidity grows', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await openSheetFrom(DEPOSIT, 0);
    typeInto(sheetInputs()[0], '500');
    await settle(100);
    await submitSheet(DEPOSIT);
    const factoryReads = env.chain.readCount({ to: ADDR.V3_FACTORY });
    const positionReads = () =>
      env.chain.readCount({ to: ADDR.V3_NPM, selector: POSITIONS });

    landTx({ status: '0x1', to: ADDR.V3_NPM, logs: [] });
    const before = positionReads();
    await settle(9_000);
    expect(hasText(PENDING)).toBe(true);
    expect(positionReads()).toBeGreaterThan(before);
    // Polling re-reads positions, not the pool's verified addresses.
    expect(env.chain.readCount({ to: ADDR.V3_FACTORY })).toBe(factoryReads);

    setupUniv3({
      positions: [{ ...V3_IN_RANGE, liquidity: V3_IN_RANGE.liquidity * 2n }],
    });
    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });
    expect(storedPendingActions(POOL_ID.UNIV3)).toEqual([]);
  });

  test('a full V3 withdraw resolves from the burn log of its receipt', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await openSheetFrom(WITHDRAW, 0);
    await clickSheetButton('100%');
    await settle(100);
    await submitSheet(WITHDRAW);
    expect(storedPendingActions(POOL_ID.UNIV3)[0].expectedBurnTokenId).toBe(
      '1001'
    );

    // ownerOf still answers, so only the log can resolve it.
    landTx({
      status: '0x1',
      to: ADDR.V3_NPM,
      logs: [nftTransfer(USER, '0x0', '1001')],
    });

    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });
    expect(storedPendingActions(POOL_ID.UNIV3)).toEqual([]);
  });

  test('a full V3 withdraw without a burn log resolves once ownerOf reverts', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await openSheetFrom(WITHDRAW, 0);
    await clickSheetButton('100%');
    await settle(100);
    await submitSheet(WITHDRAW);

    landTx({ status: '0x1', to: ADDR.V3_NPM, logs: [] });
    await settle(10_000);
    // The token still exists: not resolved.
    expect(hasText(PENDING)).toBe(true);

    setupUniv3({ positions: [V3_WITH_FEES] });
    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });
    expect(storedPendingActions(POOL_ID.UNIV3)).toEqual([]);
    // The refresh after success drops the burned position's cards.
    await waitFor(() => elementsWithText(SUPPLIED).length === 1, {
      what: 'one position left',
    });
  });

  test('a pending action stored before a reload resumes and resolves', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, (500n * E18).toString());
    const first = await openDetail(Detail, POOL_ID.SUSDS);
    await depositSusds('100');
    first.unmount();
    expect(storedPendingActions(POOL_ID.SUSDS)).toHaveLength(1);

    landTx({ status: '0x1', to: ADDR.SUSDS_VAULT, logs: [] });
    setSusdsShares(95n * E18);
    await openDetail(Detail, POOL_ID.SUSDS);

    await waitFor(() => hasText(SUCCEED), { what: 'succeed', timeout: 10_000 });
    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
    expect(receiptRequests()).toBeGreaterThan(0);
  });
});
