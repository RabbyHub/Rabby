/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import {
  USER,
  pendingRecord,
  signedTxBatches,
  storedPendingActions,
  wallet,
} from './harness/env';
import {
  DEADLINE,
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
  hasText,
  loadPages,
  openSheet,
  settle,
  setupPageTest,
  sheetInputs,
  textOf,
  typeInto,
} from './harness/render';
import { ADDR, POOL_ID, setupUniv2 } from './harness/scenarios';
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

const approveCalls = () =>
  wallet.approveToken.mock.calls.map((call: any[]) => ({
    token: call[1],
    spender: call[2],
    amount: String(call[3]),
  }));

describe('Staking detail: Uniswap V2 transactions', () => {
  setupPageTest();

  test('deposit typed in token0 derives token1 and approves both', async () => {
    setupUniv2({ lpBalance: 0n });
    await openDetail(Detail, POOL_ID.UNIV2);
    await openSheetFrom(DEPOSIT);

    typeInto(sheetInputs()[0], '1000');
    await settle(100);

    // 1000 USDC at reserves 7,000,000 USDC / 4972.02 WETH.
    expect(sheetInputs().map((input) => input.value)).toEqual([
      '1000',
      '0.710288571428571428',
    ]);

    await submitSheet(DEPOSIT);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDC, ['approve', [ADDR.V2_ROUTER, '1000000000']]),
        ethTx(USER, ADDR.WETH, [
          'approve',
          [ADDR.V2_ROUTER, '710288571428571428'],
        ]),
        ethTx(USER, ADDR.V2_ROUTER, [
          'addLiquidity',
          [
            ADDR.USDC,
            ADDR.WETH,
            '1000000000',
            '710288571428571428',
            // 0.5% slippage on both sides.
            '995000000',
            '706737128571428570',
            USER,
            DEADLINE,
          ],
        ]),
      ],
    ]);
    expect(approveCalls()).toEqual([
      { token: ADDR.USDC, spender: ADDR.V2_ROUTER, amount: '1000000000' },
      {
        token: ADDR.WETH,
        spender: ADDR.V2_ROUTER,
        amount: '710288571428571428',
      },
    ]);
    expect(storedPendingActions(POOL_ID.UNIV2).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'deposit',
        status: 'pending',
        poolId: POOL_ID.UNIV2,
        poolType: 'univ2',
      },
    ]);
    expect(hasText(PENDING)).toBe(true);
  });

  test('withdraw at 50% approves and removes half the LP balance', async () => {
    setupUniv2();
    await openDetail(Detail, POOL_ID.UNIV2, { holding: true });
    await openSheetFrom(WITHDRAW);

    await clickSheetButton('50%');
    await settle(100);
    const preview = textOf(openSheet());
    expect(preview).toContain('3,500 USDC');
    expect(preview).toContain('$3,503.85');
    expect(preview).toContain('2.48601 WETH');
    expect(preview).toContain('$3,503.88');

    await submitSheet(WITHDRAW);

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.V2_PAIR, [
          'approve',
          [ADDR.V2_ROUTER, '75000000000000'],
        ]),
        ethTx(USER, ADDR.V2_ROUTER, [
          'removeLiquidity',
          [
            ADDR.USDC,
            ADDR.WETH,
            '75000000000000',
            '3482500000',
            '2473579950000000000',
            USER,
            DEADLINE,
          ],
        ]),
      ],
    ]);
    expect(storedPendingActions(POOL_ID.UNIV2).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'withdraw',
        status: 'pending',
        poolId: POOL_ID.UNIV2,
        poolType: 'univ2',
        positionId: ADDR.V2_PAIR,
      },
    ]);
    expect(hasText(PENDING)).toBe(true);
  });
});
