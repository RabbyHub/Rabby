/* eslint-disable @typescript-eslint/no-var-requires -- jest.mock factories load the shared harness */
import { useAccountStore } from '@/ui/state/account';

import {
  ACCOUNT,
  USER,
  pendingRecord,
  setAllowance,
  signedTxBatches,
  signer,
  storedPendingActions,
  wallet,
} from './harness/env';
import {
  DEPOSIT,
  PENDING,
  SUBMIT_FAILED,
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
import { ADDR, POOL_ID, setupSpUsdt, setupSusds } from './harness/scenarios';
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

const E18 = 10n ** 18n;
const usds = (whole: number) => (BigInt(whole) * E18).toString();

const approveCalls = () =>
  wallet.approveToken.mock.calls.map((call: any[]) => ({
    chain: call[0],
    token: call[1],
    spender: call[2],
    amount: String(call[3]),
    buildOnly: call[7],
    account: call[8]?.address,
  }));

const depositFlow = async (poolId: string, amount: string) => {
  await openDetail(Detail, poolId);
  await openSheetFrom(DEPOSIT);
  typeInto(sheetInputs()[0], amount);
  await submitSheet(DEPOSIT);
};

const withdrawFlow = async (preset?: string) => {
  await openDetail(Detail, POOL_ID.SUSDS, { holding: true });
  await openSheetFrom(WITHDRAW);
  if (preset) {
    await clickSheetButton(preset);
    await settle(100);
  }
  const preview = textOf(openSheet());
  await submitSheet(WITHDRAW);
  return preview;
};

describe('Staking detail: ERC4626 vault transactions', () => {
  setupPageTest();

  test('deposit with enough allowance signs only the deposit', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, usds(500));

    await depositFlow(POOL_ID.SUSDS, '100');

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [ethTx(USER, ADDR.SUSDS_VAULT, ['deposit', [usds(100), USER]])],
    ]);
    expect(wallet.getERC20Allowance).toHaveBeenCalledWith(
      'eth',
      ADDR.USDS,
      ADDR.SUSDS_VAULT
    );
    expect(wallet.approveToken).not.toHaveBeenCalled();
    expect(storedPendingActions(POOL_ID.SUSDS).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'deposit',
        status: 'pending',
        poolId: POOL_ID.SUSDS,
        poolType: 'erc4626',
      },
    ]);
    expect(hasText(PENDING)).toBe(true);
    expect(hasText('page.staking.tabs.portfolio')).toBe(true);
  });

  test('deposit with a short allowance approves the exact amount first', async () => {
    setupSusds({ shares: 0n });
    setAllowance(ADDR.USDS, ADDR.SUSDS_VAULT, usds(99));

    await depositFlow(POOL_ID.SUSDS, '100');

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDS, ['approve', [ADDR.SUSDS_VAULT, usds(100)]]),
        ethTx(USER, ADDR.SUSDS_VAULT, ['deposit', [usds(100), USER]]),
      ],
    ]);
    expect(approveCalls()).toEqual([
      {
        chain: 'eth',
        token: ADDR.USDS,
        spender: ADDR.SUSDS_VAULT,
        amount: usds(100),
        buildOnly: true,
        account: USER,
      },
    ]);
    // The deposit, not the approval, is the action the page tracks.
    expect(storedPendingActions(POOL_ID.SUSDS).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'deposit',
        status: 'pending',
        poolId: POOL_ID.SUSDS,
        poolType: 'erc4626',
      },
    ]);
  });

  test('withdraw at 50% redeems half of maxRedeem', async () => {
    setupSusds();

    const preview = await withdrawFlow('50%');

    expect(preview).toContain('525.061728 USDS');
    expect(preview).toContain('$525.05');
    expect(signedTxBatches().map(describeTxs)).toEqual([
      [ethTx(USER, ADDR.SUSDS_VAULT, ['redeem', [usds(500), USER, USER]])],
    ]);
    expect(wallet.approveToken).not.toHaveBeenCalled();
    expect(storedPendingActions(POOL_ID.SUSDS).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'withdraw',
        status: 'pending',
        poolId: POOL_ID.SUSDS,
        poolType: 'erc4626',
      },
    ]);
    expect(hasText(PENDING)).toBe(true);
  });

  test('withdraw defaults to 100% and redeems every share', async () => {
    setupSusds();

    const preview = await withdrawFlow();

    expect(preview).toContain('1,050.123457 USDS');
    expect(preview).toContain('$1,050.10');
    expect(signedTxBatches().map(describeTxs)).toEqual([
      [ethTx(USER, ADDR.SUSDS_VAULT, ['redeem', [usds(1000), USER, USER]])],
    ]);
    expect(storedPendingActions(POOL_ID.SUSDS).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'withdraw',
        status: 'pending',
        poolId: POOL_ID.SUSDS,
        poolType: 'erc4626',
      },
    ]);
  });

  test('USDT on eth with a nonzero short allowance resets it to zero first', async () => {
    setupSpUsdt();
    setAllowance(ADDR.USDT, ADDR.SPUSDT_VAULT, '50000000');

    await depositFlow(POOL_ID.SPUSDT, '100');

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDT, ['approve', [ADDR.SPUSDT_VAULT, '0']]),
        ethTx(USER, ADDR.USDT, ['approve', [ADDR.SPUSDT_VAULT, '100000000']]),
        // spUSDT deposits carry the Spark referral code.
        ethTx(USER, ADDR.SPUSDT_VAULT, ['deposit', ['100000000', USER, 214]]),
      ],
    ]);
    expect(approveCalls().map((call) => call.amount)).toEqual([
      '0',
      '100000000',
    ]);
    expect(storedPendingActions(POOL_ID.SPUSDT).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'deposit',
        status: 'pending',
        poolId: POOL_ID.SPUSDT,
        poolType: 'erc4626',
      },
    ]);
  });

  test('USDT with a zero allowance skips the zero reset', async () => {
    setupSpUsdt();
    setAllowance(ADDR.USDT, ADDR.SPUSDT_VAULT, '0');

    await depositFlow(POOL_ID.SPUSDT, '100');

    expect(signedTxBatches().map(describeTxs)).toEqual([
      [
        ethTx(USER, ADDR.USDT, ['approve', [ADDR.SPUSDT_VAULT, '100000000']]),
        ethTx(USER, ADDR.SPUSDT_VAULT, ['deposit', ['100000000', USER, 214]]),
      ],
    ]);
  });
});

describe('Staking detail: signing outcomes', () => {
  setupPageTest();

  test('cancelling in MiniSign records nothing and shows no error', async () => {
    setupSusds({ shares: 0n });
    signer.openUI.mockRejectedValue('User cancelled');

    await depositFlow(POOL_ID.SUSDS, '100');

    expect(signer.openUI).toHaveBeenCalledTimes(1);
    expect(wallet.sendRequest).not.toHaveBeenCalled();
    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
    expect(hasText(SUBMIT_FAILED)).toBe(false);
    expect(hasText(PENDING)).toBe(false);
    // The sheet stays open with the amount kept.
    expect(sheetInputs()[0]?.value).toBe('100');
  });

  test('a MiniSign failure falls back to full signing, and a failure there shows an error', async () => {
    setupSusds({ shares: 0n });
    signer.openUI.mockRejectedValue(new Error('simulation failed'));
    wallet.sendRequest.mockRejectedValue(new Error('rejected'));

    await depositFlow(POOL_ID.SUSDS, '100');

    expect(signer.openUI).toHaveBeenCalledTimes(1);
    // Full signing stops at the first tx that fails.
    expect(wallet.sendRequest).toHaveBeenCalledTimes(1);
    expect(describeTxs(wallet.sendRequest.mock.calls[0][0].params)).toEqual([
      ethTx(USER, ADDR.USDS, ['approve', [ADDR.SUSDS_VAULT, usds(100)]]),
    ]);
    expect(storedPendingActions(POOL_ID.SUSDS)).toEqual([]);
    expect(
      hasText(`${SUBMIT_FAILED}${JSON.stringify({ action: DEPOSIT })}`)
    ).toBe(true);
    expect(hasText(PENDING)).toBe(false);
  });

  test('a MiniSign failure falls back to full signing of every tx', async () => {
    setupSusds({ shares: 0n });
    signer.openUI.mockRejectedValue(new Error('simulation failed'));

    await depositFlow(POOL_ID.SUSDS, '100');

    expect(
      wallet.sendRequest.mock.calls.map(([request]: any[]) => ({
        ...request,
        params: describeTxs(request.params),
      }))
    ).toEqual(
      [
        ethTx(USER, ADDR.USDS, ['approve', [ADDR.SUSDS_VAULT, usds(100)]]),
        ethTx(USER, ADDR.SUSDS_VAULT, ['deposit', [usds(100), USER]]),
      ].map((tx) => ({
        method: 'eth_sendTransaction',
        params: [tx],
        $ctx: {
          ga: { category: 'Staking', source: 'Staking', trigger: DEPOSIT },
        },
      }))
    );
    expect(storedPendingActions(POOL_ID.SUSDS).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'deposit',
        status: 'pending',
        poolId: POOL_ID.SUSDS,
        poolType: 'erc4626',
      },
    ]);
    expect(hasText(SUBMIT_FAILED)).toBe(false);
  });

  test('an account without direct signing goes straight to full signing', async () => {
    setupSusds({ shares: 0n });
    useAccountStore.setState({
      currentAccount: {
        ...ACCOUNT,
        type: 'WalletConnect',
        brandName: 'WalletConnect',
      } as any,
    });

    await depositFlow(POOL_ID.SUSDS, '100');

    expect(signer.openUI).not.toHaveBeenCalled();
    expect(
      wallet.sendRequest.mock.calls.map(([request]: any[]) =>
        describeTxs(request.params)
      )
    ).toEqual([
      [ethTx(USER, ADDR.USDS, ['approve', [ADDR.SUSDS_VAULT, usds(100)]])],
      [ethTx(USER, ADDR.SUSDS_VAULT, ['deposit', [usds(100), USER]])],
    ]);
    expect(storedPendingActions(POOL_ID.SUSDS).map(pendingRecord)).toEqual([
      {
        hash: lastIssuedHash(),
        action: 'deposit',
        status: 'pending',
        poolId: POOL_ID.SUSDS,
        poolType: 'erc4626',
      },
    ]);
  });
});
