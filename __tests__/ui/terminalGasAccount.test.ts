import { createQueryClient } from '@/ui/query';
import {
  quoteKey,
  withdrawal,
  submitWithdrawal,
  submitDeposit,
} from '@/ui/terminal/pages/More/GasAccount/transactions';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type { GasAccountAvailableToken } from '@/ui/views/GasAccount/hooks/useDepositTokenAvailability';
import type { GasAccountBridgeQuote } from '@rabby-wallet/rabby-api/dist/types';
import {
  buildTopUpGasAccount,
  buildGasAccountBridgeTxs,
} from '@/ui/views/GasAccount/components/depositUtils';

jest.mock('@/utils/chain', () => ({
  findChainByServerID: () => ({ id: 8453 }),
}));
jest.mock('@/ui/utils', () => ({}));
jest.mock('@/utils/account', () => ({}));
jest.mock('@/ui/views/GasAccount/components/depositUtils', () => ({
  getGasAccountDirectDepositAddress: () => 'deposit',
  buildTopUpGasAccount: jest.fn(async ({ rawAmount }) => ({ rawAmount })),
  buildGasAccountBridgeTxs: jest.fn(async () => ['approval', 'bridge']),
}));

const account = { address: '0xAbC', brandName: 'Test', type: 'test' };
const gasAccountId = '0xDef';
const token = {
  owner_addr: '0xabc',
  id: 'usdc',
  chain: 'base',
  gasAccountDepositType: 'direct',
  price: 1,
} as GasAccountAvailableToken;
const network = {
  chain_id: 'base',
  withdraw_limit: 8.5,
  withdraw_fee: 0.05,
  l1_balance: 100,
};

test('withdrawal is capped by both balances and subtracts the network fee exactly', () => {
  const result = withdrawal(10, network);
  expect(result.valid).toBe(true);
  expect(result.amount).toBe(8.5);
  expect(result.net.toFixed()).toBe('8.45');
  expect(withdrawal(5, network).amount).toBe(5);
  expect(withdrawal(0, { ...network, withdraw_fee: 0 }).valid).toBe(false);
  expect(withdrawal(0.05, network).valid).toBe(false);
  expect(withdrawal(10, { ...network, l1_balance: 7 }).valid).toBe(false);
  expect(withdrawal(10, { ...network, withdraw_limit: 0 }).valid).toBe(false);
  expect(withdrawal(10, { ...network, withdraw_fee: NaN }).valid).toBe(false);
});

test('withdrawal checks the live wallet and session before sending the displayed amount and fee', async () => {
  const withdrawGasAccount = jest.fn().mockResolvedValue({ success: true });
  const getGasAccountSig = jest
    .fn()
    .mockResolvedValue({ accountId: '0xabc', sig: 'test' });
  const getWalletStatus = jest
    .fn()
    .mockResolvedValue({ isBooted: true, isUnlocked: true });
  const params = {
    wallet: ({
      getGasAccountSig,
      getWalletStatus,
      openapi: { withdrawGasAccount },
    } as unknown) as WalletControllerType,
    address: account.address,
    sig: 'test',
    balance: 10,
    recipient: '0xdef',
    chain: network,
    canContinue: () => true,
  };
  getWalletStatus.mockResolvedValueOnce({ isBooted: true, isUnlocked: false });
  await expect(submitWithdrawal(params)).rejects.toThrow();
  getGasAccountSig.mockResolvedValueOnce({ accountId: '0xdef', sig: 'test' });
  await expect(submitWithdrawal(params)).rejects.toThrow();
  getGasAccountSig.mockResolvedValueOnce({ accountId: '0xabc', sig: 'new' });
  await expect(submitWithdrawal(params)).rejects.toThrow();
  await expect(
    submitWithdrawal({ ...params, canContinue: () => false })
  ).rejects.toThrow();
  expect(withdrawGasAccount).not.toHaveBeenCalled();
  await submitWithdrawal(params);
  expect(withdrawGasAccount).toHaveBeenCalledWith({
    account_id: account.address,
    sig: 'test',
    amount: 8.5,
    user_addr: '0xdef',
    chain_id: 'base',
    fee: 0.05,
  });
});

test('a quote cannot be reused for another account, chain, token or amount', () => {
  const client = createQueryClient();
  const key = quoteKey(account, token, '5000000', 5);
  client.setQueryData(key, 'quote');
  expect(
    client.getQueryData(quoteKey({ address: '0xabc' }, token, '5000000', 5))
  ).toBe('quote');
  for (const other of [
    quoteKey({ address: '0xdef' }, token, '5000000', 5),
    quoteKey(account, { ...token, chain: 'eth' }, '5000000', 5),
    quoteKey(account, { ...token, id: 'usdt' }, '5000000', 5),
    quoteKey(account, token, '4900000', 5),
    quoteKey(account, token, '5000000', 10),
  ])
    expect(client.getQueryData(other)).toBeUndefined();
  client.clear();
});

function setup() {
  const wallet = {
    getGasAccountSig: jest
      .fn()
      .mockResolvedValue({ accountId: '0xdef', sig: 'test' }),
    submitGasAccountDepositTxs: jest.fn().mockResolvedValue(['hash']),
    updateBridgeGasAccountTx: jest.fn(),
  };
  return {
    wallet,
    params: {
      account,
      gasAccountId,
      token,
      amount: 5,
      rawAmount: '5000000',
      canContinue: () => true,
      wallet: (wallet as unknown) as WalletControllerType,
    },
  };
}

test('direct deposit signs with the token owner and credits the separate Gas Account', async () => {
  const { wallet, params } = setup();
  await submitDeposit(params);
  expect(buildTopUpGasAccount).toHaveBeenCalledWith(
    expect.objectContaining({ account, to: 'deposit' })
  );
  expect(wallet.submitGasAccountDepositTxs).toHaveBeenCalledWith({
    account,
    expectedGasAccountId: gasAccountId,
    amount: 5,
    chainServerId: 'base',
    depositType: 'direct',
    useTerminalSigning: true,
    txs: [{ rawAmount: '5000000' }],
  });
});

test('a closed form, a changed account or a missing quote must stop before approval', async () => {
  const { wallet, params } = setup();
  await expect(
    submitDeposit({ ...params, canContinue: () => false })
  ).rejects.toThrow();
  await expect(
    submitDeposit({
      ...params,
      token: { ...token, gasAccountDepositType: 'bridge' },
    })
  ).rejects.toThrow();
  wallet.getGasAccountSig.mockResolvedValue({
    accountId: account.address,
    sig: 'switched',
  });
  await expect(submitDeposit(params)).rejects.toThrow();
  expect(wallet.submitGasAccountDepositTxs).not.toHaveBeenCalled();
});

test('missing login or mismatched token ownership cannot silently move funds to a different wallet', async () => {
  const { wallet, params } = setup();
  for (const owner_addr of ['', gasAccountId]) {
    await expect(
      submitDeposit({ ...params, token: { ...token, owner_addr } })
    ).rejects.toThrow();
  }
  wallet.getGasAccountSig.mockResolvedValue({});
  await expect(submitDeposit(params)).rejects.toThrow();
  wallet.getGasAccountSig.mockResolvedValue({ accountId: gasAccountId });
  await expect(submitDeposit(params)).rejects.toThrow();
  expect(wallet.submitGasAccountDepositTxs).not.toHaveBeenCalled();
});

test('only a first deposit with no active Gas Account lets the payer establish a session', async () => {
  const { wallet, params } = setup();
  const first = { ...params, gasAccountId: undefined };
  await expect(submitDeposit(first)).rejects.toThrow();
  wallet.getGasAccountSig.mockResolvedValue({});
  await submitDeposit(first);
  expect(wallet.submitGasAccountDepositTxs).toHaveBeenCalledTimes(1);
  expect(wallet.submitGasAccountDepositTxs).toHaveBeenCalledWith(
    expect.objectContaining({ account, expectedGasAccountId: null })
  );
});

test('the same wallet may still pay its own Gas Account', async () => {
  const { wallet, params } = setup();
  wallet.getGasAccountSig.mockResolvedValue({
    accountId: account.address,
    sig: 'test',
  });
  await submitDeposit({ ...params, gasAccountId: account.address });
  expect(wallet.submitGasAccountDepositTxs).toHaveBeenCalledWith(
    expect.objectContaining({ account, expectedGasAccountId: account.address })
  );
});

test('bridge top-up preserves transaction order and tracks the final hash', async () => {
  const { wallet, params } = setup();
  wallet.submitGasAccountDepositTxs.mockResolvedValue([
    'approvalHash',
    'bridgeHash',
  ]);
  await submitDeposit({
    ...params,
    token: { ...token, gasAccountDepositType: 'bridge', price: 2 },
    quote: { tx: {} } as GasAccountBridgeQuote,
  });
  expect(buildGasAccountBridgeTxs).toHaveBeenCalledWith(
    expect.objectContaining({ account })
  );
  expect(wallet.submitGasAccountDepositTxs).toHaveBeenCalledWith(
    expect.objectContaining({
      account,
      expectedGasAccountId: gasAccountId,
      depositType: 'bridge',
      txs: ['approval', 'bridge'],
      tokenId: 'usdc',
      tokenAmount: 2.5,
    })
  );
  expect(wallet.updateBridgeGasAccountTx).toHaveBeenCalledWith({
    address: account.address,
    chainId: 8453,
    hash: 'bridgeHash',
  });
});
