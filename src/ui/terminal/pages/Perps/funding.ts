import BigNumber from 'bignumber.js';
import type {
  PerpBridgeQuote,
  TokenItem,
} from '@rabby-wallet/rabby-api/dist/types';
import { CHAINS_ENUM, ETH_USDT_CONTRACT } from '@/constant';
import {
  ARB_USDC_TOKEN_ID,
  ARB_USDC_TOKEN_SERVER_CHAIN,
  HYPE_USDC_TOKEN_ID,
  HYPE_USDC_TOKEN_SERVER_CHAIN,
  HYPE_CORE_DEPOSIT_WALLET,
  PERPS_SEND_ARB_USDC_ADDRESS,
} from '@/constant/perps';
import { findChain } from '@/utils/chain';
import { validateDepositQuote } from '@/utils/deposit-bridge';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import type { Account } from './types';
import {
  encodeErc20ApproveData,
  encodeErc20TransferData,
  encodeHypeCoreDepositData,
} from './utils';
import { isSameAddress } from '@/ui/utils';
export type DepositToken = Pick<
  TokenItem,
  'chain' | 'id' | 'decimals' | 'price'
>;
type DepositTx = {
  from: string;
  to: string;
  chainId: number;
  value: string;
  data: string;
  gasPrice?: string;
};

export type PreparedPerpsDeposit = {
  txs: DepositTx[];
  usdc: string;
  quote?: PerpBridgeQuote;
  isHyper: boolean;
  fromAmount?: number;
  duration?: number;
  bridgeId?: string;
  tokenChain: string;
  tokenId: string;
  accountAddress: string;
};

export const fundingGasLimit = (chain: CHAINS_ENUM) =>
  chain === CHAINS_ENUM.ETH ? 15 : 5;

export function positiveAmount(amount: string, decimals?: number) {
  const n = new BigNumber(amount);
  if (
    !n.isFinite() ||
    !n.gt(0) ||
    (decimals !== undefined && !n.eq(n.decimalPlaces(decimals)))
  ) {
    throw new Error('Invalid token amount');
  }
  return n;
}

// Amounts here are in human units of the selected token, never floating-point raw units.
export async function buildPerpsDepositTxs(
  wallet: WalletControllerType,
  account: Account,
  token: DepositToken,
  amount: string,
  options?: { gasPrice?: number }
): Promise<PreparedPerpsDeposit> {
  const chain = findChain({ serverId: token.chain });
  if (!chain) throw new Error('Unsupported deposit chain');
  const from = account.address;
  const chainId = chain.id;
  const value = positiveAmount(amount, token.decimals);
  const raw = value.shiftedBy(token.decimals).toFixed(0, BigNumber.ROUND_DOWN);
  const txs: DepositTx[] = [];
  const add = (
    to: string,
    data: string,
    nativeValue = '0x0',
    gasPrice?: number
  ) =>
    txs.push({
      from,
      chainId,
      to,
      data,
      value: nativeValue === '' || nativeValue === '0x' ? '0x0' : nativeValue,
      ...(gasPrice && gasPrice > 0
        ? { gasPrice: '0x' + new BigNumber(gasPrice).toString(16) }
        : {}),
    });
  const approve = async (spender: string) => {
    txs.push(
      ...(await prepareApprovals(wallet, account, token, spender, raw, chainId))
    );
  };
  const arbitrum =
    token.chain === ARB_USDC_TOKEN_SERVER_CHAIN &&
    isSameAddress(token.id, ARB_USDC_TOKEN_ID);
  const hyper =
    token.chain === HYPE_USDC_TOKEN_SERVER_CHAIN &&
    isSameAddress(token.id, HYPE_USDC_TOKEN_ID);
  if (arbitrum || hyper) {
    if (token.decimals !== 6 || value.lt(5))
      throw new Error('Minimum deposit is 5 USDC');
    if (arbitrum) {
      add(
        ARB_USDC_TOKEN_ID,
        encodeErc20TransferData(PERPS_SEND_ARB_USDC_ADDRESS, raw)
      );
    } else {
      await approve(HYPE_CORE_DEPOSIT_WALLET);
      add(HYPE_CORE_DEPOSIT_WALLET, encodeHypeCoreDepositData(raw));
    }
    return {
      txs,
      usdc: value.toFixed(),
      isHyper: hyper,
      duration: 60,
      tokenChain: token.chain,
      tokenId: token.id,
      accountAddress: from,
    };
  }
  if (!value.times(token.price).gte(5))
    throw new Error('Minimum deposit is $5');
  const request = {
    user_addr: from,
    from_chain_id: token.chain,
    from_token_id: token.id,
    from_token_raw_amount: raw,
  };
  const quote = await wallet.openapi.getPerpBridgeQuote(request);
  const validation = validateDepositQuote(quote, request, 'perps_deposit');
  const tx = quote.tx;
  if (
    validation?.pass !== true ||
    !tx ||
    !isSameAddress(tx.from, from) ||
    Number(tx.chainId) !== chainId ||
    !(quote.to_token_amount > 0)
  )
    throw new Error('Invalid Perps bridge quote');
  if (!isSameAddress(token.id, chain.nativeTokenAddress))
    await approve(quote.approve_contract_id);
  add(tx.to, tx.data, tx.value, options?.gasPrice);
  return {
    txs,
    usdc: String(quote.to_token_amount),
    quote,
    isHyper: false,
    fromAmount: value.toNumber(),
    duration: quote.duration,
    bridgeId: quote.bridge_id,
    tokenChain: token.chain,
    tokenId: token.id,
    accountAddress: from,
  };
}

/**
 * Funding-specific gas USD guard (mirrors Desktop `checkGasFeeTooHigh`
 * thresholds: $15 on Ethereum mainnet, $5 on other chains) when a live
 * native token price and gas market estimate are available.
 */
export async function assertFundingGasWithinLimit(
  wallet: WalletControllerType,
  token: DepositToken,
  txCount: number
) {
  const chain = findChain({ serverId: token.chain });
  if (!chain || typeof wallet.gasMarketV2 !== 'function') return;
  const isNative =
    !!chain.nativeTokenAddress &&
    isSameAddress(token.id, chain.nativeTokenAddress);
  const nativePrice = isNative ? token.price : 0;
  if (!(nativePrice > 0)) return;
  const gasList = await wallet
    .gasMarketV2({ chainId: token.chain })
    .catch(() => []);
  const normal = gasList?.find((g) => g.level === 'normal') ?? gasList?.[0];
  const priceWei = normal?.price || 0;
  if (!(priceWei > 0)) return;
  const gasUsd = estimateFundingGas(chain, priceWei, txCount).times(
    nativePrice
  );
  const limit = fundingGasLimit(chain.enum);
  if (gasUsd.gt(limit)) {
    throw new Error(
      `Estimated gas fee ($${gasUsd.toFixed(
        2
      )}) exceeds the $${limit} safety limit`
    );
  }
}

export async function submitPerpsFunding(
  wallet: WalletControllerType,
  account: Account,
  prepared: PreparedPerpsDeposit,
  assetContext?: { revision: string; expires: number; maxGasWei?: string }
) {
  if (!isSameAddress(account.address, prepared.accountAddress))
    throw new Error('Deposit account changed');
  const hashes = await wallet.submitPerpsDepositTxs({
    account,
    txs: prepared.txs,
    useTerminalSigning: true,
    ...(assetContext && { assetContext }),
  });
  if (
    !Array.isArray(hashes) ||
    hashes.length !== prepared.txs.length ||
    !hashes.every((h) => typeof h === 'string' && h.length > 0)
  )
    throw new Error('Missing Perps deposit receipt');
  const lastHash = hashes[hashes.length - 1];
  const { quote, fromAmount } = prepared;
  if (quote?.tx && lastHash && fromAmount !== undefined) {
    const historyTx: typeof quote.tx & { order_data?: unknown } = {
      ...quote.tx,
    };
    delete historyTx.order_data;
    void Promise.resolve()
      .then(() =>
        wallet.openapi.postPerpBridgeHistory({
          from_chain_id: prepared.tokenChain,
          from_token_id: prepared.tokenId,
          from_token_amount: fromAmount,
          to_token_amount: quote.to_token_amount,
          tx_id: lastHash,
          tx: historyTx,
        })
      )
      .catch(() => undefined);
  }

  return hashes;
}

export async function prepareApprovals(
  wallet: WalletControllerType,
  account: Account,
  token: DepositToken,
  spender: string,
  raw: string,
  chainId: number
) {
  const txs: DepositTx[] = [];
  const add = (to: string, data: string) =>
    txs.push({ chainId, from: account.address, to, data, value: '0x0' });
  const allowance = new BigNumber(
    await wallet.getERC20Allowance(token.chain, token.id, spender, account)
  );
  if (!allowance.isFinite() || allowance.lt(0))
    throw new Error('Invalid token allowance');
  if (allowance.gte(raw)) return txs;
  if (
    chainId === 1 &&
    isSameAddress(token.id, ETH_USDT_CONTRACT) &&
    allowance.gt(0)
  )
    add(token.id, encodeErc20ApproveData(spender, 0));
  add(token.id, encodeErc20ApproveData(spender, raw));
  return txs;
}

export function estimateFundingGas(
  chain: NonNullable<ReturnType<typeof findChain>>,
  priceWei: number,
  txCount: number
) {
  return new BigNumber(chain.enum === CHAINS_ENUM.ETH ? 300000 : 500000)
    .times(txCount)
    .times(priceWei)
    .shiftedBy(-(chain.nativeTokenDecimals || 18));
}
