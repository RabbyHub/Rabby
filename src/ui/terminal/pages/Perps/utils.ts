import { formatTpOrSlPrice } from './pricePrecision';
import BigNumber from 'bignumber.js';
import abiInstance, { AbiCoder } from 'web3-eth-abi';
import type {
  ClearinghouseState,
  PlaceOrderParams,
  SpotClearinghouseState,
} from '@rabby-wallet/hyperliquid-sdk';
import { KEYRING_CLASS } from '@/constant';
import {
  HYPE_CORE_DEPOSIT_PERPS_DEX,
  PERPS_BUILDER_INFO_PRO,
  PERPS_LIMIT_TIF_DEFAULT,
} from '@/constant/perps';
import { COLLATERAL_TOKEN_TO_QUOTE } from '@/utils/perps/quoteAsset';
import type { LimitOrderType, SpotState } from './types';

export const getCoinDex = (coin: string) =>
  coin.includes(':') ? coin.split(':')[0] : '';
export const formatPerpsCoin = (coin: string) => {
  if (coin === '@150') {
    return 'USDE';
  }
  if (coin === '@166') {
    return 'USDT';
  }
  if (coin === '@230') {
    return 'USDH';
  }

  if (coin.includes(':')) {
    // is hip-3 coin
    return coin.split(':')[1];
  } else {
    return coin;
  }
};

export function getErrorMessage(
  error: unknown,
  fallback = 'Unknown error'
): string {
  if (typeof error === 'string') return error || fallback;
  if (error instanceof Error) return error.message || fallback;
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message) {
      return record.message;
    }
    if (
      typeof record.title === 'string' &&
      typeof record.description === 'string'
    ) {
      return [record.title, record.description].filter(Boolean).join(' · ');
    }
    if (
      record.error &&
      typeof record.error === 'object' &&
      typeof (record.error as Record<string, unknown>).message === 'string' &&
      (record.error as Record<string, unknown>).message
    ) {
      return String((record.error as Record<string, unknown>).message);
    }
    if (typeof record.response === 'string' && record.response) {
      return record.response;
    }
    try {
      const serialized = JSON.stringify(error);
      if (serialized && serialized !== '{}') return serialized;
    } catch {
      // Fall back to default message for non-serializable objects.
    }
  }
  return fallback;
}

export const isSelfSignAccount = (type?: string) =>
  type === KEYRING_CLASS.PRIVATE_KEY || type === KEYRING_CLASS.MNEMONIC;
export const isBuilderFeeNotApprovedError = (error?: unknown) =>
  /builder fee has not been approved/i.test(getErrorMessage(error, ''));

export function removeTrailingZeros(value: string) {
  const trimmed = value.includes('.') ? value.replace(/\.?0+$/, '') : value;
  return trimmed === '-0' ? '0' : trimmed;
}
export const calPxDecimals = (szDecimals: number, refPx?: string | number) => {
  const maxBySz = Math.max(0, 6 - Number(szDecimals ?? 0));
  const px = Math.abs(Number(refPx));
  if (!Number.isFinite(px) || px === 0) return maxBySz;
  const sigDecimals = 4 - Math.floor(Math.log10(0.95 * px));
  return Math.max(0, Math.min(sigDecimals, maxBySz));
};
export const calcPxDecimals = calPxDecimals;
type Decimal = string | number;
export function formatPerpsPx(price: Decimal, szDecimals: number) {
  const px = new BigNumber(price);
  if (!px.isFinite() || !px.gt(0)) return '0';
  const decimals = Math.max(
    0,
    Math.min(calcPxDecimals(szDecimals), 4 - (px.e ?? 0))
  );
  return removeTrailingZeros(px.toFixed(decimals, BigNumber.ROUND_DOWN));
}
export { formatTpOrSlPrice, validatePriceInput } from './pricePrecision';
export * from './liquidation';
export { calcAmountFromPercentage } from './components/TradingPanel/utils';
export const formatPerpsDexName = getCoinDex;
export const calculateDistanceToLiquidation = (
  liquidationPrice: number | string | undefined,
  markPrice: number | string | undefined
): number => {
  const liqPx = Number(liquidationPrice || 0);
  const markPx = Number(markPrice || 0);
  if (markPx === 0) {
    return 0;
  }
  return Math.abs((liqPx - markPx) / markPx);
};
export const formatPercent = (value: number, decimals = 8) => {
  return `${(value * 100).toFixed(decimals)}%`;
};

export const formatPerpsPct = (v: number) => `${(v * 100).toFixed(2)}%`;
export const resolveTriggerComparator = (
  isLong: boolean,
  isTakeProfit: boolean
): '>=' | '<=' => (isLong === isTakeProfit ? '>=' : '<=');

/** The subset of a TP/SL config item the trigger resolution actually reads. */
export interface TriggerSource {
  settingMode: string;
  value: string;
  buyTriggerPrice: string;
  sellTriggerPrice: string;
}

/**
 * The trigger price an order-entry TP/SL will actually be submitted with.
 *
 * In `price` mode the user typed the trigger, so it is side-independent. In
 * `pnl`/`roi` mode the panel derives one trigger per side from the order price,
 * because the same profit target sits above the entry for a long and below it
 * for a short.
 */
export const resolveTpSlTrigger = (
  item: TriggerSource | undefined,
  isBuy: boolean
): string => {
  if (!item) return '';
  if (item.settingMode === 'price') return item.value || '';
  return (isBuy ? item.buyTriggerPrice : item.sellTriggerPrice) || '';
};

export function formatPerpsSz(size: Decimal, szDecimals: number) {
  const sz = new BigNumber(size);
  return sz.isFinite() && sz.gt(0)
    ? removeTrailingZeros(sz.toFixed(szDecimals, BigNumber.ROUND_DOWN))
    : '0';
}
export function calcOrderCost(
  size: Decimal,
  price: Decimal,
  leverage: number,
  closable: Decimal = 0
) {
  const cost = new BigNumber(size).minus(closable).times(price).div(leverage);
  return leverage > 0 && cost.isFinite() && cost.gt(0) ? cost.toNumber() : 0;
}
export function calcMaxTradeSize(
  available: Decimal,
  leverage: number,
  price: Decimal,
  szDecimals: number
) {
  return formatPerpsSz(
    new BigNumber(available).times(leverage).div(price).toFixed(),
    szDecimals
  );
}
export interface ScaleParams {
  coin: string;
  szDecimals: number;
  isBuy: boolean;
  totalSize: string;
  startPrice: string;
  endPrice: string;
  numGrids: number;
  sizeSkew?: number;
  reduceOnly?: boolean;
  limitOrderType?: LimitOrderType;
}
export function calculateScaleOrdersWithSkew({
  coin,
  szDecimals,
  isBuy,
  totalSize,
  startPrice,
  endPrice,
  numGrids,
  sizeSkew = 1,
  reduceOnly = false,
  limitOrderType = PERPS_LIMIT_TIF_DEFAULT,
}: ScaleParams): PlaceOrderParams[] {
  const total = new BigNumber(totalSize);
  const start = new BigNumber(startPrice);
  const end = new BigNumber(endPrice);
  if (
    !Number.isInteger(numGrids) ||
    numGrids < 1 ||
    numGrids > 100 ||
    !Number.isFinite(sizeSkew) ||
    sizeSkew <= 0 ||
    [total, start, end].some((x) => !x.isFinite() || !x.gt(0)) ||
    start.eq(end)
  )
    throw new Error('Invalid scale order');

  const step = end.minus(start).div(Math.max(1, numGrids - 1));
  // Round the first lot and the arithmetic increment independently. Only
  // skewed distributions allocate the remainder to the last order.
  const first = total
    .div(new BigNumber(sizeSkew).plus(1).times(numGrids).div(2))
    .decimalPlaces(szDecimals, BigNumber.ROUND_DOWN);
  const delta = new BigNumber(sizeSkew)
    .minus(1)
    .times(first)
    .div(Math.max(1, numGrids - 1))
    .decimalPlaces(szDecimals, BigNumber.ROUND_DOWN);
  let allocated = new BigNumber(0);
  return Array.from({ length: numGrids }, (_, i) => {
    const sz =
      sizeSkew !== 1 && i === numGrids - 1
        ? total.minus(allocated).decimalPlaces(szDecimals, BigNumber.ROUND_DOWN)
        : first.plus(delta.times(i));
    allocated = allocated.plus(sz);
    return {
      coin,
      isBuy,
      sz:
        numGrids === 1
          ? totalSize
          : sz.toFixed(szDecimals, BigNumber.ROUND_DOWN),
      limitPx:
        numGrids === 1
          ? startPrice
          : formatTpOrSlPrice(start.plus(step.times(i)).toNumber(), szDecimals),
      reduceOnly,
      orderType: { limit: { tif: limitOrderType } },
      builder: PERPS_BUILDER_INFO_PRO,
    };
  });
}

export const getTotalCollateralBalance = (
  spot: Pick<SpotClearinghouseState, 'balances'>,
  available = false
) =>
  spot.balances
    .reduce(
      (sum, b) =>
        COLLATERAL_TOKEN_TO_QUOTE[b.token]
          ? sum.plus(b.total).minus(available ? b.hold : 0)
          : sum,
      new BigNumber(0)
    )
    .toFixed();

export function formatSpotState(
  spot: SpotClearinghouseState = { balances: [] }
): SpotState {
  const balances = spot.balances.map((b) => ({
    ...b,
    available: new BigNumber(b.total).minus(b.hold).toFixed(),
  }));
  return {
    ...spot,
    balances,
    balancesMap: Object.fromEntries(balances.map((b) => [b.coin, b])),
    accountValue: getTotalCollateralBalance(spot),
    availableToTrade: getTotalCollateralBalance(spot, true),
  };
}

export function formatUserAvailableBalance(
  mode: string | undefined,
  spot: SpotState,
  clearing?: ClearinghouseState
) {
  if (mode === 'portfolioMargin')
    return Number(
      spot.tokenToAvailableAfterMaintenance?.find(([id]) => id === 0)?.[1] ?? 0
    );
  const perps = new BigNumber(clearing?.withdrawable ?? 0);
  return perps
    .plus(mode === 'unifiedAccount' ? spot.balancesMap.USDC?.available ?? 0 : 0)
    .toNumber();
}

const abi = (abiInstance as unknown) as AbiCoder;
const encodeToken = (
  name: 'transfer' | 'approve',
  recipient: string,
  amount: Decimal
) =>
  abi.encodeFunctionCall(
    {
      type: 'function',
      name,
      inputs: [
        { name: 'recipient', type: 'address' },
        { name: 'amount', type: 'uint256' },
      ],
    },
    [recipient, String(amount)]
  );
export const encodeErc20ApproveData = (spender: string, amount: Decimal) =>
  encodeToken('approve', spender, amount);
export const encodeErc20TransferData = (recipient: string, amount: Decimal) =>
  encodeToken('transfer', recipient, amount);
export const encodeHypeCoreDepositData = (amount: Decimal) =>
  abi.encodeFunctionCall(
    {
      name: 'deposit',
      type: 'function',
      inputs: [
        { name: 'amount', type: 'uint256' },
        { name: 'destinationDex', type: 'uint32' },
      ],
    },
    [String(amount), String(HYPE_CORE_DEPOSIT_PERPS_DEX)]
  );
