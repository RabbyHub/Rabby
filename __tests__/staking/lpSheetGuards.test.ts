/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { setToken, signedTxBatches } from './harness/env';
import { DEPOSIT, openDetail, openSheetFrom } from './harness/flows';
import {
  click,
  freezeClockAt,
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
  V3_WITH_FEES,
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

const CONFIRM = 'page.staking.actionModal.confirmPoolPriceDifference';
const SINGLE_ASSET_TIP = 'page.staking.actionModal.singleAssetDepositOnly';

const confirmBox = () =>
  openSheet()?.querySelector<HTMLButtonElement>(
    `button[aria-label="${CONFIRM}"]`
  );
const submitButton = () =>
  Array.from(openSheet()?.querySelectorAll('button') || []).find(
    (button) => textOf(button) === DEPOSIT
  )!;

describe('Staking LP sheets: deposit guards', () => {
  setupPageTest();

  test('a pool price 5% off the market must be confirmed, again after each edit', async () => {
    setupUniv2({ lpBalance: 0n });
    // The pool prices WETH near 1408 USDC; the market says 2000.
    setToken({
      id: ADDR.WETH,
      chain: 'eth',
      symbol: 'WETH',
      decimals: 18,
      price: 2000,
      amount: '12.5',
      rawAmount: '12500000000000000000',
    });
    await openDetail(Detail, POOL_ID.UNIV2);
    await openSheetFrom(DEPOSIT);

    typeInto(sheetInputs()[0], '1000');
    await settle(100);
    expect(confirmBox()!.getAttribute('aria-pressed')).toBe('false');
    expect(submitButton().disabled).toBe(true);

    click(confirmBox()!);
    await settle();
    expect(confirmBox()!.getAttribute('aria-pressed')).toBe('true');
    expect(submitButton().disabled).toBe(false);

    typeInto(sheetInputs()[0], '1001');
    await settle(100);
    expect(confirmBox()!.getAttribute('aria-pressed')).toBe('false');
    expect(submitButton().disabled).toBe(true);

    click(confirmBox()!);
    await settle();
    freezeClockAt();
    click(submitButton());
    await settle(200);
    expect(signedTxBatches()).toHaveLength(1);
  });

  test('prices within 5% need no confirmation', async () => {
    setupUniv2({ lpBalance: 0n });
    await openDetail(Detail, POOL_ID.UNIV2);
    await openSheetFrom(DEPOSIT);

    typeInto(sheetInputs()[0], '1000');
    await settle(100);
    expect(confirmBox()).toBeFalsy();
    expect(submitButton().disabled).toBe(false);
  });

  test('a position priced below its range takes only token0', async () => {
    setupUniv3({ positions: [V3_WITH_FEES] });
    await openDetail(Detail, POOL_ID.UNIV3, { holding: true });
    await openSheetFrom(DEPOSIT);

    expect(hasText(SINGLE_ASSET_TIP)).toBe(true);
    expect(sheetInputs().map((input) => input.disabled)).toEqual([false, true]);

    typeInto(sheetInputs()[0], '500');
    await settle(100);
    // Only USDC goes in, so the WETH side reads 0.
    expect(sheetInputs().map((input) => input.value)).toEqual(['500', '0']);
    expect(submitButton().disabled).toBe(false);
  });
});
