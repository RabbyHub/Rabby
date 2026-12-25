import BigNumber from 'bignumber.js';
import type { Account } from '@/background/service/preference';
import type {
  GasAccountBridgeQuote,
  RechargeChainItem,
} from '@rabby-wallet/rabby-api/dist/types';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type { GasAccountAvailableToken } from '@/ui/views/GasAccount/hooks/useDepositTokenAvailability';
import { getBridgeFromTokenAmount } from '@/ui/views/GasAccount/components/GasAccountDepositTokenForm.utils';
import {
  buildTopUpGasAccount,
  buildGasAccountBridgeTxs,
  getGasAccountDirectDepositAddress,
} from '@/ui/views/GasAccount/components/depositUtils';
import { findChainByServerID } from '@/utils/chain';
import { assertGasAccountDepositSession } from '@/utils/gasAccount';
import { createQueryKey } from '@/ui/query';

export const quoteKey = (
  payer: Pick<Account, 'address'> | undefined,
  token: GasAccountAvailableToken | undefined,
  rawAmount: string,
  amount: number
) =>
  createQueryKey(
    'gasAccountBridgeQuote',
    { address: payer?.address, chainId: token?.chain },
    { token: token?.id, rawAmount, amount }
  );

export function withdrawal(balance: number, chain: RechargeChainItem) {
  const amount = Math.min(balance, chain.withdraw_limit);
  const net = new BigNumber(amount).minus(chain.withdraw_fee);
  const valid =
    Number.isFinite(amount) &&
    Number.isFinite(chain.withdraw_fee) &&
    chain.withdraw_fee >= 0 &&
    net.gt(0) &&
    amount <= chain.l1_balance;
  return { amount, net, valid };
}

export async function submitWithdrawal({
  wallet,
  address,
  sig,
  recipient,
  balance,
  chain,
  canContinue,
}: {
  wallet: WalletControllerType;
  address: string;
  sig: string;
  recipient: string;
  balance: number;
  chain: RechargeChainItem;
  canContinue: () => boolean;
}) {
  const { amount, valid } = withdrawal(balance, chain);
  if (!valid || !recipient || !sig) throw new Error('Invalid withdrawal');
  const [current, status] = await Promise.all([
    wallet.getGasAccountSig(),
    wallet.getWalletStatus(),
  ]);
  if (
    !canContinue() ||
    !status.isBooted ||
    !status.isUnlocked ||
    current.sig !== sig ||
    current.accountId?.toLowerCase() !== address.toLowerCase()
  )
    throw new Error('GasAccount changed');
  const response = await wallet.openapi.withdrawGasAccount({
    account_id: address,
    sig,
    amount,
    user_addr: recipient,
    chain_id: chain.chain_id,
    fee: chain.withdraw_fee,
  });
  if (!response.success) throw new Error('Withdrawal failed');
}

// Use the existing background approval flow for both direct and bridged
// deposits. The terminal does not mount the popup's mini signer.
export async function submitDeposit({
  wallet,
  account,
  gasAccountId,
  token,
  amount,
  quote,
  rawAmount,
  canContinue,
}: {
  wallet: WalletControllerType;
  account: Account;
  gasAccountId?: string;
  token: GasAccountAvailableToken;
  amount: number;
  quote?: GasAccountBridgeQuote;
  rawAmount: string;
  canContinue: () => boolean;
}) {
  const chain = findChainByServerID(token.chain);
  if (
    !chain ||
    !new BigNumber(rawAmount).gt(0) ||
    !account.address ||
    token.owner_addr?.toLowerCase() !== account.address.toLowerCase()
  )
    throw new Error('Invalid deposit');
  const bridge = token.gasAccountDepositType === 'bridge';
  const to = getGasAccountDirectDepositAddress(token.chain);
  if (bridge ? !quote?.tx : !to) throw new Error('Missing deposit route');
  const txs = bridge
    ? await buildGasAccountBridgeTxs({
        wallet,
        account,
        token,
        usdValue: amount,
        quote: quote!,
        fromTokenRawAmount: rawAmount,
      })
    : [
        await buildTopUpGasAccount({
          to: to!,
          account,
          chainServerId: token.chain,
          tokenId: token.id,
          rawAmount,
        }),
      ];
  const session = await wallet.getGasAccountSig();
  if (!canContinue() || !txs.length) throw new Error('GasAccount changed');
  const expectedGasAccountId = gasAccountId ?? null;
  assertGasAccountDepositSession(session, expectedGasAccountId);
  const hashes = await wallet.submitGasAccountDepositTxs({
    account,
    txs,
    expectedGasAccountId,
    amount,
    chainServerId: token.chain,
    depositType: token.gasAccountDepositType,
    useTerminalSigning: true,
    ...(bridge && {
      tokenId: token.id,
      tokenAmount: getBridgeFromTokenAmount({
        amountValue: amount,
        tokenPrice: token.price,
      }),
    }),
  });
  const hash = hashes[hashes.length - 1];
  if (!hash) throw new Error('Missing deposit transaction');
  if (bridge)
    void wallet.updateBridgeGasAccountTx({
      address: account.address,
      chainId: chain.id,
      hash,
    });
}
