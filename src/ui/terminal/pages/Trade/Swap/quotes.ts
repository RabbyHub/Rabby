import BigNumber from 'bignumber.js';
import type { CHAINS_ENUM } from '@/types/chain';
import type { TokenItem } from '@rabby-wallet/rabby-api/dist/types';
import type { TDexQuoteData } from '@/ui/views/Swap/hooks/quote';

// TODO: Port the Popup Gas Fee selector. Until then, use normal speed for Terminal swaps.
export const SWAP_GAS = {
  lastTimeSelect: 'gasLevel',
  gasLevel: 'normal',
} as const;

export function parseAmount(input: string, decimals: number) {
  if (!/^\d*\.?\d*$/.test(input)) return;
  const value = new BigNumber(input);
  if (
    value.gt(0) &&
    value.decimalPlaces()! <= decimals &&
    value.shiftedBy(decimals).lt(2 ** 256)
  ) {
    return value.toFixed();
  }
}

export function tokenBalance(token?: TokenItem) {
  return token?.raw_amount_hex_str
    ? new BigNumber(token.raw_amount_hex_str, 16)
        .shiftedBy(-token.decimals)
        .toFixed()
    : '0';
}

const SWAP_DECIMALS = 4;

export function amountAtPercent(
  balance: string,
  percent: number,
  decimals: number,
  reserve: string
) {
  const amount = new BigNumber(balance).times(percent).shiftedBy(-2);
  const precision =
    percent === 100 ? decimals : Math.min(decimals, SWAP_DECIMALS);
  return BigNumber.max(0, percent === 100 ? amount.minus(reserve) : amount)
    .decimalPlaces(precision, BigNumber.ROUND_DOWN)
    .toFixed();
}

export function formatSwapAmount(value: BigNumber.Value, prefix = '') {
  const amount = new BigNumber(value);
  const rounded = amount.decimalPlaces(SWAP_DECIMALS, BigNumber.ROUND_DOWN);
  if (amount.gt(0) && rounded.isZero()) return `<${prefix}0.0001`;
  return prefix + rounded.toFormat();
}

export function balanceOf(token: TokenItem) {
  if (!Number.isInteger(token.decimals)) return new BigNumber(token.amount);
  if (token.raw_amount_hex_str) return new BigNumber(tokenBalance(token));
  return token.raw_amount
    ? new BigNumber(token.raw_amount).shiftedBy(-token.decimals)
    : new BigNumber(token.amount).decimalPlaces(
        token.decimals,
        BigNumber.ROUND_DOWN
      );
}

export function priceImpact(
  amount: string,
  price: number,
  output: string,
  outputPrice: number
) {
  const pay = new BigNumber(amount).times(price);
  const receive = new BigNumber(output).times(outputPrice);
  if (pay.gt(0) && receive.gt(0)) return receive.minus(pay).times(100).div(pay);
}

export function swapSources<K extends string>(
  ids: string[],
  catalog: Record<K, { chains: readonly string[] }>,
  chain: CHAINS_ENUM
) {
  return [...new Set(ids)].filter(
    (id): id is K =>
      Object.prototype.hasOwnProperty.call(catalog, id) &&
      catalog[id as K].chains.includes(chain)
  );
}

export function quoteRow(quote: TDexQuoteData, receive: TokenItem) {
  const output = outputAmount(quote, receive);
  const gas = new BigNumber(quote.preExecResult?.gasUsdValue || 0);
  const gasUsd = gas.isFinite() && gas.gt(0) ? gas : undefined;
  const netUsd =
    gasUsd && receive.price > 0
      ? new BigNumber(output).times(receive.price).minus(gasUsd)
      : undefined;
  return {
    name: quote.name,
    output,
    gasUsd,
    netUsd: netUsd?.isFinite() ? netUsd : undefined,
    error: !quote.preExecResult
      ? 'page.swap.fail-to-simulate-transaction'
      : !quote.preExecResult.isSdkPass
      ? 'page.swap.security-verification-failed'
      : undefined,
    stale: false,
  };
}

export const outputAmount = (quote: TDexQuoteData, token: TokenItem) =>
  new BigNumber(quote.data?.toTokenAmount || 0)
    .shiftedBy(-(quote.data?.toTokenDecimals ?? token.decimals))
    .toFixed();
