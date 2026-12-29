/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { env } from './harness/env';
import { DEPOSIT, WITHDRAW, openDetail, openSheetFrom } from './harness/flows';
import {
  click,
  loadPages,
  openSheet,
  settle,
  setupPageTest,
  waitFor,
} from './harness/render';
import {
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

/** Chain reads made while the sheet behind `button` opens and loads. */
const sheetReads = async (button: string) => {
  env.chain.resetCounts();
  await openSheetFrom(button);
  const reads = env.chain.readCount();
  click(openSheet()!.querySelector('button[aria-label="global.back"]')!);
  await waitFor(() => !openSheet(), { what: 'sheet closed' });
  await settle(100);
  return reads;
};

// Upper bounds on what an action sheet reads when it opens: fewer is
// welcome, more is a regression. A pool's contracts are resolved once, so a
// second open reads only the pool's state.
describe('Staking action sheets: chain reads', () => {
  setupPageTest();

  test('Uniswap V2 deposit sheet', async () => {
    setupUniv2({ lpBalance: 0n });
    await openDetail(Detail, POOL_ID.UNIV2);
    // Pair lookup and token order, then reserves, supply and LP balance.
    expect(await sheetReads(DEPOSIT)).toBeLessThanOrEqual(7);
    expect(await sheetReads(DEPOSIT)).toBeLessThanOrEqual(3);
  });

  test('Uniswap V3 deposit sheet', async () => {
    setupUniv3({ positions: [] });
    await openDetail(Detail, POOL_ID.UNIV3);
    // Pool lookup, tokens, fee and tick spacing, then slot0.
    expect(await sheetReads(DEPOSIT)).toBeLessThanOrEqual(7);
    expect(await sheetReads(DEPOSIT)).toBeLessThanOrEqual(1);
  });

  test('ERC4626 withdraw sheet', async () => {
    setupSusds();
    await openDetail(Detail, POOL_ID.SUSDS, { holding: true });
    // maxRedeem, then previewRedeem of those shares.
    expect(await sheetReads(WITHDRAW)).toBeLessThanOrEqual(2);
    expect(await sheetReads(WITHDRAW)).toBeLessThanOrEqual(2);
  });
});
