import BigNumber from 'bignumber.js';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import { HYPE_CORE_DEPOSIT_WALLET } from '@/constant/perps';
import { CHAINS_ENUM } from '@/constant';
import { findChain } from '@/utils/chain';
import { isSameAccount } from '@/utils/account';
import { validateDepositQuote } from '@/utils/deposit-bridge';
import { isSameAddress } from '@/ui/utils';
import { ellipsis } from '@/ui/utils/address';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type { Account } from './types';
import { isSelfSignAccount } from './utils';
import { isDirectDepositToken } from './fundingConstants';
import {
  estimateFundingGas,
  fundingGasLimit,
  prepareApprovals,
  buildPerpsDepositTxs,
  PreparedPerpsDeposit,
} from './funding';

export class FundingError extends Error {}

function balance(token: TokenItem, id: string, chain: string) {
  if (
    !token ||
    !isSameAddress(token.id, id) ||
    token.chain !== chain ||
    !Number.isInteger(token.decimals) ||
    token.decimals < 0 ||
    token.decimals > 255
  )
    throw new FundingError('unavailable');
  const n = token.raw_amount_hex_str
    ? new BigNumber(token.raw_amount_hex_str, 16).shiftedBy(-token.decimals)
    : new BigNumber(token.amount).decimalPlaces(
        token.decimals,
        BigNumber.ROUND_DOWN
      );
  if (!n.isFinite() || n.lt(0)) throw new FundingError('unavailable');
  return n;
}

export async function loadFunding(
  wallet: WalletControllerType,
  account: Account,
  chainId: string,
  tokenId: string
) {
  const chain = findChain({ serverId: chainId });
  if (!chain) throw new FundingError('unsupported');
  if (!isSelfSignAccount(account.type)) throw new FundingError('account');
  const revision = await wallet.getTerminalFundingRevision();
  const nativeId = chain.nativeTokenAddress;
  const native = isSameAddress(tokenId, nativeId);
  const direct = isDirectDepositToken({ chain: chainId, id: tokenId });
  const [selected, supported] = await Promise.all([
    wallet.getPerpsCurrentAccount(),
    direct ||
      wallet.openapi
        .getPerpsBridgeIsSupportToken({ chain_id: chainId, token_id: tokenId })
        .then((r) => r?.success),
  ]);
  if (selected && !isSameAccount(selected, account))
    throw new FundingError('mismatch');
  if (!supported) throw new FundingError('unsupported');
  const [token, gasToken, market, aliasName, homeBalance] = await Promise.all([
    wallet.openapi.getToken(account.address, chainId, tokenId),
    native ? null : wallet.openapi.getToken(account.address, chainId, nativeId),
    wallet.gasMarketV2({ chainId }),
    account.alianName
      ? Promise.resolve(account.alianName)
      : wallet.getAlianName?.(account.address).catch(() => undefined) ??
        Promise.resolve(undefined),
    wallet.getPerpsHomeBalance?.(account).catch(() => null) ??
      Promise.resolve(null),
  ]);
  const available = balance(token, tokenId, chainId);
  const gasBalance = balance(gasToken ?? token, nativeId, chainId);
  const price = (market.find((g) => g.level === 'normal') ?? market[0])?.price;
  if (
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    !revision ||
    (!direct && !(token.price > 0))
  )
    throw new FundingError('unavailable');
  const gas = estimateFundingGas(chain, price, 1);
  // Match the Perps modal's larger native Max buffer, independent of the fee estimate.
  const reserve = new BigNumber(
    chain.enum === CHAINS_ENUM.ETH ? 1000000 : 2000000
  )
    .times(price)
    .shiftedBy(-(chain.nativeTokenDecimals || 18));
  const max = native
    ? BigNumber.maximum(0, available.minus(reserve))
    : available;
  if (revision !== (await wallet.getTerminalFundingRevision()))
    throw new FundingError('expired');
  const perpsBalance =
    homeBalance?.kind === 'availableBalance' &&
    Number.isFinite(homeBalance.value)
      ? homeBalance.value
      : null;
  return {
    revision,
    chain,
    token,
    available,
    max,
    gasBalance,
    nativePrice: (gasToken ?? token).price,
    gas,
    price,
    native,
    direct,
    accountName: aliasName || ellipsis(account.address),
    perpsBalance,
  };
}
export type Funding = Awaited<ReturnType<typeof loadFunding>>;

export function amountIssue(f: Funding, amount: string) {
  const n = new BigNumber(amount);
  if (
    !/^\d+(\.\d*)?$/.test(amount) ||
    !n.isFinite() ||
    !n.gt(0) ||
    !n.eq(n.decimalPlaces(f.token.decimals))
  )
    return 'invalid';
  if (n.gt(f.available)) return 'insufficient';
  if (n.gt(f.max) || f.gasBalance.lt(f.gas)) return 'gas';
  if (n.times(f.direct ? 1 : f.token.price).lt(5))
    return f.direct ? 'minimumUSDC' : 'minimum';
}

function checkedGas(f: Funding, prepared: PreparedPerpsDeposit) {
  const gas = f.gas.times(prepared.txs.length);
  const spend = prepared.txs
    .reduce((sum, tx) => sum.plus(tx.value), new BigNumber(0))
    .shiftedBy(-(f.chain.nativeTokenDecimals || 18));
  if (!spend.isFinite() || spend.lt(0) || f.gasBalance.lt(spend.plus(gas)))
    throw new FundingError('gas');
  if (
    f.nativePrice > 0 &&
    gas.times(f.nativePrice).gt(fundingGasLimit(f.chain.enum))
  )
    throw new FundingError('highGas');
  const remaining = f.gasBalance.minus(spend);
  const safetyNative =
    f.nativePrice > 0
      ? new BigNumber(fundingGasLimit(f.chain.enum)).div(f.nativePrice)
      : remaining;
  const maxGasNative = BigNumber.minimum(remaining, safetyNative, gas.times(2));
  const maxGasWei = maxGasNative
    .shiftedBy(f.chain.nativeTokenDecimals || 18)
    .integerValue(BigNumber.ROUND_FLOOR)
    .toFixed(0);
  return { gas, maxGasWei };
}

export function formatDepositRoute(
  f: Pick<Funding, 'chain' | 'token' | 'direct'>,
  bridgeId?: string
) {
  const base = f.direct
    ? `${f.chain.name} ${f.token.symbol} → Perps`
    : `${f.chain.name} ${f.token.symbol} → Arbitrum USDC → Perps`;
  if (!bridgeId || f.direct) return base;
  const provider = bridgeId.charAt(0).toUpperCase() + bridgeId.slice(1);
  return `${base} (${provider})`;
}

export async function previewFundingReceive(
  wallet: WalletControllerType,
  account: Account,
  f: Funding,
  amount: string
): Promise<{ usdc: string; bridgeId?: string } | null> {
  if (amountIssue(f, amount)) return null;
  const value = new BigNumber(amount);
  if (f.direct) {
    return { usdc: value.toFixed() };
  }
  const raw = value
    .shiftedBy(f.token.decimals)
    .toFixed(0, BigNumber.ROUND_DOWN);
  const request = {
    user_addr: account.address,
    from_chain_id: f.token.chain,
    from_token_id: f.token.id,
    from_token_raw_amount: raw,
  };
  const quote = await wallet.openapi.getPerpBridgeQuote(request);
  const validation = validateDepositQuote(quote, request, 'perps_deposit');
  if (validation?.pass !== true || !(quote.to_token_amount > 0)) {
    return null;
  }
  return {
    usdc: String(quote.to_token_amount),
    bridgeId: quote.bridge_id,
  };
}

export async function reviewFunding(
  wallet: WalletControllerType,
  account: Account,
  f: Funding,
  amount: string
) {
  const issue = amountIssue(f, amount);
  if (issue) throw new FundingError(issue);
  const expires = Date.now() + 30000;
  const prepared = await buildPerpsDepositTxs(
    wallet,
    account,
    f.token,
    amount,
    f.native && f.max.eq(amount) ? { gasPrice: f.price } : undefined
  );
  const { gas, maxGasWei } = checkedGas(f, prepared);
  if (
    (await wallet.getTerminalFundingRevision()) !== f.revision ||
    Date.now() >= expires
  )
    throw new FundingError('expired');
  return {
    prepared,
    amount,
    gas,
    maxGasWei,
    decimals: f.token.decimals,
    revision: f.revision,
    expires,
  };
}
export type FundingReview = Awaited<ReturnType<typeof reviewFunding>>;

export async function recheckFunding(
  wallet: WalletControllerType,
  account: Account,
  review: FundingReview
) {
  const { prepared, amount, expires, revision } = review;
  if (
    Date.now() >= expires ||
    !isSameAddress(account.address, prepared.accountAddress)
  )
    throw new FundingError('expired');
  const f = await loadFunding(
    wallet,
    account,
    prepared.tokenChain,
    prepared.tokenId
  );
  if (f.revision !== revision || review.decimals !== f.token.decimals)
    throw new FundingError('expired');
  const issue = amountIssue(f, amount);
  if (issue) throw new FundingError(issue);
  checkedGas(f, prepared);
  const spender = prepared.isHyper
    ? HYPE_CORE_DEPOSIT_WALLET
    : prepared.quote?.approve_contract_id;
  if (spender && !f.native) {
    const approvals = await prepareApprovals(
      wallet,
      account,
      f.token,
      spender,
      new BigNumber(amount).shiftedBy(f.token.decimals).toFixed(0),
      f.chain.id
    );
    if (
      approvals.length !== prepared.txs.length - 1 ||
      approvals.some(
        (tx, i) =>
          tx.data !== prepared.txs[i].data ||
          !isSameAddress(tx.to, prepared.txs[i].to)
      )
    )
      throw new FundingError('expired');
  }
  if (
    Date.now() >= expires ||
    revision !== (await wallet.getTerminalFundingRevision())
  )
    throw new FundingError('expired');
}
