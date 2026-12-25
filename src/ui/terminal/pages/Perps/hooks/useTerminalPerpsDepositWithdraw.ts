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
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
  HYPE_SEND_ASSET_TOKEN_MAP,
  PERPS_SEND_ARB_USDC_ADDRESS,
  HYPE_CORE_TO_EVM_GAS,
  HYPE_GAS_RESERVE_BUFFER,
  HYPE_GAS_FEE_IN_HYPE,
} from '@/constant/perps';
import { findChain } from '@/utils/chain';
import { validateDepositQuote } from '@/utils/deposit-bridge';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { useWallet, isSameAddress } from '@/ui/utils';
import type { WalletControllerType } from '@/ui/utils/WalletContext';
import { useTerminalPerpsStore as store } from '../store';
import { assertCurrentSDK, signPreparedAction } from '../sdk';
import type { Account } from '../types';
import {
  encodeErc20ApproveData,
  encodeErc20TransferData,
  encodeHypeCoreDepositData,
} from '../utils';
import {
  assertExchangeResult,
  getTradingSession,
} from './useTerminalPerpsState';

type DepositToken = Pick<TokenItem, 'chain' | 'id' | 'decimals' | 'price'>;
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

const ETH_GAS_USD_LIMIT = 15;
const OTHER_GAS_USD_LIMIT = 5;

function positiveAmount(amount: string, decimals?: number) {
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
      value: nativeValue,
      ...(gasPrice && gasPrice > 0
        ? { gasPrice: '0x' + new BigNumber(gasPrice).toString(16) }
        : {}),
    });
  const approve = async (spender: string) => {
    const allowance = new BigNumber(
      await wallet.getERC20Allowance(token.chain, token.id, spender, account)
    );
    if (!allowance.isFinite() || allowance.lt(0))
      throw new Error('Invalid token allowance');
    if (allowance.gte(raw)) return;
    if (
      chainId === 1 &&
      isSameAddress(token.id, ETH_USDT_CONTRACT) &&
      allowance.gt(0)
    )
      add(token.id, encodeErc20ApproveData(spender, 0));
    add(token.id, encodeErc20ApproveData(spender, raw));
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
  if (token.id !== chain.nativeTokenAddress)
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
async function assertFundingGasWithinLimit(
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
  const estGasUnits =
    (chain.enum === CHAINS_ENUM.ETH ? 300_000 : 500_000) * Math.max(1, txCount);
  const decimals = chain.nativeTokenDecimals || 18;
  const gasUsd = new BigNumber(estGasUnits)
    .times(priceWei)
    .shiftedBy(-decimals)
    .times(nativePrice);
  const limit =
    chain.enum === CHAINS_ENUM.ETH ? ETH_GAS_USD_LIMIT : OTHER_GAS_USD_LIMIT;
  if (gasUsd.gt(limit)) {
    throw new Error(
      `Estimated gas fee ($${gasUsd.toFixed(
        2
      )}) exceeds the $${limit} safety limit`
    );
  }
}

export function useTerminalPerpsDepositWithdraw() {
  const wallet = useWallet();

  const submitPreparedDeposit = async (
    prepared: PreparedPerpsDeposit,
    tokenForGasGuard?: DepositToken
  ) => {
    const { account, sdk } = getTradingSession();
    if (!isSameAddress(account.address, prepared.accountAddress)) {
      throw new Error('Account changed. Please refresh the deposit quote.');
    }
    if (tokenForGasGuard) {
      await assertFundingGasWithinLimit(
        wallet,
        tokenForGasGuard,
        prepared.txs.length
      );
      assertCurrentSDK(sdk);
    }
    const time = Date.now() - 1000;
    const hashes = await wallet.submitPerpsDepositTxs({
      account,
      txs: prepared.txs,
      useTerminalSigning: true,
    });
    assertCurrentSDK(sdk);
    const lastHash = hashes[hashes.length - 1];
    store.getState().addLocalLoadingHistory([
      {
        type: prepared.quote || prepared.isHyper ? 'receive' : 'deposit',
        status: 'pending',
        time,
        hash: lastHash || '',
        usdValue: prepared.usdc,
      },
    ]);
    if (prepared.quote?.tx && lastHash && prepared.fromAmount !== undefined) {
      const historyTx: typeof prepared.quote.tx & { order_data?: unknown } = {
        ...prepared.quote.tx,
      };
      delete historyTx.order_data;
      void wallet.openapi
        .postPerpBridgeHistory({
          from_chain_id: prepared.tokenChain,
          from_token_id: prepared.tokenId,
          from_token_amount: prepared.fromAmount,
          to_token_amount: prepared.quote.to_token_amount,
          tx_id: lastHash,
          tx: historyTx,
        })
        .catch(() => undefined);
    }
    return hashes;
  };

  const deposit = async (
    token: DepositToken,
    amount: string,
    options?: { gasPrice?: number }
  ) => {
    const { account, sdk } = getTradingSession();
    const prepared = await buildPerpsDepositTxs(
      wallet,
      account,
      token,
      amount,
      options
    );
    assertCurrentSDK(sdk);
    return submitPreparedDeposit(prepared, token);
  };

  // Mirrors Desktop `useHypeWithdrawGasReserve`: always reserve HYPE gas in USD
  // (using live gasMarketV2 base_fee/price with HYPE_GAS_FEE_IN_HYPE fallback).
  const getHypeGasReserve = async (hypePriceOverride?: number) => {
    const prices = await wallet
      .gasMarketV2({ chainId: HYPE_USDC_TOKEN_SERVER_CHAIN })
      .catch(() => []);
    const normal = prices?.find((p) => p.level === 'normal') ?? prices?.[0];
    const baseFee = normal?.base_fee || normal?.price || 0;
    const gasInHype =
      baseFee > 0
        ? new BigNumber(baseFee)
            .times(HYPE_CORE_TO_EVM_GAS)
            .times(HYPE_GAS_RESERVE_BUFFER)
            .shiftedBy(-18)
        : new BigNumber(HYPE_GAS_FEE_IN_HYPE);
    const price =
      hypePriceOverride !== undefined
        ? hypePriceOverride
        : Number(store.getState().marketDataMap.HYPE?.markPx || 0);
    if (!Number.isFinite(price) || price <= 0) return new BigNumber(0);
    return gasInHype.times(price);
  };

  const withdraw = async (
    amount: string,
    chain: 'arb' | 'hyper',
    asset: PerpsQuoteAsset = 'USDC',
    boundGasReserveUsd?: BigNumber.Value
  ) => {
    const { account, sdk, exchange } = getTradingSession();
    const { userAbstraction: mode, userAbstractionStatus } = store.getState();
    const value = positiveAmount(amount);
    if (value.lt(2) || (chain === 'arb' && asset !== 'USDC'))
      throw new Error('Invalid withdrawal');
    if (userAbstractionStatus !== 'ready')
      throw new Error('Waiting for account mode');
    const hyper = chain === 'hyper';
    const gasReserve = hyper
      ? boundGasReserveUsd !== undefined
        ? new BigNumber(boundGasReserveUsd)
        : await getHypeGasReserve()
      : new BigNumber(0);
    if (!gasReserve.isFinite() || gasReserve.lt(0))
      throw new Error('Invalid gas reserve');
    const net = hyper
      ? value.minus(gasReserve).decimalPlaces(6, BigNumber.ROUND_DOWN)
      : value;
    if (!net.gt(0)) throw new Error('Insufficient balance after gas');
    if (store.getState().userAbstraction !== mode)
      throw new Error('Account mode changed');
    // Desktop parity (A12): only `unifiedAccount` withdraws from 'spot';
    // Portfolio Margin & Manual use sourceDex ''.
    const action = hyper
      ? exchange.prepareSendAsset({
          destination: HYPE_EVM_BRIDGE_ADDRESS_MAP[asset],
          amount: net.toFixed(),
          token: HYPE_SEND_ASSET_TOKEN_MAP[asset],
          sourceDex: mode === 'unifiedAccount' ? 'spot' : '',
          destinationDex: 'spot',
        })
      : exchange.prepareWithdraw({
          destination: account.address,
          amount: net.toFixed(),
        });
    const signed = await signPreparedAction(wallet, account, sdk, action);
    assertCurrentSDK(sdk);
    const result = hyper
      ? await exchange.sendSendAsset(signed)
      : await exchange.sendWithdraw(signed);
    assertCurrentSDK(sdk);
    assertExchangeResult(result);
    // Desktop parity (A13): record Arbitrum `amount - 1`, HyperEVM gross `amount`.
    store.getState().addLocalLoadingHistory([
      {
        type: 'withdraw',
        status: 'pending',
        time: hyper ? Date.now() - 1000 : Date.now(),
        usdValue: hyper ? value.toFixed() : value.minus(1).toFixed(),
        hash: result.hash || '',
      },
    ]);
    return result;
  };

  const transferToPerps = async (amount: string) => {
    const { account, sdk, exchange } = getTradingSession();
    const action = exchange.prepareSendAsset({
      destination: account.address,
      amount: positiveAmount(amount).toFixed(),
      token: HYPE_SEND_ASSET_TOKEN_MAP.USDC,
      sourceDex: 'spot',
      destinationDex: '',
    });
    const signed = await signPreparedAction(wallet, account, sdk, action);
    assertCurrentSDK(sdk);
    const result = await exchange.sendSendAsset(signed);
    assertCurrentSDK(sdk);
    assertExchangeResult(result);
    return result;
  };

  return {
    deposit,
    submitPreparedDeposit,
    withdraw,
    transferToPerps,
    getHypeGasReserve,
  };
}
