/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import {
  USER,
  pendingRecord,
  signedTxBatches,
  storedPendingActions,
  wallet,
} from './harness/env';
import {
  CLAIM,
  DEADLINE,
  DEPOSIT,
  PENDING,
  WITHDRAW,
  lastIssuedHash,
  openDetail,
  openSheetFrom,
  pageButtons,
  submitSheet,
} from './harness/flows';
import {
  click,
  clickSheetButton,
  hasText,
  loadPages,
  openSheet,
  settle,
  setupPageTest,
  sheetInputs,
  textOf,
  typeInto,
} from './harness/render';
import {
  ADDR,
  POOL_ID,
  V3_IN_RANGE,
  V3_WITH_FEES,
  setupUniv3,
} from './harness/scenarios';
import { describeTxs, ethTx } from './harness/txs';

jest.mock('react-i18next', () =>
  require('./harness/env').mockModules.i18next()
);
jest.mock('@/i18n', () => require('./harness/env').mockModules.rabbyI18n());
jest.mock('@/ui/wallet', () => require('./harness/env').mockModules.wallet());
jest.mock('@/ui/hooks/useSigner', () =>
  require('./harness/env').mockModules.signer()
);

const { Detail } = loadPages();

const UINT128_MAX = (2n ** 128n - 1n).toString();

const collectCall = (tokenId: string): [string, unknown[]] => [
  'collect',
  [
    {
      tokenId,
      recipient: USER,
      amount0Max: UINT128_MAX,
      amount1Max: UINT128_MAX,
    },
  ],
];

const pending = (fields: Record<string, unknown>) => ({
  hash: lastIssuedHash(),
  status: 'pending',
  poolId: POOL_ID.UNIV3,
  poolType: 'univ3',
  ...fields,
});

/** Opens the new-position deposit sheet of a pool the user does not hold. */
const openNewPosition = async () => {
  setupUniv3({ positions: [] });
  await openDetail(Detail, POOL_ID.UNIV3);
  await openSheetFrom(DEPOSIT);
};

describe('Staking detail: Uniswap V3 new positions', () => {
  setupPageTest();

  test('mint with the default 20% range, token0 only', async () => {
    await openNewPosition();

    typeInto(sheetInputs()[0], '1000');
    await settle(100);
    // Typing one side fills the other with 0: a single-sided position above
    // the current price.
    expect(sheetInputs().map((input) => input.value)).toEqual(['1000', '0']);
    expect(textOf(openSheet())).toContain(
      'page.staking.actionModal.range0% / +20%'
    );

    await submitSheet(DEPOSIT);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDC, ['approve', [ADDR.V3_NPM, '1000000000']]),
        ethTx(USER, ADDR.V3_NPM, [
          'mint',
          [
            {
              token0: ADDR.USDC,
              token1: ADDR.WETH,
              fee: 3000,
              tickLower: 203880,
              tickUpper: 205680,
              amount0Desired: '1000000000',
              amount1Desired: '0',
              amount0Min: '1000000000',
              amount1Min: '0',
              recipient: USER,
              deadline: DEADLINE,
            },
          ],
        ]),
      ],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({
        action: 'deposit',
        univ3Range: {
          tickLower: 203880,
          tickUpper: 205680,
          tickLowerRaw: 203822,
          tickUpperRaw: 205646,
          lowerBps: 0,
          upperBps: 2000,
          mode: 'single-sided',
          side: 'token0',
          widthBps: 2000,
          gapBps: 0,
        },
      }),
    ]);
    expect(hasText(PENDING)).toBe(true);
  });

  test('mint with the 40% range preset, token0 only', async () => {
    await openNewPosition();

    await clickSheetButton('40%');
    typeInto(sheetInputs()[0], '1000');
    await settle(100);
    expect(textOf(openSheet())).toContain(
      'page.staking.actionModal.range0% / +40%'
    );

    await submitSheet(DEPOSIT);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDC, ['approve', [ADDR.V3_NPM, '1000000000']]),
        ethTx(USER, ADDR.V3_NPM, [
          'mint',
          [
            {
              token0: ADDR.USDC,
              token1: ADDR.WETH,
              fee: 3000,
              tickLower: 203880,
              tickUpper: 207240,
              amount0Desired: '1000000000',
              amount1Desired: '0',
              amount0Min: '1000000000',
              amount1Min: '0',
              recipient: USER,
              deadline: DEADLINE,
            },
          ],
        ]),
      ],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({
        action: 'deposit',
        univ3Range: {
          tickLower: 203880,
          tickUpper: 207240,
          tickLowerRaw: 203822,
          tickUpperRaw: 207187,
          lowerBps: 0,
          upperBps: 4000,
          mode: 'single-sided',
          side: 'token0',
          widthBps: 4000,
          gapBps: 0,
        },
      }),
    ]);
  });

  test('mint with the 10% preset and both amounts uses their ratio', async () => {
    await openNewPosition();

    await clickSheetButton('10%');
    typeInto(sheetInputs()[0], '1000');
    typeInto(sheetInputs()[1], '0.5');
    await settle(100);
    expect(textOf(openSheet())).toContain(
      'page.staking.actionModal.range-3.87% / +6.13%'
    );

    await submitSheet(DEPOSIT);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDC, ['approve', [ADDR.V3_NPM, '993165519']]),
        ethTx(USER, ADDR.WETH, [
          'approve',
          [ADDR.V3_NPM, '499999999999999790'],
        ]),
        ethTx(USER, ADDR.V3_NPM, [
          'mint',
          [
            {
              token0: ADDR.USDC,
              token1: ADDR.WETH,
              fee: 3000,
              tickLower: 203400,
              tickUpper: 204420,
              amount0Desired: '993165519',
              amount1Desired: '499999999999999790',
              amount0Min: '909187914',
              amount1Min: '440053106493642120',
              recipient: USER,
              deadline: DEADLINE,
            },
          ],
        ]),
      ],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({
        action: 'deposit',
        univ3Range: {
          tickLower: 203400,
          tickUpper: 204420,
          tickLowerRaw: 203427,
          tickUpperRaw: 204417,
          lowerBps: 387,
          upperBps: 613,
          mode: 'amount-ratio',
        },
      }),
    ]);
  });
});

describe('Staking detail: Uniswap V3 existing positions', () => {
  setupPageTest();

  test('deposit into a position increases its liquidity', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    // The first position card is the in-range position.
    await openSheetFrom(DEPOSIT, 0);

    typeInto(sheetInputs()[0], '500');
    await settle(100);
    expect(sheetInputs().map((input) => input.value)).toEqual([
      '500',
      '0.358506738373769547',
    ]);

    await submitSheet(DEPOSIT);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDC, ['approve', [ADDR.V3_NPM, '500000000']]),
        ethTx(USER, ADDR.WETH, [
          'approve',
          [ADDR.V3_NPM, '358506738373769547'],
        ]),
        ethTx(USER, ADDR.V3_NPM, [
          'increaseLiquidity',
          [
            {
              tokenId: V3_IN_RANGE.tokenId,
              amount0Desired: '500000000',
              amount1Desired: '358506738373769547',
              amount0Min: '439786926',
              amount1Min: '315524007840561541',
              deadline: DEADLINE,
            },
          ],
        ]),
      ],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({ action: 'deposit', positionId: V3_IN_RANGE.tokenId }),
    ]);
    expect(hasText(PENDING)).toBe(true);
  });

  test('partial withdraw decreases liquidity and collects', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await openSheetFrom(WITHDRAW, 0);

    await clickSheetButton('50%');
    await settle(100);
    const preview = textOf(openSheet());
    expect(preview).toContain('776.027502 USDC');
    expect(preview).toContain('0.556422 WETH');

    await submitSheet(WITHDRAW);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.V3_NPM, [
          'multicall',
          [
            [
              [
                'decreaseLiquidity',
                [
                  {
                    tokenId: V3_IN_RANGE.tokenId,
                    liquidity: '1000000000000000',
                    amount0Min: '682573498',
                    amount1Min: '489710615627825953',
                    deadline: DEADLINE,
                  },
                ],
              ],
              collectCall(V3_IN_RANGE.tokenId),
            ],
          ],
        ]),
      ],
    ]);
    expect(wallet.approveToken).not.toHaveBeenCalled();
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({ action: 'withdraw', positionId: V3_IN_RANGE.tokenId }),
    ]);
  });

  test('full withdraw also burns the position NFT', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await openSheetFrom(WITHDRAW, 0);

    await clickSheetButton('100%');
    await settle(100);
    await submitSheet(WITHDRAW);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.V3_NPM, [
          'multicall',
          [
            [
              [
                'decreaseLiquidity',
                [
                  {
                    tokenId: V3_IN_RANGE.tokenId,
                    liquidity: '2000000000000000',
                    amount0Min: '1365146997',
                    amount1Min: '979421231255651906',
                    deadline: DEADLINE,
                  },
                ],
              ],
              collectCall(V3_IN_RANGE.tokenId),
              ['burn', [V3_IN_RANGE.tokenId]],
            ],
          ],
        ]),
      ],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({
        action: 'withdraw',
        positionId: V3_IN_RANGE.tokenId,
        expectedBurnTokenId: V3_IN_RANGE.tokenId,
      }),
    ]);
  });

  test('claim collects one position without opening a sheet', async () => {
    setupUniv3();
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });

    // One rewards card per position; only the one with fees can claim.
    const claims = pageButtons(CLAIM);
    expect(claims.map((button) => button.disabled)).toEqual([true, false]);

    click(claims[1]);
    await settle(200);

    expect(openSheet()).toBeUndefined();
    expect(signedTxBatches().map(describeTxs)).toEqual([
      [ethTx(USER, ADDR.V3_NPM, collectCall(V3_WITH_FEES.tokenId))],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV3).map(pendingRecord)).toEqual([
      pending({ action: 'claim', positionId: V3_WITH_FEES.tokenId }),
    ]);
    expect(hasText(PENDING)).toBe(true);
  });
});
