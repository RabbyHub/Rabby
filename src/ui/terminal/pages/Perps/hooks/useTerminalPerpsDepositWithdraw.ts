import BigNumber from 'bignumber.js';
import {
  HYPE_USDC_TOKEN_SERVER_CHAIN,
  HYPE_EVM_BRIDGE_ADDRESS_MAP,
  HYPE_SEND_ASSET_TOKEN_MAP,
  HYPE_CORE_TO_EVM_GAS,
  HYPE_GAS_RESERVE_BUFFER,
  HYPE_GAS_FEE_IN_HYPE,
} from '@/constant/perps';
import {
  buildPerpsDepositTxs,
  assertFundingGasWithinLimit,
  positiveAmount,
  submitPerpsFunding,
} from '../funding';
import type { DepositToken, PreparedPerpsDeposit } from '../funding';
export { buildPerpsDepositTxs } from '../funding';
export type { PreparedPerpsDeposit } from '../funding';
import type { PerpsQuoteAsset } from '@/utils/perps/quoteAsset';
import { useWallet, isSameAddress } from '@/ui/utils';

import { useTerminalPerpsStore as store } from '../store';
import { assertCurrentSDK, signPreparedAction } from '../sdk';
import {
  assertExchangeResult,
  getTradingSession,
} from './useTerminalPerpsState';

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
    const hashes = await submitPerpsFunding(wallet, account, prepared);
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
